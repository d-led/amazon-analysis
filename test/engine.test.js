import test from 'node:test';
import assert from 'node:assert/strict';

import '../site/minisearch.js';
import '../site/engine.js';

const { createSearch, emptyFilter, select, inCategory, page, toggleCategory, statusKey, sinceDate, sortRows, facets } = globalThis.AmazonEngine;

const dataset = {
  meta: { generatedAt: '2026-11-29T00:00:00.000Z' },
  orders: [
    { id: 'o1', number: '2024.1', date: '2024-05-01', status: 'Abgeschlossen', paymentMethod: 'Paypal', total: 24.8, itemsTotal: 19.8, shipping: 5 },
    { id: 'o2', number: '2025.1', date: '2025-02-01', status: 'Abgeschlossen', paymentMethod: 'Rechnung', total: 630, itemsTotal: 630, shipping: 0 },
  ],
  purchases: [
    {
      orderId: 'o1', orderNumber: '2024.1', date: '2024-05-01', name: 'Example Bass Strings', qty: 2,
      unitPrice: 9.9, lineTotal: 19.8, slug: 'bass.htm', brand: 'Example', description: 'nickel',
      categories: ['Gitarren und Bässe', 'Saiten'], path: 'Gitarren und Bässe > Saiten',
    },
    {
      orderId: 'o2', orderNumber: '2025.1', date: '2025-02-01', name: 'Example Stage Piano', qty: 1,
      unitPrice: 600, lineTotal: 600, slug: 'piano.htm', brand: 'Other', description: '88 keys',
      categories: ['Tasteninstrumente', 'Stage Pianos'], path: 'Tasteninstrumente > Stage Pianos',
    },
    {
      orderId: 'o2', orderNumber: '2025.1', date: '2025-02-01', name: 'Example Sustain Pedal', qty: 1,
      unitPrice: 30, lineTotal: 30, slug: 'pedal.htm', brand: 'Other', description: '',
      categories: ['Tasteninstrumente', 'Zubehör'], path: 'Tasteninstrumente > Zubehör',
    },
  ],
};

const search = createSearch(dataset.purchases);
const everything = () => select(dataset, emptyFilter(), search);
const selected = (filter) => select(dataset, filter, search);
const names = (result) => result.purchases.map((purchase) => purchase.name);

test('with nothing asked for, nothing is hidden', () => {
  const result = everything();
  assert.equal(result.purchases.length, 3);
  assert.equal(result.summary.spend, 649.8);
});

test('a credit note is money coming back, not money spent', () => {
  const creditLine = { ...dataset.purchases[0], kind: 'credit', qty: 1, unitPrice: 9.9, lineTotal: 9.9 };
  const credit = { ...dataset, orders: [{ ...dataset.orders[0], kind: 'credit', total: 9.9 }], purchases: [creditLine] };
  const result = select(credit, emptyFilter(), search);

  assert.equal(result.summary.spend, 0, 'nothing was spent on a credit note');
  assert.equal(result.summary.returned, 9.9);
  assert.equal(result.summary.orders, 0, 'a credit note is not an order');
  assert.equal(everything().summary.returned, 0, 'nothing returned, nothing to report');
});

test('top articles can be ranked by what one piece cost, not only by what they cost in all', () => {
  const picks = {
    orderId: 'o1', orderNumber: '2024.1', date: '2024-05-01', name: 'Picks', qty: 20,
    unitPrice: 2, lineTotal: 40, slug: 'picks.htm', categories: ['Zubehör'], path: 'Zubehör',
  };
  const neck = {
    orderId: 'o1', orderNumber: '2024.1', date: '2024-05-01', name: 'Neck', qty: 1,
    unitPrice: 35, lineTotal: 35, slug: 'neck.htm', categories: ['Teile'], path: 'Teile',
  };
  const small = { meta: dataset.meta, orders: [dataset.orders[0]], purchases: [picks, neck] };
  const keys = (filter) => select(small, filter, search).byProduct.map((row) => row.key);

  assert.deepEqual(keys({}), ['picks.htm', 'neck.htm'], 'twenty picks outspend one neck');
  assert.deepEqual(keys({ rank: 'piece' }), ['neck.htm', 'picks.htm'], 'but one neck costs more');
});

test('a typed word keeps the articles it names', () => {
  const result = selected({ text: 'piano' });
  assert.deepEqual(names(result), ['Example Stage Piano']);
  assert.equal(result.summary.spend, 600);
});

test('a typo still reaches the article', () => {
  const result = selected({ text: 'pinao' });
  assert.deepEqual(names(result), ['Example Stage Piano']);
  assert.equal(result.corrected, true);
});

const quoted = (text, mode) => names(select(dataset, { text, mode }, search));

/** A dataset of its own, with the index that belongs to it. */
function shelf(purchases, order = dataset.orders[1]) {
  const own = { meta: dataset.meta, orders: [order], purchases };
  const index = createSearch(purchases);
  return (text, mode) => select(own, { text, mode }, index).purchases.map((purchase) => purchase.name);
}

test('a word in quotes is that word, not one that begins the same way', () => {
  const stagecraft = {
    ...dataset.purchases[1], name: 'Example Stagecraft',
    categories: ['Tasteninstrumente', 'Synthesizer'], path: 'Tasteninstrumente > Synthesizer',
  };
  const found = shelf([dataset.purchases[1], stagecraft]);

  assert.deepEqual(found('stage'), ['Example Stage Piano', 'Example Stagecraft'], 'unquoted, a word reaches what begins with it');
  assert.deepEqual(found('"stage"'), ['Example Stage Piano'], 'in quotes, only the word itself');
});

test('two quoted words are the phrase as written, in that order', () => {
  const found = shelf([dataset.purchases[1], { ...dataset.purchases[1], name: 'Example Piano Stage' }]);

  assert.deepEqual(found('"stage piano"'), ['Example Stage Piano']);
  assert.deepEqual(found('"piano stage"'), ['Example Piano Stage']);
  assert.deepEqual(found('"stage\tpiano"'), ['Example Stage Piano'], 'the phrase survives whatever whitespace was typed');
});

test('a quote stands beside the words that were not quoted, and is not loosened', () => {
  assert.deepEqual(quoted('"stage" piano', 'any'), ['Example Stage Piano'], 'a quoted phrase is a demand in either mode');
  assert.deepEqual(quoted('"stage" pedal', 'any'), [], 'and pedal alone does not satisfy it');
  assert.deepEqual(quoted('"staged" piano'), [], 'a quote is not forgiven a typo');
});

test('a quote left open is only a word', () => {
  assert.deepEqual(quoted('"stagi'), ['Example Stage Piano'], 'nobody meant a phrase they never closed');
});

test('quotes that hold nothing ask for nothing', () => {
  assert.equal(selected({ text: '""' }).purchases.length, 3);
});

test('an order is one of three states, whatever sentence the shop wrote', () => {
  assert.equal(statusKey({ status: 'Delivered 24 November · Parcel was handed to resident.' }), 'delivered');
  assert.equal(statusKey({ status: 'Cancelled · Your order was cancelled. You have not been charged for this order.' }), 'cancelled');
  assert.equal(statusKey({ status: 'Arriving Friday' }), 'open', 'a parcel on its way has not been delivered');
  assert.equal(statusKey({ status: 'Order received · We\'ve received your order.' }), 'open');
  assert.equal(statusKey({ status: 'Replacement ordered · Your replacement has been ordered.' }), 'open');
  assert.equal(statusKey({ status: 'Abgeschlossen' }), 'delivered', 'the other shop says it in one German word');
  assert.equal(statusKey({ status: 'Storniert' }), 'cancelled');
  assert.equal(statusKey({}), null, 'an order whose page said nothing has no state at all');
});

test('a status chip keeps the orders in that state', () => {
  const orders = [
    { ...dataset.orders[0], status: 'Delivered 3 August · Parcel was handed to resident.' },
    { ...dataset.orders[1], status: 'Arriving Friday' },
  ];
  const shelfOf = { ...dataset, orders };
  const namesIn = (statuses) => select(shelfOf, { statuses }, search).purchases.map((purchase) => purchase.name);

  assert.deepEqual(namesIn(['delivered']), ['Example Bass Strings']);
  assert.deepEqual(namesIn(['open']), ['Example Stage Piano', 'Example Sustain Pedal']);
  assert.equal(select(shelfOf, { statuses: ['delivered'] }, search).summary.unstated, 0);
});

test('an order with no status counts as unstated, not as open', () => {
  const orders = [
    { ...dataset.orders[0], status: '' },
    { ...dataset.orders[1], status: 'Delivered 3 August · Parcel was handed to resident.' },
  ];
  const result = select({ ...dataset, orders }, {}, search);

  assert.equal(result.summary.unstated, 1);
  assert.deepEqual(result.byStatus.map((row) => row.key), ['delivered'], 'only what the pages actually said');
  assert.deepEqual(names(select({ ...dataset, orders }, { statuses: ['delivered'] }, search)), ['Example Stage Piano', 'Example Sustain Pedal']);
});

test('a period leaves out everything older than it', () => {
  const today = '2025-03-01';
  const namesIn = (since) => select(dataset, { since }, search, today).purchases.map((purchase) => purchase.name);

  assert.deepEqual(namesIn('90d'), ['Example Stage Piano', 'Example Sustain Pedal'], 'only 2025-02-01 is inside 90 days');
  assert.deepEqual(namesIn('1y'), ['Example Stage Piano', 'Example Sustain Pedal', 'Example Bass Strings'],
    'a year back still holds the May 2024 line, 90 days does not');
  assert.deepEqual(namesIn(''), ['Example Stage Piano', 'Example Sustain Pedal', 'Example Bass Strings'], 'all time keeps everything, newest first');
  assert.equal(sinceDate('1y', today), '2024-03-01');
  assert.equal(sinceDate('', today), null);
});

test('rows sort by the column that was asked for, and keep their order otherwise', () => {
  const rows = [
    { key: 'b', amount: 2, name: 'Beta' },
    { key: 'a', amount: 10, name: 'alpha' },
    { key: 'c', amount: 5, name: 'Gamma' },
  ];
  const columns = {
    amount: { numeric: true, value: (row) => row.amount },
    name: { value: (row) => row.name },
  };
  const keys = (sort) => sortRows(rows, sort, columns).map((row) => row.key);

  assert.deepEqual(keys({ key: 'amount', dir: 'desc' }), ['a', 'c', 'b'], 'the biggest first, when that is what was asked');
  assert.deepEqual(keys({ key: 'amount', dir: 'asc' }), ['b', 'c', 'a']);
  assert.deepEqual(keys({ key: 'name', dir: 'asc' }), ['a', 'b', 'c'], 'names read A to Z, whatever their case');
  assert.deepEqual(keys({ key: 'nothing', dir: 'asc' }), ['b', 'a', 'c'], 'an unknown column leaves the rows as they came');
  assert.deepEqual(keys(null), ['b', 'a', 'c']);
});

test('a filter button counts what the rest of the filter leaves, never its own choice', () => {
  const chosen = select(dataset, { categories: ['Gitarren und Bässe'] }, search);
  const facet = facets(dataset, { categories: ['Gitarren und Bässe'] }, search);
  const spendOf = (rows, key) => (rows.find((row) => row.key === key) || { spend: 0 }).spend;

  assert.deepEqual(chosen.byCategory.map((row) => row.key), ['Gitarren und Bässe'],
    'the result itself is narrowed to the chosen area');
  assert.equal(spendOf(facet.categories, 'Tasteninstrumente'), 630,
    'but the other areas keep saying what they hold, or nothing is left to click');
  assert.equal(spendOf(facet.years, '2024'), 19.8, 'a year chip counts only what is left');
  assert.equal(spendOf(facet.years, '2025'), 0, 'and shows nothing where the filter leaves nothing');
  assert.deepEqual(facet.brands.map((row) => row.key), ['Example'], 'a brand chip counts inside the chosen area');
});

test('the period controls do not empty each other', () => {
  const facet = facets(dataset, { years: ['2025'] }, search);

  assert.deepEqual(facet.years.map((row) => row.key), ['2025', '2024'], 'choosing a year leaves the other year its own number');
  assert.equal(facet.years.find((row) => row.key === '2024').spend, 19.8);
});

test('a category chip keeps everything below it, and nothing beside it', () => {
  assert.equal(inCategory('Tasteninstrumente > Stage Pianos', 'Tasteninstrumente'), true);
  assert.equal(inCategory('Gitarren und Bässe > Saiten', 'Tasteninstrumente'), false);

  const keys = selected({ categories: ['Tasteninstrumente'] });
  assert.deepEqual(names(keys), ['Example Stage Piano', 'Example Sustain Pedal']);
  assert.equal(keys.summary.spend, 630);
  assert.equal(keys.summary.orders, 1);
});

test('a year chip keeps that year only', () => {
  const result = selected({ years: ['2024'] });
  assert.deepEqual(names(result), ['Example Bass Strings']);
  assert.equal(result.summary.orderTotals, 24.8);
  assert.equal(result.summary.shipping, 5);
});

test('the amounts of what was bought and of what was paid are both kept apart', () => {
  const result = everything();
  assert.equal(result.summary.spend, 649.8);
  assert.equal(result.summary.orderTotals, 654.8);
  assert.equal(result.summary.shipping, 5);
  assert.equal(result.summary.items, 4);
  assert.equal(result.summary.averageOrder, 327.4);
});

test('the periods come out in reading order: years newest first, months oldest first', () => {
  const result = everything();
  assert.deepEqual(result.byYear.map((row) => row.key), ['2025', '2024']);
  assert.deepEqual(result.byMonth.map((row) => row.key), ['2024-05', '2025-02']);
  assert.deepEqual(result.byMonth.map((row) => row.spend), [19.8, 630]);
});

test('categories, brands and products rank by spend', () => {
  const result = everything();
  assert.deepEqual(result.byCategory.map((row) => [row.key, row.spend]), [
    ['Tasteninstrumente', 630],
    ['Gitarren und Bässe', 19.8],
  ]);
  assert.deepEqual(result.byBrand.map((row) => row.key), ['Other', 'Example']);
  assert.deepEqual(result.byProduct.map((row) => row.key), ['piano.htm', 'pedal.htm', 'bass.htm']);
});

test('a product row knows how many orders it came in', () => {
  const guitars = selected({ categories: ['Gitarren und Bässe'] });
  assert.deepEqual(guitars.byProduct, [
    { key: 'bass.htm', items: 2, purchases: 1, spend: 19.8, returned: 0, orders: 1, orderTotals: 24.8, years: ['2024'], topUnit: 9.9 },
  ]);
});

test('an order property filters the purchases inside it', () => {
  const delivered = selected({ statuses: ['delivered'] });
  assert.equal(delivered.orders.length, 2);
  assert.deepEqual(selected({ statuses: ['cancelled'] }).orders, []);
});

test('filters combine: a year and a category intersect', () => {
  assert.deepEqual(names(selected({ years: ['2025'], categories: ['Gitarren und Bässe'] })), []);
  assert.deepEqual(names(selected({ years: ['2025'], categories: ['Tasteninstrumente'] })), [
    'Example Stage Piano',
    'Example Sustain Pedal',
  ]);
});

test('two words ask for both of them by default', () => {
  assert.deepEqual(names(selected({ text: 'bass piano' })), []);
});

test('asked for any word, one word is enough', () => {
  const any = selected({ text: 'bass piano', mode: 'any' });
  assert.deepEqual(names(any), ['Example Stage Piano', 'Example Bass Strings'], 'newest first, as the list opens');
  assert.equal(any.summary.spend, 619.8);
});

test('the mode follows the filter into the URL', () => {
  assert.equal(selected({ mode: 'any' }).filter.mode, 'any');
  assert.equal(selected({ mode: 'nonsense' }).filter.mode, 'all');
  assert.equal(selected({}).filter.mode, 'all');
});

test('a word still being typed reaches the articles it starts', () => {
  const tiny = {
    orders: [{ id: 'g1', number: 'G.1', date: '2024-01-01', status: 'Abgeschlossen', total: 100 }],
    purchases: [{
      orderId: 'g1', orderNumber: 'G.1', date: '2024-01-01', name: 'Example E-Guitar', qty: 1, lineTotal: 100,
      slug: 'guitar.htm', brand: 'Example', categories: ['Gitarren und Bässe', 'E-Gitarren'],
      path: 'Gitarren und Bässe > E-Gitarren', description: '',
    }],
  };
  const tinySearch = createSearch(tiny.purchases);

  for (const typed of ['guit', 'guita', 'guitar', 'git', 'gitarre']) {
    assert.equal(select(tiny, { text: typed }, tinySearch).purchases.length, 1, `"${typed}" found nothing`);
  }
});

/* ---- paging ---------------------------------------------------------- */

const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

test('a page holds its slice and says which rows those are', () => {
  const second = page(letters, { page: 2, size: 3 });
  assert.deepEqual(second.rows, ['d', 'e', 'f']);
  assert.deepEqual([second.page, second.pages, second.from, second.to, second.total], [2, 3, 4, 6, 7]);
});

test('a page number past the end is pulled back to the last page', () => {
  const beyond = page(letters, { page: 99, size: 3 });
  assert.equal(beyond.page, 3);
  assert.deepEqual(beyond.rows, ['g']);
  assert.equal(beyond.from, 7);
  assert.equal(beyond.to, 7);
});

test('nothing to show is one empty page, not zero pages', () => {
  assert.deepEqual(page([], { page: 4, size: 3 }), {
    rows: [], page: 1, pages: 1, size: 3, total: 0, from: 0, to: 0,
  });
});

test('a page number below the first is the first', () => {
  assert.equal(page(letters, { page: 0, size: 3 }).page, 1);
  assert.equal(page(letters, { page: -5, size: 3 }).page, 1);
  assert.equal(page(letters, { size: 3 }).page, 1);
});

/* ---- a chip always selects what it counts ---------------------------- */

const withGaps = {
  orders: [{ id: 'g1', number: 'G.1', date: '2024-01-01', status: 'Abgeschlossen', total: 50 }],
  purchases: [
    {
      orderId: 'g1', orderNumber: 'G.1', date: '2024-01-01', name: 'Article Without A Product Page', qty: 1,
      lineTotal: 50, slug: 'gone.htm', brand: null, categories: [], path: '', description: '',
    },
  ],
};

test('an article without a brand is selected by the chip that counts it', () => {
  const result = select(withGaps, { brands: ['(no brand)'] }, createSearch(withGaps.purchases));
  assert.deepEqual(names(result), ['Article Without A Product Page']);
  assert.deepEqual(result.summary.spend, 50);
});

test('an article without a category is selected by the chip that counts it', () => {
  const result = select(withGaps, { categories: ['(uncategorised)'] }, createSearch(withGaps.purchases));
  assert.deepEqual(names(result), ['Article Without A Product Page']);
});

test('every chip the universe offers selects at least itself', () => {
  const search = createSearch(withGaps.purchases);
  const everything = select(withGaps, {}, search);

  for (const [key, bucket] of [['brands', everything.byBrand], ['categories', everything.byCategory]]) {
    for (const row of bucket) {
      const filtered = select(withGaps, { [key]: [row.key] }, search);
      assert.equal(filtered.summary.spend, row.spend, `chip "${row.key}" in ${key} selected nothing`);
    }
  }
});

/* ---- choosing a category -------------------------------------------- */

const AREA = 'Gitarren und Bässe';
const SUB = 'Gitarren und Bässe > Gitarren Zubehör';
const OTHER = 'Tasteninstrumente';

test('a sub-area replaces the area it sits in', () => {
  assert.deepEqual(toggleCategory([AREA], SUB), [SUB]);
  assert.deepEqual(toggleCategory([SUB], AREA), [AREA]);
});

test('two areas beside each other are a union', () => {
  assert.deepEqual(toggleCategory([AREA], OTHER), [AREA, OTHER]);
  assert.deepEqual(toggleCategory([AREA, OTHER], AREA), [OTHER]);
});

test('the chosen categories never hold a path together with one of its relatives', () => {
  const chain = [AREA, SUB, 'Gitarren und Bässe > Gitarren Zubehör > Taschen, Koffer & Cases'];
  const chosen = chain.reduce((chosen, step) => toggleCategory(chosen, step), []);
  assert.deepEqual(chosen, ['Gitarren und Bässe > Gitarren Zubehör > Taschen, Koffer & Cases']);
});

test('an apostrophe is part of the name, not the end of the word', () => {
  const named = {
    meta: {},
    orders: [dataset.orders[0]],
    purchases: [{ ...dataset.purchases[0], name: "D'Addario EXL110", brand: "D'Addario" }],
  };
  const found = (query) => select(named, { text: query }, createSearch(named.purchases)).purchases.length;

  assert.equal(found("d'addar"), 1, 'typed the way the name is written');
  assert.equal(found('daddar'), 1, 'typed with the apostrophe dropped');
  assert.equal(found('addar'), 1, 'typed without the beginning of the name');
});

test('spending, money back, and what is left after it are three different numbers', () => {
  const creditLine = { ...dataset.purchases[0], kind: 'credit', qty: 1, unitPrice: 9.9, lineTotal: 9.9 };
  const credit = { ...dataset, orders: [{ ...dataset.orders[0], kind: 'credit', total: 9.9 }], purchases: [creditLine] };
  const result = select(credit, emptyFilter(), search);

  assert.deepEqual([result.summary.spend, result.summary.returned, result.summary.netSpend], [0, 9.9, -9.9]);
  assert.deepEqual([everything().summary.spend, everything().summary.returned, everything().summary.netSpend],
    [649.8, 0, 649.8]);
});

test('an article number finds the article it names', () => {
  const purchases = [
    { orderId: 'o1', date: '2024-05-01', name: 'Example Bass Strings', articleNo: 'B002PHVAQY', qty: 1, lineTotal: 10, categories: [] },
    { orderId: 'o2', date: '2024-05-01', name: 'Example Stage Piano', articleNo: 'B00PIANO01', qty: 1, lineTotal: 20, categories: [] },
  ];
  const found = select(
    { meta: {}, orders: [{ id: 'o1', number: '2024.1', date: '2024-05-01' }, { id: 'o2', number: '2024.2', date: '2024-05-01' }], purchases },
    { ...emptyFilter(), text: 'B002PHVAQY' },
    createSearch(purchases),
  );

  assert.deepEqual(found.purchases.map((purchase) => purchase.name), ['Example Bass Strings']);
});

test('the item list opens on the most recent purchase, not the oldest', () => {
  const result = everything();

  assert.deepEqual(result.purchases.map((purchase) => purchase.date), [
    '2025-02-01', '2025-02-01', '2024-05-01',
  ], 'what was bought last comes first');
});

test('two articles of the same order keep a settled order, so the list does not shuffle', () => {
  const first = names(everything());
  const again = names(everything());
  const withFilter = names(selected({ ...emptyFilter(), years: ['2025'] }));

  assert.deepEqual(again, first);
  assert.deepEqual(withFilter, first.filter((name) => name !== 'Example Bass Strings'));
});
