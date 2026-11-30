import path from 'node:path';

import { COLLECTOR, POLITE, RAW_DIR, SITE } from './config.js';
import { ensureDir, listFiles, readText } from './fsx.js';
import { KINDS, writeRaw } from './raw.js';
import { WorkQueue } from './work.js';
import { log, warn } from './log.js';

/**
 * Route B: a browser window of its own.
 *
 * The order pages decrypt themselves in the page, so the only way to read a
 * harvest without a tab of your own open is to drive a real browser: it opens on
 * the order list, waits for you to log in, then fetches what the queue asks for,
 * one page at a time, with the same pause a person clicking would take.
 *
 * The login is kept in `.chrome-profile/`, so later runs go straight through.
 *
 *   npm run harvest
 *   npm run harvest -- --limit 20 --profile ~/.amazon-profile
 *   npm run harvest -- --connect http://127.0.0.1:9222
 */
export async function harvest(argv = []) {
  const options = parse(argv);
  const playwright = await loadPlaywright();
  const context = options.connect
    ? await connect(playwright, options.connect)
    : await openProfile(playwright, options.profile);

  const page = context.pages()[0] || await context.newPage();
  await page.goto(`${SITE}/-/en/gp/css/order-history`, { waitUntil: 'domcontentloaded' });
  await waitForLogin(page);

  const work = await seeded();
  let fetched = 0;
  for (;;) {
    if (options.limit && fetched >= options.limit) break;
    const next = work.next();
    if (next.done) break;

    try {
      const html = await read(page, next.url);
      await writeRaw(RAW_DIR, next.kind, next.key, html);
      work.add(next.kind, next.key, html);
      fetched += 1;
      if (fetched % 10 === 0) log(`${fetched} pages · ${JSON.stringify(work.pending())}`);
    } catch (error) {
      work.release(next.kind, next.key);
      throw new Error(`${next.kind}/${next.key} — ${error.message}`);
    }
    await sleep(POLITE.delayMs);
  }

  log(`${fetched} pages fetched; ${JSON.stringify(work.pending())}`);
  if (!options.connect) await context.close();
  return { fetched, pending: work.pending() };
}

function parse(argv) {
  const options = { limit: 0, profile: path.join(process.cwd(), '.chrome-profile'), connect: null };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--limit') options.limit = Number(argv[index + 1]) || 0;
    if (argv[index] === '--profile') options.profile = path.resolve(argv[index + 1]);
    if (argv[index] === '--connect') options.connect = argv[index + 1];
  }
  return options;
}

async function loadPlaywright() {
  try {
    const module = await import('playwright');
    return module.chromium || module.default.chromium;
  } catch {
    throw new Error(
      'playwright is not installed. Either\n'
      + '  npm install --no-save playwright && npx playwright install chromium\n'
      + 'or use the tab you are already logged into:  npm run collect',
    );
  }
}

async function openProfile(chromium, profile) {
  await ensureDir(profile);
  return chromium.launchPersistentContext(profile, { headless: false, viewport: { width: 1280, height: 900 } });
}

async function connect(chromium, endpoint) {
  const browser = await chromium.connectOverCDP(endpoint);
  return browser.contexts()[0] || browser.newContext();
}

/** The order list is behind the login; the page says so until it is not. */
async function waitForLogin(page) {
  log('if the shop asks who you are, log in in the window — this waits for you');
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    const signedIn = await page.evaluate(() => Boolean(
      document.querySelector('#nav-link-accountList')?.textContent?.match(/account|konto/i)
      || document.querySelector('.js-order-card, #ordersContainer, .your-orders-content-container'),
    )).catch(() => false);
    if (signedIn) return;
    await sleep(2000);
  }
  throw new Error('no login after ten minutes — run it again when you are signed in');
}

/** Open one page and read it once the shop's own scripts have drawn it. */
async function read(page, url) {
  await page.goto(SITE + url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForLoadState('load').catch(() => {});
  return page.content();
}

/** What is already on disk, so a resumed run picks up where it stopped. */
async function seeded() {
  const work = new WorkQueue();
  for (const kind of KINDS) {
    for (const name of await listFiles(path.join(RAW_DIR, kind), '.html')) {
      const html = await readText(path.join(RAW_DIR, kind, name));
      if (html !== null) work.add(kind, name.slice(0, -'.html'.length), html);
    }
  }
  const pending = work.pending();
  warn(`${pending.orders} orders known, ${pending.entry} order pages to fetch`);
  return work;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
