import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseOrderEntry } from '../src/parse/order-entry.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const entry = async () =>
  parseOrderEntry(await fs.readFile(path.join(fixtures, 'entry-028-1000000-0000005.html'), 'utf8'), {
    id: '028-1000000-0000005',
  });

/** Any stored order page, by the order number it belongs to. */
const page = async (id) =>
  parseOrderEntry(await fs.readFile(path.join(fixtures, `entry-${id}.html`), 'utf8'), { id });

test('an order page yields the order as the shop writes it', async () => {
  const order = await entry();

  assert.equal(order.id, '028-1000000-0000005');
  assert.equal(order.date, '2005-11-25');
  assert.equal(order.kind, 'order');
  assert.equal(order.currency, 'EUR');
  assert.equal(order.total, 176);
  assert.equal(order.itemsTotal, 176);
  assert.equal(order.shipping, 0);
});

test('the article it holds is priced and counted', async () => {
  const [item] = (await entry()).items;

  assert.match(item.name, /Example Flatbed Scanner/);
  assert.equal(item.articleNo, 'B00038TEOM');
  assert.equal(item.qty, 1);
  assert.equal(item.unitPrice, 176);
  assert.equal(item.lineTotal, 176);
  assert.match(item.image, /^https:\/\/m\.media-amazon\.com\//);
});

test('nothing personal comes out of the page', async () => {
  const order = await entry();
  const written = JSON.stringify(order);

  // The page names the customer (the fixture carries the placeholder); the
  // record must carry neither the name nor the placeholder.
  assert.doesNotMatch(written, /Dmitry|\[customer\]/i);
  for (const key of ['name', 'address', 'recipient', 'card', 'paymentInstrument']) {
    assert.equal(Object.hasOwn(order, key), false, `${key} is not part of an order`);
  }
});
test('a page whose summary is written net still gives money that adds up', async () => {
  const order = await page('028-1000000-0000004');

  assert.equal(order.itemsTotal, 10.22, 'the line price is what the article cost');
  assert.equal(order.shipping, 3.04, 'postage with the VAT the page left out, so articles and postage make the total');
  assert.equal(order.orderTotal, 13.26);
  assert.equal(order.total, 13.26, 'nothing was taken off this one');
  assert.equal(order.netTotal, 11.43, 'the page says "Total Before VAT" — a net figure, not the VAT');
  assert.equal(order.vat, 1.83, 'the VAT those two figures imply');
  assert.equal(order.discount, 0);
});

test('an order paid for less than it was placed for says how much came off', async () => {
  const order = await page('302-1000000-0000007');

  assert.equal(order.orderTotal, 13.24, 'the order as it was placed');
  assert.equal(order.total, 8.12, 'what the page says was paid');
  assert.equal(order.discount, 5.12, 'the difference, named rather than left to arithmetic');
  assert.equal(order.shipping, 3.04);
  assert.equal(order.vat, 1.83);
});

test('two pieces of one article are two pieces, and the line is what the shop charged', async () => {
  const order = await page('302-1000000-0000009');

  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].qty, 2, 'the page prints the number of pieces in front of the title');
  assert.equal(order.items[0].unitPrice, 12.9);
  assert.equal(order.items[0].lineTotal, 25.8, "the shop's own subtotal is that price twice");
  assert.equal(order.itemsTotal, 25.8);
});

test('an article the shop lists but does not charge for is not added to the bill', async () => {
  const order = await page('302-1000000-0000008');

  assert.equal(order.items.length, 2, 'both articles are on the page');
  assert.equal(order.itemsTotal, 17.99, 'the shop charged for one of them');
  assert.equal(order.shipping, 3);
  assert.equal(order.total, 20.99);
});

test('a unit price on a page that writes its summary net is still a unit price', async () => {
  const order = await page('303-1000000-0000010');

  assert.equal(order.items[0].qty, 2);
  assert.equal(order.items[0].unitPrice, 16.95);
  assert.equal(order.items[0].lineTotal, 33.9, 'two pieces make the total, which is also the gross figure');
  assert.equal(order.itemsTotal, 33.9);
  assert.equal(order.netTotal, 28.48);
  assert.equal(order.vat, 5.42);
});

test('when the page prices none of its articles, the articles are the total less postage', () => {
  // A recent order: the summary is written net and names the VAT it estimates,
  // while the article blocks carry no price of their own.
  const page = `
    <html><body>
      <div id="orderDetails"><h1>Order details</h1></div>
      <div class="a-fixed-left-grid-inner">
        <a href="/-/en/dp/B07TV364MZ?ref_=ppx_hzod_title_dt_b_fed_asin_title_0_0">ThermoPro TP49</a>
      </div>
      <div class="od-line-item-row"><span class="od-line-item-row-label">Item(s) Subtotal:</span><span class="od-line-item-row-content">€35.65</span></div>
      <div class="od-line-item-row"><span class="od-line-item-row-label">Postage &amp; Packing:</span><span class="od-line-item-row-content">€0.00</span></div>
      <div class="od-line-item-row"><span class="od-line-item-row-label">Total before VAT:</span><span class="od-line-item-row-content">€35.65</span></div>
      <div class="od-line-item-row"><span class="od-line-item-row-label">Estimated VAT:</span><span class="od-line-item-row-content">€6.80</span></div>
      <div class="od-line-item-row"><span class="od-line-item-row-label">Total:</span><span class="od-line-item-row-content">€42.45</span></div>
      <div class="od-line-item-row"><span class="od-line-item-row-label">Grand Total:</span><span class="od-line-item-row-content">€42.45</span></div>
    </body></html>
  `;

  const order = parseOrderEntry(page, { id: 'any' });

  assert.equal(order.netTotal, 35.65);
  assert.equal(order.vat, 6.8, 'the page names it: "Estimated VAT"');
  assert.equal(order.itemsTotal, 42.45, 'the articles are what the order cost, postage aside');
  assert.equal(order.total, 42.45);
});
