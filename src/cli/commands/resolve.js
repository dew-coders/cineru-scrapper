'use strict';

const { pc, printJson, detailBlock, section, spinner } = require('../ui');

/**
 * `cineru-scrapper resolve <dl.cineru.lk-token-url> [--json]`
 * Resolves a single token URL into the real file link.
 */
async function resolveCommand(cineru, { token, json }) {
  const spin = spinner('Resolving token…');
  spin.start();
  const resolved = await cineru.resolveDownloadUrl(token);
  spin.succeed();

  if (json) {
    printJson(resolved);
    return;
  }

  if (!resolved) {
    console.log(pc.yellow('Could not resolve this token (expired or invalid).'));
    return;
  }

  section('Resolved');
  detailBlock([
    ['URL', pc.green(resolved.url)],
    ['Host', resolved.host],
    ['Filename', resolved.filename],
    ['Content type', resolved.contentType],
  ]);
  console.log('');
}

module.exports = { resolveCommand };
