import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { writeRaw } from '../src/raw.js';
import { ingestRaw } from '../src/ingest.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name) => fs.readFile(path.join(fixtures, name), 'utf8');

/** A harvest as a run leaves it: two list cards, one of them with its detail page. */
async function harvest() {
  const raw = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-raw-'));
  await writeRaw(raw, 'list', 'year-2005-page0', await fixture('list-year-2005-page0.html'));
  await writeRaw(raw, 'entry', '028-1000000-0000005', await fixture('entry-028-1000000-0000005.html'));
  await writeRaw(raw, 'invoice', '028-1000000-0000005', await fixture('invoice-028-1000000-0000005.html'));
  await writeRaw(raw, 'product', 'B09BZF7DPH', await fixture('product-B09BZF7DPH.html'));
  return raw;
}

test('the list page and the detail page become one order', async () => {
  const { orders } = await ingestRaw(await harvest());
  const order = orders.find((one) => one.id === '028-1000000-0000005');

  assert.equal(orders.length, 2);
  assert.equal(order.complete, true);
  assert.equal(order.date, '2005-11-25');
  assert.equal(order.total, 176);
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].lineTotal, 176);
});

test('an order whose detail page is missing still counts, and says it is partial', async () => {
  const { orders } = await ingestRaw(await harvest());
  const cardOnly = orders.find((one) => one.id === '736-1000000-0000011');

  assert.equal(cardOnly.complete, false);
  assert.equal(cardOnly.total, 163.99);
  assert.equal(cardOnly.items.length, 1, 'the card named the article, so it is not lost');
  assert.equal(cardOnly.items[0].unitPrice, null, 'the card names no price');
});

test('a stored invoice is attached to the order it belongs to', async () => {
  const { orders, stats } = await ingestRaw(await harvest());
  const withInvoice = orders.find((one) => one.invoice);

  assert.equal(withInvoice.id, '028-1000000-0000005');
  assert.equal(withInvoice.invoice, '028-1000000-0000005');
  assert.equal(stats.invoices, 1);
});

test('what is still missing is reported, so a second run knows what to fetch', async () => {
  const { stats } = await ingestRaw(await harvest());

  assert.equal(stats.listPages, 1);
  assert.equal(stats.entries, 1);
  assert.deepEqual(stats.withoutEntry, ['736-1000000-0000011']);
});

test('only the order whose invoice page names a PDF says it has one', async () => {
  const raw = await harvest();
  await writeRaw(raw, 'popover', '028-1000000-0000005', await fixture('popover-028-1000000-0000001.html'));

  const { orders } = await ingestRaw(raw);
  const withPdf = orders.find((one) => one.id === '028-1000000-0000005');
  const without = orders.find((one) => one.id === '736-1000000-0000011');

  assert.equal(withPdf.invoicePdfOffered, true);
  assert.equal(without.invoicePdfOffered, false, 'no invoice page, so no PDF offered');
});

test('a detail page that could not load leaves the card’s figures in place', async () => {
  const raw = await harvest();
  // The same order, but its detail page is the shop's "unable to load" shell.
  await writeRaw(raw, 'entry', '028-1000000-0000005', await fixture('entry-028-1000000-0000002.html'));

  const { orders } = await ingestRaw(raw);
  const order = orders.find((one) => one.id === '028-1000000-0000005');

  assert.equal(order.complete, false, 'the details were never read');
  assert.equal(order.total, 176, 'so the card’s total is the one to believe, not zero');
  assert.equal(order.items.length, 1, 'and the card still names the article');
});
