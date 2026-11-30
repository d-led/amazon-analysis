/* Cut a harvested page down to the part a test needs (and to nothing of the
 * customer).
 *
 * Amazon pages are megabytes of scripts, styles and navigation; a fixture has to
 * be small enough to read in a diff and carry no name, no address and no card.
 * This keeps only what the parser looks at and drops everything personal.
 *
 *   node scripts/trim-fixture.js list output/raw/list/year-2005-page0.html
 *   node scripts/trim-fixture.js entry output/raw/entry/028-1000000-0000005.html
 *   node scripts/trim-fixture.js product output/raw/product/B00038TEOM.html
 *
 * A name that sits in a generic list cannot be dropped by a selector, so it is
 * replaced: `--redact "First Last"` turns every occurrence into `[customer]`.
 *
 * The fixture is written to test/fixtures/<kind>-<source name>.html.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseDocument } from '../src/parse/dom.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/** What each kind keeps, and what must never survive into a fixture. */
const RECIPES = {
  list: {
    keep: ['.js-order-card'],
    limit: 2,
    wrapper: 'your-orders-content-container',
  },
  entry: {
    keep: ['#orderDetails', '#orderDetailsWithAnnotations', '.a-box-group'],
    limit: 1,
    wrapper: 'order-details',
  },
  product: {
    keep: ['#productTitle', '#bylineInfo', '#wayfinding-breadcrumbs_feature_div',
      '#corePrice_feature_div', '#availability', '#productDescription', '#feature-bullets',
      '#imageBlock', '#altImages'],
    limit: 1,
    wrapper: 'product',
  },
  invoice: {
    keep: ['#order-summary, .a-box, body'],
    limit: 1,
    wrapper: 'invoice',
  },
};

/** Selectors whose content is personal or irrelevant, wherever they sit. */
const DROP = [
  '.yohtmlc-recipient', '#shipTo', '#shippingAddress', '.recipient',
  '.payment-instrument', '.payment-instrument-name', '.payment-instrument-text-wrapper',
  '#addressbook', '.a-address-card', '.shipping-address', '.delivery-address',
  '#giftOptions', '.tracking-info',
];

/**
 * Noise, except where it is the point: an "unable to load" banner is an
 * `.a-alert-info` too, and a fixture of such a page has to keep the sentence
 * that makes it recognisable.
 */
const NOISE = ['.a-alert-info', '.a-alert-warning'];
const KEEPS_ITS_MEANING = '[data-component="errorbanner"], [data-component="errorBanner"]';

/**
 * Headings whose whole section is personal. The old pages put "Dispatch to" and
 * "Payment method" above a plain list, with no class of their own to drop, so the
 * heading is what names the section — and everything up to the next heading goes
 * with it. The name inside is redacted by `--redact`; the street is not a name,
 * so it has to go by structure.
 */
const PERSONAL_SECTIONS = /dispatch to|ship to|sent to|versand an|lieferadresse|payment method|zahlungsart|bezahlmethode/i;

const kind = process.argv[2];
const source = process.argv[3];
const recipe = RECIPES[kind];

if (!recipe || !source) {
  process.stderr.write('usage: node scripts/trim-fixture.js <list|entry|product|invoice> <page.html> [--redact "First Last"]\n');
  process.exit(1);
}

const redactions = [];
for (let index = 4; index < process.argv.length; index += 1) {
  if (process.argv[index] === '--redact' && process.argv[index + 1]) {
    redactions.push(process.argv[index + 1]);
    index += 1;
  }
}

const html = await fs.readFile(path.resolve(source), 'utf8');
const doc = parseDocument(html);

for (const selector of DROP) {
  for (const node of doc.querySelectorAll(selector)) node.remove();
}
for (const selector of NOISE) {
  for (const node of doc.querySelectorAll(selector)) {
    if (!node.closest(KEEPS_ITS_MEANING)) node.remove();
  }
}
for (const node of doc.querySelectorAll('script, style, noscript, svg, iframe, link')) node.remove();

// A section that names a person's address or card goes whole: its heading, its
// body, and nothing else — a heading is where the next section starts.
for (const heading of [...doc.querySelectorAll('h3, h4, h5, h6')]) {
  if (!PERSONAL_SECTIONS.test(heading.textContent.replace(/\s+/g, ' ').trim())) continue;
  let node = heading;
  while (node) {
    const next = node.nextElementSibling;
    node.remove();
    node = next && !/^H[3-6]$/.test(next.tagName) ? next : null;
  }
}

const parts = [];
for (const selector of recipe.keep) {
  for (const node of [...doc.querySelectorAll(selector)].slice(0, recipe.limit)) {
    parts.push(node.outerHTML);
  }
}

if (!parts.length) {
  process.stderr.write(`nothing matched in ${source}: ${recipe.keep.join(', ')}\n`);
  process.exit(1);
}

const fixture = [
  '<!DOCTYPE html>',
  '<html lang="en"><head><meta charset="utf-8"><title>fixture</title></head>',
  `<body><div class="${recipe.wrapper}">`,
  ...parts,
  '</div></body></html>',
  '',
].join('\n');

let redacted = fixture;
for (const literal of redactions) {
  redacted = redacted.split(literal).join('[customer]');
}

const name = `${kind}-${path.basename(source, '.html')}.html`;
const target = path.join(root, 'test', 'fixtures', name);
await fs.mkdir(path.dirname(target), { recursive: true });
await fs.writeFile(target, redacted);

process.stdout.write(`wrote ${path.relative(root, target)} — ${redacted.length} bytes, ${redactions.length} redactions\n`);
