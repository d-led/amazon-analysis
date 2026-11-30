import test from 'node:test';
import assert from 'node:assert/strict';

import { reconcile } from '../src/money.js';

const order = (over) => ({ id: 'o1', date: '2024-01-01', total: 10, itemsTotal: 9, shipping: 1, discount: 0, items: [{ lineTotal: 9 }], ...over });

test('an order whose lines and postage make its total reconciles', () => {
  const { checked, off } = reconcile([order({})]);

  assert.equal(checked, 1);
  assert.deepEqual(off, []);
});

test('an order that was paid for less than it was placed for reconciles once the reduction is counted', () => {
  const { off } = reconcile([order({ discount: 2, total: 8 })]);

  assert.deepEqual(off, [], 'articles 9 + postage 1 − taken off 2 = 8');
});

test('an order whose figures do not make its total is named, with the difference', () => {
  const { off } = reconcile([order({ total: 12 })]);

  assert.deepEqual(off, [{ id: 'o1', date: '2024-01-01', difference: -2 }]);
});

test('a cent per line is not a mistake, a missing line is', () => {
  const { off } = reconcile([
    order({ id: 'cents', total: 10.03 }),
    order({ id: 'missing', itemsTotal: 5, total: 10 }),
  ]);

  assert.deepEqual(off.map((one) => one.id), ['missing']);
});

test('an order with no lines is not judged at all', () => {
  const { checked } = reconcile([order({ items: [] }), { id: 'x', total: 3 }]);

  assert.equal(checked, 0);
});

test('an order whose own page was never read is not accused of not adding up', () => {
  const { checked, off } = reconcile([order({ complete: false, itemsTotal: null, total: 176 })]);

  assert.equal(checked, 0, 'there are no figures of ours to compare');
  assert.deepEqual(off, []);
});
