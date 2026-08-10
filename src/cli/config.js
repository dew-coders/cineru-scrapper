'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * Lightweight per-user config stored at ~/.cineru-scrapper.json.
 * Long-term users can pin defaults (download dir, concurrency, source…).
 */

const CONFIG_PATH = path.join(os.homedir(), '.cineru-scrapper.json');

const DEFAULTS = {
  downloadDir: 'downloads',
  concurrency: 5,
  source: 'cineru',
  limit: 12,
};

function load() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...DEFAULTS, ...parsed };
  } catch {
    return { ...DEFAULTS };
  }
}

function save(patch) {
  const current = load();
  const next = { ...current, ...patch };
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2) + '\n', 'utf8');
  } catch (err) {
    throw new Error(
      `Could not write config to ${CONFIG_PATH}: ${err.message} — ` +
        'check write permissions (settings were not saved)'
    );
  }
  return next;
}

/** Resolve a download directory: CLI flag > config > default. */
function resolveDownloadDir(flag) {
  if (typeof flag === 'string' && flag) return path.resolve(flag);
  return path.resolve(load().downloadDir);
}

module.exports = { load, save, resolveDownloadDir, CONFIG_PATH, DEFAULTS };
