'use strict';

const { test, mock } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const BIN = path.join(__dirname, '..', 'bin', 'cineru-scrapper.js');

function runCli(args, { timeout = 60000 } = {}) {
  const res = spawnSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    timeout,
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

test('--help lists all commands', () => {
  const { code, stdout } = runCli(['--help']);
  assert.equal(code, 0);
  for (const cmd of ['search', 'search-legacy', 'details', 'downloads', 'get', 'resolve', 'config']) {
    assert.ok(stdout.includes(cmd), `help should mention ${cmd}`);
  }
});

test('--version prints the package version', () => {
  const { code, stdout } = runCli(['--version']);
  assert.equal(code, 0);
  assert.match(stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('search --json returns machine-readable results', () => {
  const { code, stdout } = runCli(['search', 'joker', '--limit', '2', '--json']);
  assert.equal(code, 0, stdout + stderrOf({ stdout }));
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.query, 'joker');
  assert.ok(parsed.results.length > 0);
  assert.ok(parsed.results[0].id);
  assert.ok(parsed.results[0].title);
});

test('search (non-TTY) renders a results table without crashing', () => {
  const { code, stdout } = runCli(['search', 'joker', '--limit', '2']);
  assert.equal(code, 0);
  assert.ok(stdout.includes('Joker'), 'table should include a result title');
});

test('details --json returns movie metadata', () => {
  const { code, stdout } = runCli(['details', '44179', '--json']);
  assert.equal(code, 0, stdout);
  const parsed = JSON.parse(stdout);
  assert.ok(parsed.title);
  assert.ok(parsed.image);
  assert.ok(Array.isArray(parsed.categories));
});

test('config shows persisted defaults', () => {
  const { code, stdout } = runCli(['config']);
  assert.equal(code, 0);
  assert.ok(stdout.includes('downloadDir'));
  assert.ok(stdout.includes('concurrency'));
});

test('resolve --json returns null-safe output for bad input', () => {
  const { code, stdout } = runCli(['resolve', 'https://dl.cineru.lk/dl.php?token=bogus', '--json']);
  assert.equal(code, 0, stdout);
  const parsed = JSON.parse(stdout);
  // A bogus token may resolve null or fail; either way output must be JSON.
  assert.ok(parsed === null || typeof parsed === 'object');
});

function stderrOf({ stdout }) {
  return '';
}
