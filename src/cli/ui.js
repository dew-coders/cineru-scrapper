'use strict';

const pc = require('picocolors');
const Table = require('cli-table3');

/**
 * Shared CLI UI helpers: colors, boxes, tables, spinners and JSON output.
 */

/**
 * True only when BOTH stdin and stdout are real terminals.
 * Checking only stdout lets `cmd | head` fall into prompts and hang on a pipe.
 */
const isTTY = () => Boolean(process.stdout.isTTY && process.stdin.isTTY);

/** Print a message only when stdout is a TTY (interactive). */
function interactive(...args) {
  if (isTTY()) console.log(...args);
}

/** Print machine-readable JSON (used by --json flag everywhere). */
function printJson(data) {
  process.stdout.write(JSON.stringify(data, null, 2) + '\n');
}

/** Render a `key | value` details block. */
function detailBlock(entries) {
  const keyWidth = Math.max(...entries.map(([k]) => k.length));
  for (const [key, value] of entries) {
    if (value === null || value === undefined || value === '') continue;
    const label = pc.cyan(key.padEnd(keyWidth));
    console.log(`  ${label}  ${value}`);
  }
}

/** Render a cli-table3 table from { head, rows }. */
function renderTable({ head, rows }) {
  if (!rows.length) return '';
  const table = new Table({
    head: head.map((h) => pc.bold(pc.cyan(h))),
    style: { head: [], border: ['gray'], 'padding-left': 1, 'padding-right': 1 },
    chars: {
      top: '─', 'top-mid': '┬', 'top-left': '┌', 'top-right': '┐',
      bottom: '─', 'bottom-mid': '┴', 'bottom-left': '└', 'bottom-right': '┘',
      mid: '─', 'mid-mid': '┼', 'mid-left': '├', 'mid-right': '┤',
      left: '│', 'mid-mid2': '│', right: '│',
    },
    wordWrap: true,
  });
  for (const row of rows) table.push(row);
  return table.toString();
}

/** Section header. */
function section(title) {
  console.log('');
  console.log(pc.bold(pc.bgCyan(pc.black(` ${title} `))));
  console.log('');
}

/** Wrap a URL so long links stay readable. */
function fmtUrl(url, max = 72) {
  if (!url) return pc.dim('—');
  return url.length > max ? url.slice(0, max - 3) + '…' : url;
}

/** Format a byte count as human readable (e.g. 1.4 GB). */
function fmtSize(bytes) {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

/**
 * Create a spinner (no-op when not a TTY).
 * Hand-rolled instead of `ora` so the package stays CommonJS-compatible on
 * every supported Node version (ora ≥7 is ESM-only and breaks `require`).
 */
function spinner(text) {
  const noop = {
    start: () => noop,
    succeed: () => noop,
    fail: () => noop,
    stop: () => noop,
    get text() {
      return text;
    },
    set text(v) {
      text = v;
    },
  };
  if (!isTTY()) return noop;

  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let frame = 0;
  let timer = null;
  let running = false;

  const paint = () => {
    if (!running) return;
    frame = (frame + 1) % frames.length;
    process.stdout.write(`\r\x1b[K ${pc.cyan(frames[frame])} ${text}`);
  };
  const clear = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (running) process.stdout.write('\r\x1b[K');
    running = false;
  };

  return {
    start() {
      running = true;
      process.stdout.write(` ${pc.cyan(frames[0])} ${text}`);
      timer = setInterval(paint, 80);
      return this;
    },
    succeed(msg) {
      clear();
      if (msg) console.log(pc.green('✔') + ' ' + msg);
      return this;
    },
    fail(msg) {
      clear();
      if (msg) console.error(pc.red('✖') + ' ' + msg);
      return this;
    },
    stop: clear,
    get text() {
      return text;
    },
    set text(v) {
      text = v;
    },
  };
}

/** Truncate long Sinhala/English titles for tables. */
function truncate(str, max = 44) {
  const s = String(str || '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

module.exports = {
  isTTY,
  interactive,
  printJson,
  detailBlock,
  renderTable,
  section,
  fmtUrl,
  fmtSize,
  spinner,
  truncate,
  pc,
};
