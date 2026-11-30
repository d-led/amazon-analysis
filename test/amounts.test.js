import test from 'node:test';
import assert from 'node:assert/strict';

import { parseEuro, parseMoney, parseDate, parseQuantity, toEuro } from '../src/parse/amounts.js';

test('an amount is read the same way in the shop’s English and German writing', () => {
  assert.equal(parseEuro('€26.59'), 26.59);
  assert.equal(parseEuro('€1,234.56'), 1234.56);
  assert.equal(parseEuro('26,59 €'), 26.59);
  assert.equal(parseEuro('1.234,56 €'), 1234.56);
  assert.equal(parseEuro('Order total: €1,008.10'), 1008.1);
});

test('a separator that cannot be a decimal one is a thousands mark', () => {
  assert.equal(parseEuro('€1.234'), 1234);
  assert.equal(parseEuro('€1,234'), 1234);
  assert.equal(parseEuro('€0,99'), 0.99);
});

test('text without an amount is not an amount', () => {
  assert.equal(parseEuro('Currently unavailable'), null);
  assert.equal(parseEuro(''), null);
  assert.equal(parseEuro(null), null);
});

test('a mark-era amount says so, and is converted at the fixed rate', () => {
  const marks = parseMoney('DM 176,00');
  assert.deepEqual(marks, { value: 176, currency: 'DEM' });
  assert.equal(toEuro(marks.value, marks.currency), 89.99);
  assert.deepEqual(parseMoney('€26.59'), { value: 26.59, currency: 'EUR' });
  assert.equal(toEuro(26.59, 'EUR'), 26.59);
});

test('the shop’s dates read in either order', () => {
  assert.equal(parseDate('29 November 2026'), '2026-11-29');
  assert.equal(parseDate('25 November 2005'), '2005-11-25');
  assert.equal(parseDate('November 25, 2005'), '2005-11-25');
  assert.equal(parseDate('29. November 2026'), '2026-11-29');
  assert.equal(parseDate('29.11.2026'), '2026-11-29');
  assert.equal(parseDate('Arriving Friday'), null);
});

test('a quantity is said in either language, and defaults to one', () => {
  assert.equal(parseQuantity('Qty: 3'), 3);
  assert.equal(parseQuantity('Menge: 2'), 2);
  assert.equal(parseQuantity('4x'), 4);
  assert.equal(parseQuantity(''), 1);
});

test('a bare number is a quantity, when that is all the field holds', () => {
  assert.equal(parseQuantity('2'), 2);
  assert.equal(parseQuantity(''), 1, 'an empty field means one piece, not none');
});

test('a price the page writes twice is that one price, not both', () => {
  // Amazon prints a price twice inside one element, for a screen reader and the
  // eye: "€8.49€8.49". Reading it as 8,498 would make every such article a cent
  // too expensive, and every sum built on it wrong.
  assert.equal(parseEuro('€8.49€8.49'), 8.49);
  assert.equal(parseEuro('28,29 € 28,29 €'), 28.29);
});
