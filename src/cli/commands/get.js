'use strict';

const path = require('node:path');
const { pc, printJson, spinner, section, fmtSize } = require('../ui');
const { downloadToFile } = require('../download');

const DEFAULT_DIR = 'downloads';

/**
 * `cineru-scrapper get <url-or-id> [--dir DIR] [--quality Q] [--host H] [--json]`
 * Downloads the movie file to disk. Interactive mode picks quality + host;
 * flags skip the menus. The token URL is streamed through the redirect chain.
 */
async function getCommand(cineru, { target, dir, quality, host, url, json }) {
  const destDir = path.resolve(dir || DEFAULT_DIR);

  // If a direct URL was supplied (from the downloads flow), use it.
  let downloadUrl = url || null;
  let pickedLabel = quality ? `${quality} ${host ? '· ' + host : ''}` : target;

  if (!downloadUrl) {
    const spin = spinner('Fetching download panel…');
    spin.start();
    const downloads = await cineru.getDownloads(target, { resolve: true });
    spin.succeed();
    if (!downloads) throw new Error(`No download panel found for ${target}`);

    const groups = [...downloads.videoCopy, ...downloads.hcVideoCopy].filter(
      (g) => g.links && g.links.length
    );
    if (!groups.length) throw new Error('No download links available for this movie');

    // Programmatic selection via flags, or interactive menu, or first link
    // (non-TTY fallback) — in that order.
    let group;
    let link;
    if (quality || host) {
      const matches = groups
        .filter((g) => !quality || (g.quality || '').toLowerCase().includes(quality.toLowerCase()))
        .flatMap((g) => g.links.map((l) => ({ group: g, link: l })))
        .filter(({ link: l }) => !host || String(l.host || l.type || '').toLowerCase().includes(host.toLowerCase()));
      if (!matches.length) throw new Error(`No link matching quality="${quality || '*'}" host="${host || '*'}"`);
      ({ group, link } = matches[0]);
    } else {
      const { askQualityAndHost } = require('../pickers');
      const picked = await askQualityAndHost(groups);
      if (!picked) {
        // Non-TTY (piped): auto-pick the first resolved link.
        const first = groups[0];
        const l = first.links.find((x) => x.resolvedUrl) || first.links[0];
        if (!l) throw new Error('Selected link has no URL');
        ({ group, link } = { group: first, link: l });
      } else {
        ({ group, link } = picked);
      }
    }
    if (!link.resolvedUrl && !link.url) throw new Error('Selected link has no URL');

    downloadUrl = link.resolvedUrl || link.url;
    pickedLabel = `${group.quality} · ${link.host}`;
  }

  if (json) {
    printJson({ target, url: downloadUrl, dir: destDir });
    return;
  }

  section(`Downloading — ${pickedLabel}`);
  console.log(`  URL:   ${downloadUrl}\n`);

  const t0 = Date.now();
  const result = await downloadToFile(downloadUrl, destDir);
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);

  console.log(
    pc.green(`  ✔ Saved ${fmtSize(result.bytes)} → ${result.file} (${seconds}s)`)
  );
  return result;
}

module.exports = { getCommand };
