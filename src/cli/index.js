'use strict';

const { Command } = require('commander');
const pkg = require('../../package.json');
const { cineru } = require('../../index');
const { pc } = require('./ui');
const { searchCommand } = require('./commands/search');
const { detailsCommand } = require('./commands/details');
const { downloadsCommand } = require('./commands/downloads');
const { getCommand } = require('./commands/get');
const { resolveCommand } = require('./commands/resolve');

/**
 * cineru-scrapper — interactive Cineru.lk CLI.
 * Every command accepts `--json` for machine-readable output.
 */
async function main(argv = process.argv) {
  const program = new Command();

  program
    .name('cineru-scrapper')
    .description('Cineru.lk movie scrapper — search, details, download links & files (by Hansa Dewmina · Dew Coders)')
    .version(pkg.version, '-v, --version')
    .option('-j, --json', 'output raw JSON (scriptable)', false)
    .showHelpAfterError();

  // Global convenience: read --json anywhere via program.opts().
  const jsonOf = () => program.opts().json;

  program
    .command('search <query>')
    .description('Search movies on cineru.lk')
    .option('-p, --page <n>', 'page number', '1')
    .option('-l, --limit <n>', 'results per page')
    .option('-s, --source <source>', 'cineru | sub | (empty for both)')
    .action(async (query, opts) => {
      await searchCommand(cineru, {
        query,
        page: Number(opts.page) || 1,
        limit: opts.limit ? Number(opts.limit) : undefined,
        source: opts.source,
        json: jsonOf(),
      });
    });

  program
    .command('search-legacy <query>')
    .description('Search via the classic WordPress search page (richer results)')
    .option('-p, --page <n>', 'page number', '1')
    .action(async (query, opts) => {
      const { printJson, renderTable, section, spinner, pc: c } = require('./ui');
      const res = await cineru.searchLegacy(query, { page: Number(opts.page) || 1 });
      if (jsonOf()) return printJson(res);
      section(`Search results — "${query}"`);
      if (!res.results.length) {
        console.log(c.yellow(`No results for "${query}"`));
        return;
      }
      const rows = res.results.map((r, i) => [
        String(i + 1).padStart(2),
        (r.title || '').slice(0, 48),
        r.image ? '✓' : '—',
        r.date || '—',
      ]);
      console.log(renderTable({ head: ['#', 'Title', 'Img', 'Date'], rows }));
    });

  program
    .command('details <url-or-id>')
    .description('Show full details for a movie')
    .action(async (target) => {
      await detailsCommand(cineru, { target, json: jsonOf() });
    });

  program
    .command('downloads <url-or-id>')
    .description('List every quality tier + host link (optionally resolved)')
    .option('-r, --resolve', 'resolve token URLs into real file links', false)
    .action(async (target, opts) => {
      await downloadsCommand(cineru, {
        target,
        resolve: opts.resolve,
        json: jsonOf(),
      });
    });

  program
    .command('get <url-or-id>')
    .description('Download the movie file to disk (interactive quality/host picker)')
    .option('-d, --dir <dir>', 'destination directory', 'downloads')
    .option('-q, --quality <quality>', 'skip menu: pick this quality')
    .option('-H, --host <host>', 'skip menu: pick this host')
    .action(async (target, opts) => {
      await getCommand(cineru, {
        target,
        dir: opts.dir,
        quality: opts.quality,
        host: opts.host,
        json: jsonOf(),
      });
    });

  program
    .command('resolve <token-url>')
    .description('Resolve one dl.cineru.lk token URL into the real file link')
    .action(async (token) => {
      await resolveCommand(cineru, { token, json: jsonOf() });
    });

  // Hide internal: allow `config` to show/set persisted defaults.
  const { load, save, CONFIG_PATH } = require('./config');
  program
    .command('config')
    .description('Show or update persisted settings (~/.cineru-scrapper.json)')
    .option('-s, --set <key=value>', 'set a setting, e.g. downloadDir=~/Movies')
    .action((opts) => {
      const { detailBlock } = require('./ui');
      if (opts.set) {
        const idx = opts.set.indexOf('=');
        if (idx === -1) {
          console.error('Usage: cineru-scrapper config --set <key>=<value>');
          process.exitCode = 1;
          return;
        }
        const key = opts.set.slice(0, idx).trim();
        const value = opts.set.slice(idx + 1).trim();
        if (!(key in require('./config').DEFAULTS)) {
          console.error(pc.yellow(`Unknown setting "${key}" (known: ${Object.keys(require('./config').DEFAULTS).join(', ')})`));
          process.exitCode = 1;
          return;
        }
        const numKeys = ['concurrency', 'limit'];
        let next;
        try {
          next = save({ [key]: numKeys.includes(key) ? Number(value) : value });
        } catch (err) {
          console.error(pc.red(err.message));
          process.exitCode = 1;
          return;
        }
        console.log(pc.green(`Saved → ${CONFIG_PATH}`));
        detailBlock(Object.entries(next));
        return;
      }
      console.log(pc.dim(`Config file: ${CONFIG_PATH}`));
      detailBlock(Object.entries(load()));
    });

  await program.parseAsync(argv);
}

module.exports = { main };
