import test from 'node:test';
import assert from 'node:assert/strict';

import { buildDataset } from '../src/dataset.js';

const product = (slug, brand, categories) => ({ slug, title: slug, brand, categories, live: true, pictures: [] });

const orders = [
  {
    id: '2',
    number: '2026.2',
    date: '2026-09-30',
    status: 'Abgeschlossen',
    statusDetail: 'Auftrag vollständig versendet',
    paymentMethod: 'Paypal',
    total: 113.1,
    itemsTotal: 109.1,
    shipping: 4,
    complete: true,
    items: [
      { articleNo: '100001', name: 'Example Strings', qty: 1, unitPrice: 9.9, lineTotal: 9.9, slug: 'strings.htm', description: 'light' },
      { articleNo: '100002', name: 'Example Gigbag', qty: 4, unitPrice: 14.9, lineTotal: 59.6, slug: 'gigbag.htm', description: 'padded' },
      { articleNo: '100003', name: 'Unpaged Article', qty: 1, unitPrice: 39.6, lineTotal: 39.6, slug: 'gone.htm', description: '' },
    ],
  },
  {
    id: '1',
    number: '2025.1',
    date: '2025-03-09',
    status: 'Abgeschlossen',
    paymentMethod: 'Rechnung',
    total: 59.7,
    itemsTotal: 59.7,
    shipping: 0,
    complete: true,
    items: [{ articleNo: '100002', name: 'Example Gigbag', qty: 3, unitPrice: 19.9, lineTotal: 59.7, slug: 'gigbag.htm', description: 'padded' }],
  },
];

const products = [
  product('strings.htm', 'Example', ['Gitarren und Bässe', 'Saiten']),
  product('gigbag.htm', 'Example', ['Gitarren und Bässe', 'Gitarren Zubehör', 'Taschen, Koffer & Cases']),
];

const dataset = buildDataset({ orders, products, generatedAt: '2026-11-29T00:00:00.000Z' });

test('every article becomes one purchase row for search and aggregates', () => {
  assert.equal(dataset.purchases.length, 4);
  const guitarBag = dataset.purchases.find((purchase) => purchase.name === 'Example Gigbag' && purchase.orderId === '2');
  assert.deepEqual(guitarBag, {
    orderId: '2',
    orderNumber: '2026.2',
    kind: 'order',
    currency: 'EUR',
    date: '2026-09-30',
    articleNo: '100002',
    name: 'Example Gigbag',
    qty: 4,
    unitPrice: 14.9,
    free: false,
    lineTotal: 59.6,
    returned: null,
    slug: 'gigbag.htm',
    image: null,
    imageLocal: null,
    // Every picture the article's own page carried (none in this fixture).
    pictures: [],
    brand: 'Example',
    categories: ['Gitarren und Bässe', 'Gitarren Zubehör', 'Taschen, Koffer & Cases'],
    path: 'Gitarren und Bässe > Gitarren Zubehör > Taschen, Koffer & Cases',
    description: 'padded',
    priceNow: null,
    live: true,
    retired: false,
    availability: '',
    priced: true,
  });
});

test('an article whose product page was never fetched still counts, and is not called sold out', () => {
  const missing = dataset.purchases.find((purchase) => purchase.name === 'Unpaged Article');
  assert.deepEqual(missing.categories, []);
  assert.equal(missing.brand, null);
  assert.equal(missing.lineTotal, 39.6);
  assert.equal(missing.live, null, 'nobody has read its page: that is not the same as the shop stopping selling it');
  assert.equal(missing.retired, false);
  assert.ok(missing.slug, 'and the address of its page is still known');
});

test('a page that says it is unavailable is said to be unavailable, not gone', () => {
  const unavailable = product('gone.htm', 'Example', []);
  const withPage = buildDataset({
    orders,
    products: [unavailable].map((one) => ({ ...one, live: false, price: null })),
    generatedAt: '2026-11-29T00:00:00.000Z',
  });
  const found = withPage.purchases.find((purchase) => purchase.name === 'Unpaged Article');

  assert.equal(found.live, false);
  assert.equal(found.priceNow, null);
  assert.equal(found.retired, false, 'the page is there, it simply has nothing to sell');
});

test('the dataset describes itself without describing the customer', () => {
  assert.deepEqual(dataset.meta, {
    generatedAt: '2026-11-29T00:00:00.000Z',
    orders: 2,
    creditNotes: 0,
    completeOrders: 2,
    purchases: 4,
    items: 9,
    spend: 168.8,
    returned: 0,
    products: 3,
    unpriced: 0,
    firstDate: '2025-03-09',
    lastDate: '2026-09-30',
  });
});

test('an order read only from the list still contributes its article names', () => {
  const teaserOnly = buildDataset({
    orders: [{ id: '3', number: '2027.3', date: '2027-01-05', complete: false, total: 42, itemNames: ['Example Capo', 'Example Tuner'] }],
    products: [],
    generatedAt: '2026-11-29T00:00:00.000Z',
  });

  assert.deepEqual(teaserOnly.purchases.map((purchase) => [purchase.name, purchase.lineTotal, purchase.priced]), [
    ['Example Capo', null, false],
    ['Example Tuner', null, false],
  ]);
  assert.equal(teaserOnly.meta.unpriced, 2);
  assert.equal(teaserOnly.meta.spend, 0);
});
