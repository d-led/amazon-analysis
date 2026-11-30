import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { WorkQueue } from '../src/work.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const listPage = (name) => fs.readFile(path.join(fixtures, name), 'utf8');

/** A queue that knows one year only, so its answers are about that year. */
const oneYear = () => new WorkQueue({ years: ['year-2005'] });

test('an empty page ends its year, however far the pager stretches', async () => {
  const work = oneYear();
  work.add('list', 'year-2005-page0', await listPage('list-year-2005-page0.html'));

  assert.equal(work.next().key, 'year-2005-page1');

  work.add('list', 'year-2005-page1', '<html><body><p>No orders found</p></body></html>');

  // Nothing of this year is left: the queue moves on to the orders it named.
  assert.equal(work.next().kind, 'entry');
});

test('the orders a page names are the next thing to fetch, newest first', async () => {
  const work = oneYear();
  work.add('list', 'year-2005-page0', await listPage('list-year-2005-page0.html'));
  work.add('list', 'year-2005-page1', '<html><body>no orders</body></html>');

  // The card of 25 November is read before the one of 16 November.
  assert.equal(work.next().key, '028-1000000-0000005');
  assert.equal(work.next().key, '736-1000000-0000011');
  assert.equal(work.next().kind, 'invoice');
});

test('the same page is never handed to two workers at once', async () => {
  const work = oneYear();
  work.add('list', 'year-2005-page0', await listPage('list-year-2005-page0.html'));
  work.add('list', 'year-2005-page1', '<html><body>no orders</body></html>');

  const first = work.next();
  const second = work.next();

  assert.notEqual(first.key, second.key);
  assert.deepEqual([first.key, second.key].sort(), ['028-1000000-0000005', '736-1000000-0000011']);
});

test('a page that could not be fetched comes round again', async () => {
  const work = oneYear();
  work.add('list', 'year-2005-page0', await listPage('list-year-2005-page0.html'));
  work.add('list', 'year-2005-page1', '<html><body>no orders</body></html>');

  const handedOut = work.next();
  work.release(handedOut.kind, handedOut.key);

  assert.equal(work.next().key, handedOut.key);
});

test('the articles come first, then the invoice page that names the PDF', async () => {
  const work = oneYear();
  work.add('list', 'year-2005-page0', await listPage('list-year-2005-page0.html'));
  work.add('list', 'year-2005-page1', '<html><body>no orders</body></html>');
  work.add('entry', '028-1000000-0000005', await fs.readFile(
    path.join(fixtures, 'entry-028-1000000-0000005.html'), 'utf8',
  ));
  work.add('entry', '736-1000000-0000011', '<html><body><div id="orderDetails"></div></body></html>');

  const kinds = [];
  for (let step = 0; step < 8; step += 1) {
    const work2 = work.next();
    if (work2.done) break;
    kinds.push(work2.kind);
    if (work2.kind !== 'list') work.add(work2.kind, work2.key, '<html></html>');
  }

  // What a reader sees first is the article behind an order, so the article
  // pages are asked for before the small page that names an invoice PDF.
  assert.deepEqual(kinds.slice(0, 2), ['invoice', 'invoice']);
  assert.ok(kinds.includes('product'), `kinds: ${kinds.join(', ')}`);
  assert.deepEqual(kinds.slice(-2), ['popover', 'popover']);
});

test('the pending counts say how much is left', async () => {
  const work = oneYear();
  work.add('list', 'year-2005-page0', await listPage('list-year-2005-page0.html'));

  assert.deepEqual(work.pending(), {
    list: 1, entry: 2, invoice: 2, popover: 2, product: 1, orders: 2, articles: 1,
  });
});

test('a refused page past the last one closes the year instead of looping', async () => {
  const work = oneYear();
  work.add('list', 'year-2005-page0', await listPage('list-year-2005-page0.html'));

  const closed = work.refuse('list', 'year-2005-page1');

  assert.equal(closed, true);
  assert.notEqual(work.next().kind, 'list', 'no more pages are asked for');
});

test('a refused first page of a year is not mistaken for the end of it', () => {
  const work = oneYear();

  assert.equal(work.refuse('list', 'year-2005-page0'), false);
  assert.equal(work.next().key, 'year-2005-page0', 'the year is still owed');
});

test('a refused article page stays owed', () => {
  const work = oneYear();

  assert.equal(work.refuse('product', 'B09BZF7DPH'), false);
});

test('an order the shop offers no document for is not asked for one', () => {
  const work = oneYear();
  work.add('list', 'year-2005-page0', `
    <html><body>
      <div class="js-order-card">
        <div class="yohtmlc-order-id"><a href="/-/en/your-orders/order-details?orderID=028-1111111-2222222">028-1111111-2222222</a></div>
        <div class="yohtmlc-product-title"><a href="/-/en/dp/B00004T2D5">Something</a></div>
      </div>
    </body></html>`);

  assert.equal(work.pending().invoice, 0);
  assert.equal(work.pending().popover, 0);
});
