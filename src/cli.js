import path from 'node:path';

import { REPORT_DIR } from './config.js';
import { log } from './log.js';
import { report } from './report.js';

const HELP = `amazon-analysis

  npm run ingest     read output/raw/ into output/data/
  npm run build      write the static report to output/report/
  npm run report     ingest, fetch what the report needs, then build
  npm run status     say what the harvest still owes, from the pages on disk
  npm run verify     list stored pages that are not what their folder claims
  npm run harvest    fetch missing pages with Playwright (needs a browser login)
  npm run collect    serve a local inbox for scripts/capture-in-tab.js
  npm run package    zip output/report/ into output/snapshots/, README.txt on top
`;

async function ingestOnly() {
  const { ingestRaw } = await import('./ingest.js');
  const { DATA_DIR, RAW_DIR } = await import('./config.js');
  const { writeJson } = await import('./fsx.js');

  const { orders, products, problems, stats } = await ingestRaw(RAW_DIR);
  await writeJson(path.join(DATA_DIR, 'orders.json'), orders);
  await writeJson(path.join(DATA_DIR, 'products.json'), products);
  log(`read ${stats.listPages} list pages, ${stats.entries} order pages, ${stats.products} product pages`);
  if (stats.withoutEntry.length) {
    log(`${stats.withoutEntry.length} orders have no detail page yet: ${stats.withoutEntry.slice(0, 8).join(', ')}${stats.withoutEntry.length > 8 ? ' …' : ''}`);
  }
  for (const problem of problems) log(`skipped — ${problem}`);
  log(`wrote ${orders.length} orders and ${products.length} products to ${path.relative(process.cwd(), DATA_DIR)}/`);
}

/**
 * What the harvest still owes, read from the pages on disk — no inbox, no
 * browser. Every line names the next thing to do, because "955 article pages
 * missing" on its own is a worry rather than information.
 */
async function status() {
  const { RAW_DIR } = await import('./config.js');
  const { KINDS, eachRaw } = await import('./raw.js');
  const { WorkQueue } = await import('./work.js');

  const work = new WorkQueue();
  for (const kind of KINDS) {
    for await (const page of eachRaw(RAW_DIR, kind)) work.add(kind, page.key, page.html);
  }

  const pending = work.pending();
  const plural = (howMany, one) => `${howMany} ${one}${howMany === 1 ? '' : 's'}`;
  log(`${plural(pending.orders, 'order')} · ${plural(pending.articles, 'article')} known`);

  const owed = [
    [pending.list, 'year page'],
    [pending.entry, 'order page'],
    [pending.invoice, 'invoice page'],
    [pending.popover, 'invoice PDF page'],
    [pending.product, 'article page'],
  ].filter(([howMany]) => howMany > 0);

  if (!owed.length) {
    log('nothing is owed — npm run report builds it');
    return;
  }
  log('still owed: ' + owed.map(([howMany, one]) => plural(howMany, one)).join(', '));
  log('next: npm run collect, then paste the snippet into your amazon.de orders tab');
}

async function writeReport() {
  await report();
  log(`open ${path.relative(process.cwd(), path.join(REPORT_DIR, 'index.html'))}`);
}

/**
 * A harvest is only as good as its pages. This reads every stored page the way
 * the inbox would and names the ones that are not what their folder claims — a
 * block page saved before the rule existed, a page half-written by a killed
 * process. Nothing is deleted here; it says what is wrong.
 */
async function verify() {
  const { RAW_DIR } = await import('./config.js');
  const { KINDS, eachRaw } = await import('./raw.js');
  const { looksLike } = await import('./parse/expected.js');

  let wrong = 0;
  for (const kind of KINDS) {
    let checked = 0;
    for await (const page of eachRaw(RAW_DIR, kind)) {
      checked += 1;
      const verdict = looksLike(kind, page.html);
      if (verdict.ok) continue;
      wrong += 1;
      log(`${kind}/${page.key} is not a ${kind} page — ${verdict.found.slice(0, 100)}`);
    }
    log(`${kind}: ${checked} pages checked`);
  }
  log(wrong ? `${wrong} pages are not what they claim to be` : 'every stored page is what it claims to be');
  return { wrong };
}

/** `--output PATH` names the zip; `--dir PATH` writes the same contents unpacked. */
async function writeSnapshot(argv) {
  const { snapshot, unpack, humanSize } = await import('./package.js');
  const folder = flag(argv, '--dir');
  const bundle = folder
    ? await unpack({ reportDir: REPORT_DIR, destination: folder })
    : await snapshot({ reportDir: REPORT_DIR, destination: flag(argv, '--output') });
  const shown = path.relative(process.cwd(), bundle.destination);
  log(`${shown} — ${bundle.files} files, ${humanSize(bundle.bytes)}`);
  if (!folder) log('unzip it anywhere and open index.html: no server, no network');
}

function flag(argv, name) {
  const at = argv.indexOf(name);
  return at === -1 ? undefined : argv[at + 1];
}

async function main() {
  const [command] = process.argv.slice(2);
  switch (command) {
    case 'ingest':
      await ingestOnly();
      return;
    case 'build':
      await writeReport();
      return;
    case 'report':
      await writeReport();
      return;
    case 'verify':
      await verify();
      return;
    case 'status':
      await status();
      return;
    case 'package':
      await writeSnapshot(process.argv.slice(3));
      return;
    case 'harvest': {
      const { harvest } = await import('./harvest.js');
      await harvest(process.argv.slice(3));
      await writeReport();
      return;
    }
    default:
      process.stdout.write(HELP);
  }
}

main().catch((error) => {
  process.stderr.write(`\n${error.message}\n`);
  process.exitCode = 1;
});
