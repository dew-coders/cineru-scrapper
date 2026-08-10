'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { cineru } = require('../index');

// Live integration tests against cineru.lk.
// They hit the real site — skipped when the network is unavailable.

test('search returns paginated JSON results', async () => {
  const res = await cineru.search('avatar', { limit: 5 });
  assert.ok(res.results.length > 0, 'should return at least one result');
  assert.equal(res.page, 1);
  const first = res.results[0];
  assert.ok(first.id, 'result should have an id');
  assert.ok(first.title, 'result should have a title');
  assert.ok(first.link.includes('cineru.lk'), 'result should have a link');
});

test('search respects source option', async () => {
  const res = await cineru.search('avatar', { source: 'sub' });
  // sub.lk may return 0 results; the call should still resolve.
  assert.ok(Array.isArray(res.results));
});

test('searchLegacy returns rich HTML-parsed results', async () => {
  const res = await cineru.searchLegacy('avatar');
  assert.ok(res.results.length > 0, 'should return at least one result');
  const first = res.results[0];
  assert.ok(first.title, 'result should have a title');
  assert.ok(first.link.includes('cineru.lk'), 'result should have a link');
});

test('getDetails extracts movie metadata + download token', async () => {
  // First find a real movie via search.
  const res = await cineru.search('avatar', { limit: 1 });
  assert.ok(res.results.length > 0);
  const details = await cineru.getDetails(res.results[0].id);

  assert.ok(details.title, 'details should have a title');
  assert.ok(details.url, 'details should have a url');
  assert.ok(Array.isArray(details.categories));
  assert.ok(details.links, 'details should have links object');
});

test('getDownloadLink resolves the subtitle token', async () => {
  const res = await cineru.search('avatar', { limit: 1 });
  assert.ok(res.results.length > 0);
  const dl = await cineru.getDownloadLink(res.results[0].id);
  assert.ok(dl, 'should return a download object');
  assert.ok(dl.tokenUrl, 'should have a tokenUrl');
});

test('getDownloads returns quality tiers with host links', async () => {
  const res = await cineru.search('avatar', { limit: 1 });
  assert.ok(res.results.length > 0);
  const downloads = await cineru.getDownloads(res.results[0].id);
  assert.ok(downloads, 'should return a downloads object');
  assert.equal(downloads.postId, res.results[0].id, 'postId should match the searched id');
  assert.ok(Array.isArray(downloads.videoCopy));
  assert.ok(Array.isArray(downloads.hcVideoCopy));
  const all = [...downloads.videoCopy, ...downloads.hcVideoCopy];
  const withLinks = all.find((g) => g.links.length > 0);
  if (withLinks) {
    assert.ok(withLinks.quality, 'group should have a quality label');
    assert.ok(withLinks.links[0].url, 'link should have a token url');
    assert.ok(withLinks.links[0].host, 'link should have a host label');
  }
});

test('getDownloads with resolve adds real file URLs', async () => {
  const res = await cineru.search('avatar', { limit: 1 });
  assert.ok(res.results.length > 0);
  const downloads = await cineru.getDownloads(res.results[0].id, { resolve: true });
  assert.ok(downloads, 'should return a downloads object');
  const links = [...downloads.videoCopy, ...downloads.hcVideoCopy].flatMap((g) => g.links);
  assert.ok(links.length > 0, 'panel should contain links');
  const resolved = links.find((l) => l.resolvedUrl);
  assert.ok(resolved, 'at least one link should resolve to a real file URL');
  assert.ok(/^https?:\/\//.test(resolved.resolvedUrl), 'resolvedUrl should be a URL');
  assert.ok(resolved.resolvedHost, 'resolvedHost should be present');
});

test('resolveDownloadUrl returns null for invalid input', async () => {
  const result = await cineru.resolveDownloadUrl(null);
  assert.equal(result, null);
});

// Unit test against a saved snapshot of the cs_download_data response.
test('parseDownloadPanel parses a panel snapshot', () => {
  const { parseDownloadPanel } = require('../index');
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  const snapshot = JSON.parse(
    readFileSync(join(__dirname, 'fixtures', 'downloads.json'), 'utf8')
  );
  const parsed = parseDownloadPanel(snapshot.data);
  assert.ok(Array.isArray(parsed.videoCopy));
  assert.ok(Array.isArray(parsed.hcVideoCopy));
  const withLinks = [...parsed.videoCopy, ...parsed.hcVideoCopy].find((g) => g.links.length);
  assert.ok(withLinks, 'fixture should contain at least one link group');
  assert.ok(withLinks.links[0].url.includes('dl.cineru.lk'));
});

test('throws on empty query', async () => {
  await assert.rejects(() => cineru.search(''), /query/);
});
