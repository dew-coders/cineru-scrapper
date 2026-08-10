'use strict';

const { execFile } = require('node:child_process');

/**
 * Shared minimal HTTP client.
 *
 * Strategy: try Node's built-in `fetch` first (zero deps). Some sites run
 * Cloudflare bot detection that fingerprints Node's TLS stack (JA3) and
 * answers with a 403 challenge — in that case we transparently retry the
 * request through the `curl` binary (Windows-native Schannel TLS passes),
 * which is available on virtually every Linux/macOS/Windows-10+ machine.
 */

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36';

const DEFAULT_HEADERS = {
  'User-Agent': DEFAULT_USER_AGENT,
  Accept:
    'text/html,application/xhtml+xml,application/json;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cache-Control': 'no-cache',
};

/** Detect a Cloudflare "Just a moment…" challenge page from status + body. */
function isCloudflareChallenge(status, body) {
  if (status !== 403 && status !== 429) return false;
  if (!body) return true; // 403/429 with no body -> suspicious, try fallback
  return (
    body.includes('Just a moment') ||
    body.includes('Attention Required') ||
    body.includes('cf-mitigated') ||
    body.includes('challenge-platform') ||
    body.includes('Turnstile')
  );
}

/**
 * Fetch a URL and return the parsed JSON body.
 * @param {string} url
 * @param {object} [options] - { timeoutMs, retries, headers, method, allowCurl }
 */
async function fetchJson(url, options = {}) {
  const text = await fetchText(url, options);
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(
      `Invalid JSON from ${url}: ${err.message} (body: ${text.slice(0, 120)})`
    );
  }
}

/**
 * Fetch a URL and return the raw text body.
 * @param {string} url
 * @param {object} [options] - { timeoutMs, retries, headers, method, allowCurl }
 */
async function fetchText(url, options = {}) {
  const res = await request(url, options);
  return res.body;
}

/**
 * Core request: fetch with timeout + retries, curl fallback on challenge.
 * @param {string} url
 * @param {object} [options] - { timeoutMs, retries, headers, method, allowCurl }
 * @returns {Promise<{status: number, headers: Headers, body: string}>}
 */
async function request(url, options = {}) {
  const {
    timeoutMs = 20000,
    retries = 3,
    headers = {},
    method = 'GET',
    body,
    allowCurl = true,
    redirect = 'follow',
  } = options;

  let lastError;
  let curlTried = false;
  let curlError = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers: { ...DEFAULT_HEADERS, ...headers },
        body: method === 'GET' || method === 'HEAD' ? undefined : body,
        signal: controller.signal,
        redirect, // 'follow' | 'manual' | 'error'
      });
      const bodyText = await res.text();
      if (res.status >= 400) {
        // Cloudflare challenge -> retry through curl once.
        if (allowCurl && !curlTried && isCloudflareChallenge(res.status, bodyText)) {
          curlTried = true;
          const curlRes = await curlRequest(url, {
            method,
            headers,
            body,
            timeoutMs,
            redirect,
          });
          // The fetch path throws for non-2xx; keep curl consistent. A curl
          // 4xx is final (fetch would only keep re-challenging), so record it
          // and stop the loop instead of burning retries on re-challenges.
          if (curlRes.status >= 400) {
            curlError = new Error(`HTTP ${curlRes.status} for ${url} (curl)`);
            break;
          }
          return curlRes;
        }
        throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
      }
      return { status: res.status, headers: res.headers, body: bodyText };
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const delay = 800 * 2 ** attempt; // 800ms, 1600ms, 3200ms
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw curlError || lastError;
}

/**
 * Raw request via the curl binary (passes Cloudflare TLS fingerprinting).
 * @param {string} url
 * @param {object} [options] - { method, headers, timeoutMs }
 * @returns {Promise<{status: number, headers: Headers, body: string}>}
 */
function curlRequest(
  url,
  { method = 'GET', headers = {}, body, timeoutMs = 20000, redirect = 'follow' } = {}
) {
  return new Promise((resolve, reject) => {
    const isHead = method === 'HEAD';
    const args = [
      '-sS',
      '--max-time', String(Math.ceil(timeoutMs / 1000)),
      '-D', '-', // dump response headers to stdout
      '--write-out', '\n%{http_code}',
      '-A', headers['User-Agent'] || DEFAULT_USER_AGENT,
    ];
    if (redirect === 'follow') args.push('--location');
    if (isHead) args.push('-I');
    else if (method !== 'GET') args.push('-X', method);

    const merged = { ...DEFAULT_HEADERS, ...headers };
    for (const [key, value] of Object.entries(merged)) {
      if (key === 'User-Agent') continue;
      if (value !== undefined && value !== null) args.push('-H', `${key}: ${value}`);
    }
    if (body) args.push('--data-raw', body);
    args.push(url);

    execFile('curl', args, { timeout: timeoutMs + 5000, maxBuffer: 50 * 1024 * 1024 }, (err, stdout) => {
      if (err && !stdout) return reject(err);

      // Output = one or more header blocks (redirects) + optional body + the
      // `--write-out` status line. Only segments that START with "HTTP/" are
      // header blocks (the HTML body may contain stray \r\n\r\n sequences).
      const headerEnds = [];
      let cursor = 0;
      for (;;) {
        const sep = stdout.indexOf('\r\n\r\n', cursor);
        if (sep === -1) break;
        const blockStart = headerEnds.length ? headerEnds[headerEnds.length - 1] : 0;
        const block = stdout.slice(blockStart, sep);
        if (/^HTTP\//.test(block)) headerEnds.push(sep + 4);
        cursor = sep + 4;
      }

      const lastEnd = headerEnds.length ? headerEnds[headerEnds.length - 1] : -1;
      const rawHeaders = lastEnd === -1 ? stdout : stdout.slice(0, lastEnd - 4);
      const rest = lastEnd === -1 ? '' : stdout.slice(lastEnd);

      const lines = rest.split('\n');
      const statusLine = lines.pop() || '';
      const status = parseInt(statusLine.trim(), 10);
      if (Number.isNaN(status)) return reject(err || new Error(`curl failed for ${url}`));

      const headerMap = new Headers();
      for (const line of rawHeaders.split(/\r?\n/)) {
        const idx = line.indexOf(':');
        if (idx === -1) continue;
        headerMap.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
      }

      resolve({ status, headers: headerMap, body: isHead ? '' : lines.join('\n') });
    });
  });
}

module.exports = { fetchJson, fetchText, request, DEFAULT_USER_AGENT };
