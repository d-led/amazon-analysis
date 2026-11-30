import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root: everything below is derived from it, never hard-coded. */
export const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/** All personal data lives here. `output/` is gitignored — see .gitignore. */
export const OUTPUT_DIR = process.env.AMAZON_OUTPUT
  ? path.resolve(process.env.AMAZON_OUTPUT)
  : path.join(ROOT, 'output');
/** Pages exactly as the browser rendered them; the durable, re-parsable source. */
export const RAW_DIR = path.join(OUTPUT_DIR, 'raw');
/** Datasets parsed out of `raw/`. */
export const DATA_DIR = path.join(OUTPUT_DIR, 'data');
/** Article pictures, cached by article; build copies the used ones into the report. */
export const IMAGES_DIR = path.join(OUTPUT_DIR, 'images');
/** The invoice PDFs the shop offers, one per order that has one. */
export const PDF_DIR = path.join(OUTPUT_DIR, 'pdf');
/** The static site the user opens. */
export const REPORT_DIR = path.join(OUTPUT_DIR, 'report');
/** Snapshots of the report: one zip a reader can open from disk. */
export const SNAPSHOTS_DIR = path.join(OUTPUT_DIR, 'snapshots');

export const SITE = 'https://www.amazon.de';

/**
 * The order list is limited by a filter, not by a page number alone: the year
 * filter is the only way to reach an old order, so a harvest walks the years
 * and each year's pages. `page=0` is a year's first page.
 */
export const listFilterPath = (filter, page = 0) =>
  `/-/en/your-orders/orders?language=en&timeFilter=${filter}&page=${page}`;
export const orderEntryPath = (id) => `/-/en/your-orders/order-details?orderID=${id}`;
export const productPath = (asin) => `/-/en/dp/${asin}`;
/** The popover that names the printable invoice: one small page per order. */
export const invoicePopoverPath = (id) => `/-/en/your-orders/invoice/popover?orderId=${id}`;
/** What the popover points at, when the shop offers no PDF of its own. */
export const invoiceDocumentPath = (id) => `/-/en/gp/css/summary/print.html?orderID=${id}`;

/**
 * Politeness: one request at a time, a gap between them, and a bounded retry on
 * 429/503 that honours Retry-After. These are the pages a person clicking
 * through their own orders asks for; the gap keeps it that way.
 */
export const POLITE = {
  delayMs: 1_200,
  maxAttempts: 4,
  retryAfterCapMs: 60_000,
};

/** Pictures come from a public CDN, so the pause can be shorter than a page's. */
export const PICTURE_POLITE = {
  delayMs: 150,
  maxAttempts: 4,
  retryAfterCapMs: 60_000,
};

/** Where a pasted capture snippet posts its pages (see scripts/collector.js). */
export const COLLECTOR = {
  host: process.env.AMAZON_HOST || '127.0.0.1',
  port: Number(process.env.AMAZON_PORT || 8789),
};

/** The years the order list offers, for a harvest that names no filter. */
export function yearFilters(from = 1995, to = new Date().getFullYear()) {
  const years = [];
  for (let year = to; year >= from; year -= 1) years.push(`year-${year}`);
  return years;
}
