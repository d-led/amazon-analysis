import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { looksLike } from '../src/parse/expected.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name) => fs.readFile(path.join(fixtures, name), 'utf8');

test('a page that is what was asked for passes', async () => {
  assert.equal((await looksLike('list', await fixture('list-year-2005-page0.html'))).ok, true);
  assert.equal((await looksLike('entry', await fixture('entry-028-1000000-0000005.html'))).ok, true);
  assert.equal((await looksLike('product', await fixture('product-B09BZF7DPH.html'))).ok, true);
  assert.equal((await looksLike('invoice', await fixture('invoice-028-1000000-0000005.html'))).ok, true);
});

test('a year with no orders is still a list page', async () => {
  assert.equal((await looksLike('list', '<html><body><p>No orders found</p></body></html>')).ok, true);
});

test('something else entirely is refused, and says what arrived', async () => {
  const blocked = '<html><body><form action="/errors/validateCaptcha"><p>Enter the characters you see below</p></form></body></html>';

  const verdict = await looksLike('product', blocked);

  assert.equal(verdict.ok, false);
  assert.match(verdict.found, /Enter the characters/);
});

test('a product page that lost its title is not a product page', async () => {
  const shell = '<html><body><div id="dp"><p>something went wrong</p></div></body></html>';

  assert.equal((await looksLike('product', shell)).ok, false);
});

test('a year with no orders is a list page, in the words the shop uses', async () => {
  const verdict = await looksLike('list', await fixture('list-year-1998-page0.html'));

  assert.equal(verdict.ok, true, 'the shop says so itself: "Looks like you didn\'t place an order in 1998"');
  assert.equal(verdict.pushback, false);
});

test('the shop asking us to go away is not a page, it is a pushback', async () => {
  const verdict = await looksLike('list', await fixture('shop-throttling.html'));

  assert.equal(verdict.ok, false);
  assert.equal(verdict.pushback, true, 'a throttle page is not an end of a year and must not be stored');
});

test('the shop asking a person to click "continue shopping" is a pushback too', async () => {
  const verdict = await looksLike('product', await fixture('shop-continue-shopping.html'));

  assert.equal(verdict.ok, false);
  assert.equal(verdict.pushback, true, 'it says nothing about any article, and it must not be stored');
});

test('an order page the shop could not load is not an order page', async () => {
  const verdict = await looksLike('entry', await fixture('entry-028-1000000-0000002.html'));

  assert.equal(verdict.ok, false, 'it says "We\'re unable to load your order details" and holds nothing');
  assert.equal(verdict.pushback, false, 'that is about this one order, not the whole run');
});
