import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseOrderList } from '../src/parse/order-list.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name) => fs.readFile(path.join(fixtures, name), 'utf8');

test('a page of the order list yields the orders it shows', async () => {
  const { orders } = parseOrderList(await fixture('list-year-2005-page0.html'));

  assert.equal(orders.length, 2);
  assert.deepEqual(orders.map((order) => order.id), [
    '028-1000000-0000005',
    '736-1000000-0000011',
  ]);
  assert.deepEqual(orders.map((order) => order.date), ['2005-11-25', '2005-11-16']);
  assert.deepEqual(orders.map((order) => order.total), [176, 163.99]);
});

test('the article a card names is findable and identifiable', async () => {
  const [order] = parseOrderList(await fixture('list-year-2005-page0.html')).orders;

  assert.equal(order.number, order.id);
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].articleNo, 'B00038TEOM');
  assert.match(order.items[0].name, /Example Flatbed Scanner/);
  assert.match(order.items[0].image, /^https:\/\/m\.media-amazon\.com\//);
  // The list names no per-article price; the detail page is where it comes from.
  assert.equal(order.items[0].unitPrice, null);
});

test('a card carries the invoice link and the delivery status', async () => {
  const { orders } = parseOrderList(await fixture('list-year-2026-page0.html'));
  const [newest] = orders;

  assert.match(newest.invoicePopover, /invoice\/popover\?orderId=028-1000000-0000006/);
  assert.match(newest.status, /Arriving/);
  assert.equal(newest.total, 26.59);
});

test('a year with no orders is an empty page, not an error', async () => {
  const { orders } = parseOrderList('<html><body><p>No orders found</p></body></html>');

  assert.deepEqual(orders, []);
});

test('a card that shows the shop\'s blank picture has no picture', () => {
  const card = `
    <div class="js-order-card" data-order-id="028-1000000-0000005">
      <div class="yohtmlc-order-id"><a href="/-/en/your-orders/order-details?orderID=028-1000000-0000005">028-1000000-0000005</a></div>
      <div data-component="orderDate">25 November 2005</div>
      <div class="product-image"><img src="https://m.media-amazon.com/images/I/01QFb8SNuTL._SS284_.gif"></div>
      <div class="yohtmlc-product-title"><a href="/-/en/dp/B00004T2D5">Before the Balloon Went Up</a></div>
    </div>`;

  const [order] = parseOrderList(`<html><body>${card}</body></html>`).orders;

  assert.equal(order.items[0].image, null, 'a spacer is not a picture of the article');
});
