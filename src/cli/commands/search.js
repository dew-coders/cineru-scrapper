'use strict';

const { pc, printJson, renderTable, section, spinner, truncate } = require('../ui');
const { askMovie } = require('../pickers');

/**
 * `cineru-scrapper search <query> [--page N] [--limit N] [--source S] [--json]`
 * Shows results as a table; when interactive, lets the user pick a movie and
 * then choose a follow-up action (details / downloads / copy link).
 */
async function searchCommand(cineru, { query, page, limit, source, json }) {
  const spin = spinner('Searching cineru.lk…');
  spin.start();
  const res = await cineru.search(query, { page, limit, source });
  spin.succeed(`Found ${res.totalPages ? 'results on ' + res.totalPages + ' pages' : 'results'}`);

  if (json) {
    printJson(res);
    return;
  }

  if (!res.results.length) {
    console.log(pc.yellow(`No results for "${query}"`));
    return;
  }

  section(`Search results — "${query}" (page ${res.page}/${res.totalPages})`);
  const rows = res.results.map((r, i) => [
    String(i + 1).padStart(2),
    truncate(r.title, 58),
    String(r.id),
    r.source || 'cineru',
  ]);
  console.log(renderTable({ head: ['#', 'Title', 'ID', 'Source'], rows }));
  console.log(pc.dim(`  ${res.results.length} result(s) · use --json for raw output`));

  // Interactive follow-up.
  const movie = await askMovie(res.results);
  if (!movie) return;
  await followUp(cineru, movie);
}

/** After picking a movie, offer details / downloads / copy link. */
async function followUp(cineru, movie) {
  const prompts = require('prompts');
  const { confirm } = require('../pickers');

  for (;;) {
    const action = await prompts({
      type: 'select',
      name: 'a',
      message: pc.bold(`What next for #${movie.id}?`),
      choices: [
        { title: 'Details', description: 'title, image, categories, IMDb…', value: 'details' },
        { title: 'Download links', description: 'quality tiers + hosts (resolve to real URLs)', value: 'downloads' },
        { title: 'Copy link', description: `cineru.lk/?p=${movie.id}`, value: 'copy' },
        { title: pc.dim('Quit'), value: 'quit' },
      ],
      onCancel: () => process.exit(130),
    });
    const choice = action && action.a;

    if (choice === 'details') {
      const { detailBlock } = require('../ui');
      const details = await cineru.getDetails(movie.id);
      section(`Details — ${movie.id}`);
      detailBlock([
        ['Title', details.title],
        ['Image', details.image],
        ['Date', details.date],
        ['Categories', (details.categories || []).join(', ')],
        ['Trailer', details.links && details.links.trailer],
        ['IMDb', details.links && details.links.imdb],
        ['Wikipedia', details.links && details.links.wikipedia],
        ['Description', details.description ? truncate(details.description, 140) : null],
      ]);
    } else if (choice === 'downloads') {
      await require('./downloads').downloadsCommand(cineru, {
        target: movie.id,
        resolve: true,
        json: false,
      });
    } else if (choice === 'copy') {
      console.log(`\n  ${pc.cyan(`https://cineru.lk/?p=${movie.id}`)}\n`);
      if (!(await confirm('Copy to clipboard?'))) continue;
      try {
        const { execSync } = require('node:child_process');
        const url = `https://cineru.lk/?p=${movie.id}`;
        if (process.platform === 'win32') {
          execSync(`echo|set /p="${url}"|clip`, { shell: 'cmd.exe' });
        } else if (process.platform === 'darwin') {
          execSync(`printf '%s' '${url}' | pbcopy`);
        } else {
          execSync(`printf '%s' '${url}' | xclip -selection clipboard`);
        }
        console.log(pc.green('  Copied to clipboard ✔'));
      } catch {
        console.log(pc.dim('  (clipboard unavailable on this system)'));
      }
    } else {
      return;
    }
  }
}

module.exports = { searchCommand };
