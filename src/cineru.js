'use strict';

const cheerio = require('cheerio');
const { fetchJson, fetchText, request } = require('./http');

const BASE_URL = 'https://cineru.lk';
const AJAX_URL = `${BASE_URL}/wp-admin/admin-ajax.php`;

/**
 * Cineru.lk — Sinhala subtitle site scraper.
 *
 * The site runs a custom cross-site search engine behind `admin-ajax.php`
 * (`action=cineru_search`) that returns clean JSON. Detail pages are plain
 * WordPress HTML. The WP REST API (`/wp-json/...`) is Cloudflare-blocked,
 * so this module never touches it.
 */
class Cineru {
  /**
   * Search movies using the site's own AJAX search engine.
   * @param {string} query - search term
   * @param {object} [options]
   * @param {number} [options.page=1]
   * @param {number} [options.limit=12]
   * @param {string} [options.source='cineru'] - 'cineru', 'sub' or '' (both)
   * @returns {Promise<{results: Array, page: number, totalPages: number}>}
   */
  async search(query, options = {}) {
    if (!query || typeof query !== 'string') {
      throw new TypeError('query must be a non-empty string');
    }
    const page = options.page || 1;
    const limit = options.limit || 12;
    const source = options.source === undefined ? 'cineru' : options.source;

    const params = new URLSearchParams({
      action: 'cineru_search',
      q: query,
      page: String(page),
      limit: String(limit),
    });
    if (source) params.set('source', source);

    const data = await fetchJson(`${AJAX_URL}?${params.toString()}`);

    const results = (data.posts || []).map((post) => ({
      id: post.id,
      title: post.title,
      source: post.source,
      // `?p=ID` 301-redirects to the canonical permalink.
      link: `${BASE_URL}/?p=${post.id}`,
    }));

    return {
      query,
      results,
      page: data.current_page || page,
      totalPages: data.total_pages || 0,
    };
  }

  /**
   * Search using the plain WordPress search page (`/?s=...`).
   * Richer results (image + date + categories) but HTML parsing.
   * @param {string} query
   * @param {object} [options]
   * @param {number} [options.page=1]
   * @returns {Promise<{results: Array, page: number, totalPages: number}>}
   */
  async searchLegacy(query, options = {}) {
    if (!query || typeof query !== 'string') {
      throw new TypeError('query must be a non-empty string');
    }
    const page = options.page || 1;
    const url =
      page > 1
        ? `${BASE_URL}/page/${page}/?s=${encodeURIComponent(query)}`
        : `${BASE_URL}/?s=${encodeURIComponent(query)}`;

    const html = await fetchText(url);
    const $ = cheerio.load(html);

    const results = [];
    $('article.item-list').each((_, el) => {
      const $el = $(el);
      const $title = $el.find('h2.post-box-title a').first();
      const title = $title.text().trim();
      const link = $title.attr('href');
      if (!title || !link) return;

      results.push({
        title,
        link,
        image: $el.find('.post-thumbnail img').attr('src') || null,
        date: $el.find('.tie-date').text().trim() || null,
        categories: $el
          .find('.post-cats a')
          .map((_, a) => $(a).text().trim())
          .get(),
      });
    });

    // Extract total pages: (a) numeric page links, (b) "Page 1 of N" label,
    // (c) fallback to the last /page/N/ href found anywhere in pagination.
    let totalPages = 1;
    $('.pagination a').each((_, a) => {
      const n = parseInt($(a).text().trim(), 10);
      if (!Number.isNaN(n) && n > totalPages) totalPages = n;
    });
    const pagesLabel = $('.pagination span.pages').text().match(/of\s+(\d+)/i);
    if (pagesLabel) totalPages = Math.max(totalPages, parseInt(pagesLabel[1], 10));
    $('.pagination a[href*="/page/"]').each((_, a) => {
      const m = ($(a).attr('href') || '').match(/\/page\/(\d+)\//);
      if (m) totalPages = Math.max(totalPages, parseInt(m[1], 10));
    });

    return { query, results, page, totalPages };
  }

  /**
   * Fetch full details for a movie post.
   * @param {string|number} urlOrId - full URL, `https://cineru.lk/?p=ID` or numeric post id
   * @returns {Promise<object>} title, image, date, categories, description, links, download
   */
  async getDetails(urlOrId) {
    const url = this._normalizeUrl(urlOrId);
    const html = await fetchText(url);
    const $ = cheerio.load(html);

    const title =
      $('h1.post-title.entry-title').first().text().trim() ||
      $('meta[property="og:title"]').attr('content') ||
      null;

    const image = $('meta[property="og:image"]').attr('content') || null;
    const date = $('span.tie-date').first().text().trim() || null;

    const categories = $('span.post-cats a')
      .map((_, a) => $(a).text().trim())
      .get();

    // External links (trailer / IMDb / Wikipedia).
    const trailer = $('a.btn[href*="youtube.com"]').first().attr('href') || null;
    const imdbMatch = html.match(/imdb\.com\/title\/(tt\d+)/);
    const imdb = imdbMatch ? `https://www.imdb.com/title/${imdbMatch[1]}/` : null;
    const wikipedia = $('a.btn[href*="wikipedia.org"]').first().attr('href') || null;

    // Subtitle download (token URL served by dl.cineru.lk).
    const downloadToken = this._extractDownloadToken(html);
    const postId = this._extractPostId(html);

    // Description: text of a CLONED post body (strip scripts/ads/buttons/credit
    // footer from the clone only, so link/download queries stay untouched).
    const $entryClone = $('div.entry').first().clone();
    $entryClone
      .find(
        'script, style, .code-block, .a-single, .cj_soc, .middle, #btn-download, .position, .credit, #down_mount'
      )
      .remove();
    const description = $entryClone.text().replace(/\s+/g, ' ').trim() || null;

    return {
      title,
      image,
      date,
      categories,
      description,
      links: { trailer, imdb, wikipedia },
      download: {
        tokenUrl: downloadToken,
        postId,
      },
      url,
    };
  }

  /**
   * Resolve the subtitle download link for a movie.
   * Extracts the token directly from the page (no double fetch of full details).
   * @param {string|number} urlOrId
   * @returns {Promise<object|null>} { tokenUrl, filename, contentType, size, postId } or null if none
   */
  async getDownloadLink(urlOrId) {
    const url = this._normalizeUrl(urlOrId);
    const html = await fetchText(url);
    const token = this._extractDownloadToken(html);
    if (!token) return null;

    const postId = this._extractPostId(html);
    let meta = { filename: null, contentType: null, size: null };
    try {
      const res = await request(token, {
        retries: 1,
        method: 'HEAD',
        allowCurl: true, // dl.cineru.lk also fingerprints Node TLS; curl passes
      });
      const cd = res.headers.get('content-disposition') || '';
      const filenameMatch = cd.match(/filename="?([^";]+)"?/i);
      meta = {
        filename: filenameMatch ? filenameMatch[1] : null,
        contentType: res.headers.get('content-type') || null,
        size: parseInt(res.headers.get('content-length') || '0', 10) || null,
      };
    } catch {
      // HEAD can be flaky; the token URL is still returned.
    }

    return {
      tokenUrl: token,
      postId,
      filename: meta.filename,
      contentType: meta.contentType,
      size: meta.size,
    };
  }

  /**
   * Fetch the full download panel for a movie — every quality tier, its
   * host links (UserDrive / GDrive / Mega / Telegram / Pixeldrain / …) and
   * the watch-online stream URLs.
   *
   * The site loads this panel via `admin-ajax.php?action=cs_download_data`
   * (JS-injected into `#down_mount`); this method calls it directly.
   * @param {string|number} urlOrId - full URL, `?p=ID` or numeric post id
   * @param {object} [options]
   * @param {boolean} [options.resolve=false] - resolve token URLs into real
   *        file links (Google Drive, Mega, Pixeldrain, …). Slower (one request
   *        per link) and consumes single-use tokens.
   * @returns {Promise<object|null>} { postId, videoCopy, hcVideoCopy, watchOnline }
   */
  async getDownloads(urlOrId, options = {}) {
    const url = this._normalizeUrl(urlOrId);
    let postId;
    if (typeof urlOrId === 'number' || /^\d+$/.test(String(urlOrId))) {
      postId = parseInt(urlOrId, 10);
    } else {
      const html = await fetchText(url);
      postId = this._extractPostId(html);
    }
    if (!postId) return null;

    const res = await request(AJAX_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `action=cs_download_data&post_id=${postId}`,
      allowCurl: true, // admin-ajax POST is Cloudflare-challenged for Node fetch
    });

    let payload;
    try {
      payload = JSON.parse(res.body);
    } catch (err) {
      throw new Error(`cs_download_data returned invalid JSON for post ${postId}: ${err.message}`);
    }
    if (!payload.success || typeof payload.data !== 'string') {
      return null;
    }

    const panel = parseDownloadPanel(payload.data);
    if (options.resolve) {
      await resolvePanelLinks(
        panel,
        (tokenUrl) => this.resolveDownloadUrl(tokenUrl),
        options.concurrency
      );
    }
    return { postId, ...panel };
  }

  /**
   * Resolve a `dl.cineru.lk/dl.php?token=...` link into the real file URL
   * (e.g. `https://drive.google.com/file/...`, Mega, Pixeldrain, …).
   *
   * The token endpoint answers with a 302 whose `Location` header is the
   * actual file link. Tokens are single-use: each token can be resolved once.
   * @param {string} tokenUrl - full `dl.cineru.lk/dl.php?token=...` URL
   * @returns {Promise<object|null>} { url, host, filename?, contentType? } or null if unresolvable
   */
  async resolveDownloadUrl(tokenUrl) {
    if (!tokenUrl) return null;
    let res;
    try {
      // HEAD keeps the body off the wire: tokens that 302 expose the real file
      // URL in `Location`, tokens that serve directly expose filename headers.
      res = await request(tokenUrl, {
        method: 'HEAD',
        retries: 1,
        redirect: 'manual', // capture the Location header without following
        allowCurl: true,
        timeoutMs: 15000,
      });
    } catch (err) {
      if (err.message.includes('405') || err.message.includes('403')) {
        // Some hosts reject HEAD; fall back to a body-less GET of the redirect.
        try {
          res = await request(tokenUrl, {
            method: 'GET',
            retries: 1,
            redirect: 'manual',
            allowCurl: true,
            timeoutMs: 15000,
          });
        } catch {
          return null;
        }
      } else {
        return null;
      }
    }

    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      return { url: location, host: hostFromUrl(location) };
    }

    // Some tokens serve the file directly (e.g. subtitle zips).
    if (res.status >= 200 && res.status < 300) {
      const cd = res.headers.get('content-disposition') || '';
      const filenameMatch = cd.match(/filename="?([^";]+)"?/i);
      return {
        url: tokenUrl,
        host: hostFromUrl(tokenUrl),
        filename: filenameMatch ? filenameMatch[1] : null,
        contentType: res.headers.get('content-type') || null,
      };
    }

    return null;
  }

  _extractDownloadToken(html) {
    const $ = cheerio.load(html);
    return $('#btn-download').attr('data-link') || null;
  }

  _extractPostId(html) {
    const $ = cheerio.load(html);
    const val = $('#post_id').val();
    return val ? parseInt(val, 10) : null;
  }

  _normalizeUrl(urlOrId) {
    if (typeof urlOrId === 'number' || /^\d+$/.test(String(urlOrId))) {
      return `${BASE_URL}/?p=${urlOrId}`;
    }
    const url = String(urlOrId);
    if (/^https?:\/\//i.test(url)) return url;
    return `${BASE_URL}/${url.replace(/^\//, '')}`;
  }
}

const HOST_CLASSES =
  /btn-(pixeldrain|mega|userdrive|filespayouts|telegram|gdrive|yandex|mediafire|streamtape|1fichier)/i;

function extractHostType(cls) {
  const m = (cls || '').match(HOST_CLASSES);
  return m ? m[1].toLowerCase() : null;
}

/** Derive a friendly host label from any URL. */
function hostFromUrl(url) {
  try {
    const { hostname } = new URL(url);
    return hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * Resolve every `dl.cineru.lk` token in a parsed panel to its real file URL.
 * Adds `resolvedUrl` / `resolvedHost` to each link; keeps the original token.
 * @param {{videoCopy: Array, hcVideoCopy: Array}} panel
 * @param {(tokenUrl: string) => Promise<object|null>} resolver
 */
async function resolvePanelLinks(panel, resolver, concurrency) {
  const limit = typeof concurrency === 'number' && concurrency > 0 ? concurrency : 5;
  const groups = [...panel.videoCopy, ...panel.hcVideoCopy];
  const links = groups.flatMap((g) => g.links);

  let cursor = 0;
  async function worker() {
    while (cursor < links.length) {
      const link = links[cursor++];
      try {
        const resolved = await resolver(link.url);
        if (resolved) {
          link.resolvedUrl = resolved.url;
          link.resolvedHost = resolved.host;
          if (resolved.filename) link.filename = resolved.filename;
          if (resolved.contentType) link.contentType = resolved.contentType;
        }
      } catch {
        // A dead/expired token shouldn't fail the whole panel.
        link.resolvedUrl = null;
        link.resolvedHost = null;
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, links.length) }, worker);
  await Promise.all(workers);
}

/**
 * Parse the `cs_download_data` HTML into structured download groups.
 * Each `.download-card` holds alternating `.copy` (quality label) and
 * `.imgf` (host buttons) siblings; buttons carry `data-link` tokens.
 */
function parseDownloadPanel(html) {
  const $ = cheerio.load(html);

  const parsePanel = (panelSel, btnSel) => {
    const groups = [];
    $(`${panelSel} .download-card`).each((_, card) => {
      const $card = $(card);
      $card.find('.copy').each((_, copyEl) => {
        const $copy = $(copyEl);
        const quality = $copy.find('.namer').text().trim();
        const links = $copy
          .next('.imgf')
          .find(btnSel)
          .map((_, el) => {
            const $el = $(el);
            const cls = $el.attr('class') || '';
            return {
              host: $el.find('.nmcld').text().trim() || extractHostType(cls),
              type: extractHostType(cls),
              url: $el.attr('data-link'),
            };
          })
          .get()
          .filter((l) => l.url);
        if (quality || links.length) groups.push({ quality, links });
      });
    });
    return groups;
  };

  const videoCopy = parsePanel('.down_panel', '.down_film');
  const hcVideoCopy = parsePanel('.hc_panel', '.hc_film');

  // Watch-online stream URLs (JS object `var videoUrls = {...}`).
  // Parsed with a strict regex — never evaled, since this is third-party HTML.
  const watchOnline = {};
  const urlPattern = /['"]([a-z0-9]+)['"]\s*:\s*['"](https?:\/\/[^'"]+)['"]/gi;
  const scriptMatch = html.match(/var\s+videoUrls\s*=\s*\{[\s\S]*?\};?/i);
  if (scriptMatch) {
    for (const m of scriptMatch[0].matchAll(urlPattern)) {
      watchOnline[m[1]] = m[2];
    }
  }

  return { videoCopy, hcVideoCopy, watchOnline: Object.keys(watchOnline).length ? watchOnline : null };
}

module.exports = { Cineru, BASE_URL, parseDownloadPanel };
