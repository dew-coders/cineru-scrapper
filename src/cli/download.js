'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { request } = require('../http');
const { isTTY, fmtSize } = require('./ui');

/**
 * Stream a file from a URL to disk with an interactive progress bar.
 *
 * Implementation notes:
 * - A HEAD request (curl-capable, so it passes Cloudflare) first discovers the
 *   final content-type / filename / size by following the redirect chain.
 * - The actual download streams through `curl -L` straight to disk, which
 *   avoids buffering the file in memory and passes the site's TLS fingerprint
 *   check. Progress is rendered by polling the on-disk size.
 * - HTML landing pages (Google Drive / Mega confirm screens) are detected from
 *   the HEAD content-type and rejected with a helpful message.
 *
 * @param {string} url - token URL or resolved file URL
 * @param {string} destDir - destination directory
 * @param {object} [options] - { filename, timeoutMs }
 * @returns {Promise<{file: string, bytes: number, contentType: string|null}>}
 */
async function downloadToFile(url, destDir, options = {}) {
  const { filename, timeoutMs = 300000 } = options;
  if (!url) throw new Error('No URL to download');

  // 1) Probe the final destination via HEAD (follows the redirect chain).
  const probe = await request(url, {
    method: 'HEAD',
    redirect: 'follow',
    allowCurl: true,
    retries: 1,
    timeoutMs: 20000,
  });
  const contentType = (probe.headers.get('content-type') || '').split(';')[0].trim();
  if (contentType.startsWith('text/html')) {
    throw new Error(
      `The host returned an HTML page (${contentType}) instead of a file — ` +
        'open the resolved URL in a browser instead (e.g. Google Drive/Mega confirm screens).'
    );
  }

  const total = parseInt(probe.headers.get('content-length') || '0', 10) || 0;

  // 2) Derive a safe filename.
  let finalName = filename;
  if (!finalName) {
    const cd = probe.headers.get('content-disposition') || '';
    const m = cd.match(/filename="?([^";]+)"?/i);
    if (m) finalName = m[1];
  }
  if (!finalName) {
    try {
      const u = new URL(url);
      const last = decodeURIComponent(path.basename(u.pathname));
      finalName = last && last !== '/' ? last : `download-${Date.now()}`;
    } catch {
      finalName = `download-${Date.now()}`;
    }
  }
  // Sanitize: never allow the server-supplied name to escape destDir.
  finalName = path
    .basename(finalName)
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/^\.+/, '') // no leading dots (hides dotfiles / traversal)
    .trim();
  if (!finalName || finalName === '.' || finalName === '..') {
    finalName = `download-${Date.now()}`;
  }

  const file = path.join(destDir, finalName);
  // Remove any partial file if the download fails or is interrupted.
  const cleanup = () => fs.promises.rm(file, { force: true }).catch(() => {});

  await fs.promises.mkdir(destDir, { recursive: true });

  // 3) Stream via curl -L to disk.
  const curl = spawn('curl', ['-sS', '-L', '--max-time', String(Math.ceil(timeoutMs / 1000)), '-o', file, url]);

  let lastRender = 0;
  const render = () => {
    if (!isTTY()) return;
    const now = Date.now();
    if (now - lastRender < 80) return;
    lastRender = now;
    let received = 0;
    try {
      received = fs.statSync(file).size;
    } catch { /* file not created yet */ }
    const pct = total ? Math.round((received / total) * 100) : 0;
    const barWidth = 24;
    const filled = Math.round((pct / 100) * barWidth);
    const bar = '█'.repeat(filled) + '░'.repeat(Math.max(barWidth - filled, 0));
    process.stdout.write(
      `\r\x1b[K  ${bar} ${String(pct).padStart(3)}% ${fmtSize(received)}${total ? '/' + fmtSize(total) : ''}`
    );
  };

  const timer = setInterval(render, 120);

  // Ctrl+C: kill curl and remove the partial file before exiting.
  // `interrupted` lets the close handler know SIGINT already owns the exit.
  let interrupted = false;
  const onSigint = () => {
    interrupted = true;
    curl.kill('SIGKILL');
    cleanup().finally(() => process.exit(130));
  };
  process.once('SIGINT', onSigint);

  let result;
  try {
    result = await new Promise((resolve, reject) => {
      let stderr = '';
      curl.stderr.on('data', (d) => (stderr += d));
      curl.on('error', reject);
      curl.on('close', (code) => {
        if (interrupted) return; // SIGINT handler owns cleanup + exit(130)
        if (code !== 0) {
          reject(new Error(`Download failed (curl exit ${code}): ${stderr.trim().slice(0, 200)}`));
          return;
        }
        resolve();
      });
    });
  } catch (err) {
    process.removeListener('SIGINT', onSigint);
    clearInterval(timer);
    if (isTTY()) process.stdout.write('\r\x1b[K');
    await cleanup(); // remove the partial file
    throw err;
  }

  process.removeListener('SIGINT', onSigint);
  clearInterval(timer);
  if (isTTY()) process.stdout.write('\r\x1b[K');

  const bytes = fs.statSync(file).size;
  return { file, bytes, contentType };
}

module.exports = { downloadToFile };
