import path from 'node:path';

import { DATA_DIR, IMAGES_DIR, PDF_DIR, PICTURE_POLITE, RAW_DIR, REPORT_DIR } from './config.js';
import { writeJson } from './fsx.js';
import { ingestRaw } from './ingest.js';
import { build } from './build.js';
import { reconcile } from './money.js';
import { createClient } from './client.js';
import { createFileCache } from './cache.js';
import { fetchPictures } from './images.js';
import { nodeRequest } from './request.js';
import { log, warn } from './log.js';

/**
 * The whole report from what is on disk: read the pages, write the datasets,
 * bring the pictures in, write the site.
 *
 * One path, used by every way in — `npm run report`, the inbox, the standalone
 * harvest — so a rebuilt report never depends on which one you used.
 *
 * Invoices need no fetching: the printable page was harvested as a page, and it
 * is copied into the report from `raw/invoice/`.
 */
export async function report({ generatedAt = new Date().toISOString() } = {}) {
  const { orders, products, problems, stats } = await ingestRaw(RAW_DIR);
  await writeJson(path.join(DATA_DIR, 'orders.json'), orders);
  await writeJson(path.join(DATA_DIR, 'products.json'), products);
  for (const problem of problems) warn(`skipped — ${problem}`);

  // The pictures come from a public CDN, so they need no session and no browser.
  const pictures = await fetchPictures({
    client: createClient({
      request: nodeRequest({ userAgent: 'amazon-analysis/0.1 (personal order history)' }),
      cache: createFileCache(IMAGES_DIR, { encoding: null }),
      polite: PICTURE_POLITE,
      rememberMissing: false,
    }),
    cache: createFileCache(IMAGES_DIR, { encoding: null }),
    items: orders.flatMap((order) => order.items || []),
    products,
    log: warn,
  });

  const built = await build({
    dataDir: DATA_DIR,
    reportDir: REPORT_DIR,
    imageDir: IMAGES_DIR,
    // The invoice key already says `invoice/…`, so the store is raw/ itself.
    invoiceDir: RAW_DIR,
    pdfDir: PDF_DIR,
    generatedAt,
  });

  log(`report: ${built.meta.orders} orders · ${built.meta.purchases} article lines · ${built.meta.spend.toFixed(2)} € on articles · ${built.meta.products} articles`);
  // A number nobody can check is a number nobody should trust: if the reading of
  // an order does not add up to what the shop charged, say so at every build.
  const money = reconcile(orders);
  if (money.off.length) {
    log(`money: ${money.off.length} of ${money.checked} orders do not reconcile with the page's own total`);
  }
  log(`pictures: ${built.pictures.copied} in the report${built.pictures.missing ? `, ${built.pictures.missing} not harvested` : ''}`
    + `${pictures.fetched ? ` (${pictures.fetched} fetched now)` : ''}`);
  // Nothing is said about invoice PDFs until a page has named one: "0 of 0"
  // would read as "the shop has none", which nobody has looked into yet.
  const pdfs = built.pdfs.offered
    ? ` · ${built.pdfs.copied} of ${built.pdfs.offered} invoice PDFs`
    : '';
  log(`invoices: ${built.invoices.copied} in the report${built.invoices.missing ? `, ${built.invoices.missing} not harvested` : ''}${pdfs}`);
  log(`documents: ${built.pages.written} orders, ${built.pages.articles} articles`
    + (built.pages.unread ? ` (${built.pages.unread} of them without a page of the shop's, yet)` : ''));
  log(`ready: open ${path.join(REPORT_DIR, 'index.html')} — a file you double-click, no server and no network`);

  return { orders, products, problems, stats, pictures, ...built };
}
