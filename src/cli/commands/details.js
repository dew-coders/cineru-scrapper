'use strict';

const { pc, printJson, detailBlock, section, spinner, truncate } = require('../ui');

/**
 * `cineru-scrapper details <url-or-id> [--json]`
 */
async function detailsCommand(cineru, { target, json }) {
  const spin = spinner('Fetching details…');
  spin.start();
  const details = await cineru.getDetails(target);
  spin.succeed();

  if (json) {
    printJson(details);
    return;
  }

  section(`Details — ${details.url}`);
  detailBlock([
    ['Title', details.title],
    ['Image', details.image],
    ['Date', details.date],
    ['Categories', (details.categories || []).join(', ')],
    ['Trailer', details.links && details.links.trailer],
    ['IMDb', details.links && details.links.imdb],
    ['Wikipedia', details.links && details.links.wikipedia],
    ['Subtitle token', details.download && details.download.tokenUrl],
    ['Post ID', details.download && details.download.postId],
  ]);
  if (details.description) {
    console.log(`\n  ${pc.bold('Description')}`);
    console.log(`  ${pc.dim(truncate(details.description, 500))}`);
  }
  console.log('');
}

module.exports = { detailsCommand };
