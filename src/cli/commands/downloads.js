'use strict';

const { pc, printJson, renderTable, section, spinner, fmtUrl, truncate } = require('../ui');
const { askQualityAndHost, confirm } = require('../pickers');

/**
 * `cineru-scrapper downloads <url-or-id> [--resolve] [--json]`
 * Shows every quality tier + host link; interactive mode lets the user pick
 * a quality and host, then copy the link or download the file.
 */
async function downloadsCommand(cineru, { target, resolve, json }) {
  const spin = spinner('Fetching download panel…');
  spin.start();
  const downloads = await cineru.getDownloads(target, { resolve: Boolean(resolve) });
  spin.succeed();

  if (!downloads) {
    console.log(pc.yellow(`No download panel found for ${target}`));
    return;
  }

  if (json) {
    printJson(downloads);
    return;
  }

  section(`Download links — post #${downloads.postId}`);

  const renderGroup = (label, groups) => {
    if (!groups.length) return;
    console.log(`  ${pc.bold(pc.cyan(label))}`);
    const rows = groups.map((g, i) => [
      String(i + 1).padStart(2),
      truncate(g.quality || '(no label)', 40),
      g.links.length ? String(g.links.length) : pc.dim('0'),
      g.links.length
        ? g.links.map((l) => l.host || l.type).filter(Boolean).join(', ')
        : pc.dim('—'),
    ]);
    console.log(renderTable({ head: ['#', 'Quality', 'Hosts', 'Available on'], rows }));
    console.log('');
  };

  renderGroup('Video copy', downloads.videoCopy);
  renderGroup('HC video copy', downloads.hcVideoCopy);

  if (downloads.watchOnline && Object.keys(downloads.watchOnline).length) {
    console.log(`  ${pc.bold(pc.cyan('Watch online'))}`);
    for (const [quality, url] of Object.entries(downloads.watchOnline)) {
      console.log(`    ${pc.magenta(quality.padEnd(6))} ${fmtUrl(url)}`);
    }
    console.log('');
  }

  if (!resolve) {
    console.log(pc.dim('  Tip: pass --resolve to turn tokens into real file URLs.'));
  }

  // Interactive: pick quality + host.
  const picked = await askQualityAndHost([...downloads.videoCopy, ...downloads.hcVideoCopy]);
  if (!picked) return;
  const { group, link } = picked;

  console.log(`\n  ${pc.bold(group.quality)} → ${pc.bold(link.host || link.type || 'link')}`);
  console.log(`  Token:  ${fmtUrl(link.url)}`);
  if (link.resolvedUrl) console.log(`  File:   ${fmtUrl(link.resolvedUrl)}`);

  const next = await require('prompts')({
    type: 'select',
    name: 'a',
    message: 'What now?',
    choices: [
      { title: 'Copy link', value: 'copy' },
      { title: 'Download to file', description: 'stream to ./downloads', value: 'get' },
      { title: pc.dim('Quit'), value: 'quit' },
    ],
  });
  const choice = next && next.a;

  if (choice === 'copy') {
    const url = link.resolvedUrl || link.url;
    try {
      const { execSync } = require('node:child_process');
      if (process.platform === 'win32') execSync(`echo|set /p="${url}"|clip`, { shell: 'cmd.exe' });
      else if (process.platform === 'darwin') execSync(`printf '%s' '${url}' | pbcopy`);
      else execSync(`printf '%s' '${url}' | xclip -selection clipboard`);
      console.log(pc.green('  Copied to clipboard ✔'));
    } catch {
      console.log(`\n  ${pc.cyan(url)}\n`);
    }
  } else if (choice === 'get') {
    if (!(await confirm(`Download "${group.quality}" from ${link.host}?`))) return;
    await require('./get').getCommand(cineru, {
      target: downloads.postId,
      quality: group.quality,
      host: link.host,
      url: link.resolvedUrl || link.url,
      json: false,
    });
  }
}

module.exports = { downloadsCommand };
