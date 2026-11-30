import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { JSDOM } from 'jsdom';

import { build } from '../src/build.js';
import { writeJson } from '../src/fsx.js';
import { writeRaw } from '../src/raw.js';

/* The report page, driven by jsdom: the same dataset build.js writes and the
 * same scripts the browser loads, so a test here is a test of the page. */

const ORDERS = [
  {
    id: 'o1',
    number: '2024.1',
    date: '2024-05-01',
    status: 'Abgeschlossen',
    paymentMethod: 'Paypal',
    total: 24.8,
    itemsTotal: 19.8,
    shipping: 5,
    complete: true,
    items: [
      { articleNo: 'A1', name: 'Example Bass Strings', qty: 2, unitPrice: 9.9, lineTotal: 19.8, slug: 'bass.htm', description: 'nickel', image: 'https://example.org/bass.jpg' },
    ],
  },
  {
    id: 'o2',
    number: '2025.1',
    date: '2025-02-01',
    status: 'Abgeschlossen',
    paymentMethod: 'Rechnung',
    total: 630,
    itemsTotal: 630,
    shipping: 0,
    complete: true,
    items: [
      { articleNo: 'A2', name: 'Example Stage Piano', qty: 1, unitPrice: 600, lineTotal: 600, slug: 'piano.htm', description: '88 keys' },
      { articleNo: 'A3', name: 'Example Gigbag', qty: 1, unitPrice: 30, lineTotal: 30, slug: 'gigbag.htm', description: 'padded' },
    ],
  },
];

const PRODUCTS = [
  { slug: 'bass.htm', title: 'Example Bass Strings', brand: 'Example', categories: ['Gitarren und Bässe', 'Saiten'] },
  { slug: 'piano.htm', title: 'Example Stage Piano', brand: 'Other', categories: ['Tasteninstrumente', 'Stage Pianos'] },
  { slug: 'gigbag.htm', title: 'Example Gigbag', brand: 'Example', categories: ['Gitarren und Bässe', 'Gitarren Zubehör', 'Taschen, Koffer & Cases'] },
];

/* A dataset made for clicking the pills: two years, two areas, one area with a
 * sub-area, two brands, two payment methods, and an article whose page was never
 * harvested — no brand, no category — which is exactly the awkward case. */
const CHIP_ORDERS = [
  {
    id: 'c1',
    number: 'C.1',
    date: '2023-04-01',
    status: 'Abgeschlossen',
    paymentMethod: 'Paypal',
    total: 50,
    itemsTotal: 50,
    shipping: 0,
    complete: true,
    items: [
      { articleNo: 'B1', name: 'Thomann E-Guitar Gigbag Eco', qty: 2, unitPrice: 20, lineTotal: 40, slug: 'gigbag2.htm', description: 'padded' },
      { articleNo: 'B2', name: 'Example Mystery Box', qty: 1, unitPrice: 10, lineTotal: 10, slug: null, description: '' },
    ],
  },
  {
    id: 'c2',
    number: 'C.2',
    date: '2024-06-01',
    status: 'Abgeschlossen',
    paymentMethod: 'Rechnung',
    total: 620,
    itemsTotal: 620,
    shipping: 0,
    complete: true,
    items: [
      { articleNo: 'B3', name: 'Example Stage Piano', qty: 1, unitPrice: 600, lineTotal: 600, slug: 'piano.htm', description: '88 keys' },
      { articleNo: 'B4', name: 'Example Bass Strings', qty: 1, unitPrice: 20, lineTotal: 20, slug: 'strings.htm', description: 'nickel' },
    ],
  },
];

const CHIP_PRODUCTS = [
  {
    slug: 'gigbag2.htm',
    title: 'Thomann E-Guitar Gigbag Eco',
    brand: 'Thomann',
    price: 20,
    live: true,
    categories: ['Gitarren und Bässe', 'Gitarren Zubehör', 'Taschen, Koffer & Cases'],
  },
  // Costs more than it did: 600 was paid for it twice, it is 649 now.
  { slug: 'piano.htm', title: 'Example Stage Piano', brand: 'Other', price: 649, live: true, categories: ['Tasteninstrumente', 'Stage Pianos'] },
  // A discontinued article: the shop no longer has a page for it, so nothing links to one.
  { slug: 'strings.htm', title: 'Example Bass Strings', brand: 'Example', retired: true, live: false, categories: ['Gitarren und Bässe', 'Saiten'] },
];

/* What came back: one order, one credit note for one of its articles. */
const RETURN_ORDERS = [
  {
    id: 'r1',
    number: 'R.1',
    date: '2024-05-01',
    status: 'Abgeschlossen',
    total: 60,
    itemsTotal: 60,
    shipping: 0,
    complete: true,
    items: [
      { articleNo: 'R1', name: 'Example Bass Strings', qty: 1, unitPrice: 30, lineTotal: 30, slug: 'bass.htm', description: 'nickel' },
      { articleNo: 'R2', name: 'Example Cab', qty: 1, unitPrice: 30, lineTotal: 30, slug: 'cab.htm', description: 'closed back' },
    ],
  },
  {
    id: 'r2',
    kind: 'credit',
    number: 'R.2',
    date: '2024-06-01',
    status: 'Abgeschlossen',
    total: 30,
    itemsTotal: 30,
    shipping: 0,
    complete: true,
    items: [
      { articleNo: 'R1', name: 'Example Bass Strings', qty: 1, unitPrice: 30, lineTotal: 30, slug: 'bass.htm', description: 'nickel' },
    ],
  },
];

/* One name with an apostrophe in it, to ask how a person would type it. */
const NAMED_ORDERS = [
  {
    id: 'n1',
    number: 'N.1',
    date: '2024-05-01',
    status: 'Abgeschlossen',
    total: 30,
    itemsTotal: 30,
    shipping: 0,
    complete: true,
    items: [
      { articleNo: 'N1', name: "D'Addario EXL110", qty: 1, unitPrice: 30, lineTotal: 30, slug: 'daddario.htm', description: 'nickel' },
    ],
  },
];

/* Two articles the harvest only half knows: one whose product page was never
 * read, one whose page says it is unavailable today. */
const UNPAGED_ORDERS = [
  {
    id: 'u1',
    number: 'U.1',
    date: '2004-05-30',
    status: 'Abgeschlossen',
    paymentMethod: 'Rechnung',
    total: 29.89,
    itemsTotal: 29.89,
    shipping: 0,
    complete: true,
    items: [{ articleNo: '3934020186', name: 'Example Unread Book', qty: 1, unitPrice: 29.89, lineTotal: 29.89, slug: '3934020186', description: '' }],
  },
  {
    id: 'u2',
    number: 'U.2',
    date: '2005-01-10',
    status: 'Abgeschlossen',
    paymentMethod: 'Rechnung',
    total: 19.9,
    itemsTotal: 19.9,
    shipping: 0,
    complete: true,
    items: [{ articleNo: '4000000001', name: 'Example Sold Out', qty: 1, unitPrice: 19.9, lineTotal: 19.9, slug: '4000000001', description: '' }],
  },
];

const UNPAGED_PRODUCTS = [
  {
    slug: '4000000001',
    title: 'Example Sold Out',
    brand: 'Example',
    live: false,
    price: null,
    availability: "Currently unavailable. We don't know when or if this item will be back in stock.",
    categories: [],
  },
];

const reports = {};
let siteScripts;

test.before(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'thomann-site-'));

  for (const [name, orders, products] of [
    ['main', ORDERS, PRODUCTS],
    ['chips', CHIP_ORDERS, CHIP_PRODUCTS],
    ['returns', RETURN_ORDERS, PRODUCTS],
    ['names', NAMED_ORDERS, PRODUCTS],
    ['unpaged', UNPAGED_ORDERS, UNPAGED_PRODUCTS],
  ]) {
    const dataDir = path.join(root, name, 'data');
    const reportDir = path.join(root, name, 'report');
    const rawDir = path.join(root, name, 'raw');
    await writeJson(path.join(dataDir, 'orders.json'), orders);
    await writeJson(path.join(dataDir, 'products.json'), products);
    await writeRaw(rawDir, 'entry', 'c1', '<html><body><h1>Bestellung vom 01.04.2023</h1><script>track()</script></body></html>');
    await build({ dataDir, reportDir, rawDir, generatedAt: '2026-11-29T12:00:00.000Z' });
    reports[name] = reportDir;
  }

  siteScripts = [];
  for (const name of ['minisearch.js', 'engine.js', 'app.js']) {
    siteScripts.push(await fs.readFile(path.join(reports.main, name), 'utf8'));
  }
});

/** The page for one report, with that report's own dataset. */
async function open(hash = '', which = 'main') {
  const html = await fs.readFile(path.join(reports[which], 'index.html'), 'utf8');
  const data = await fs.readFile(path.join(reports[which], 'data.js'), 'utf8');
  const dom = new JSDOM(html, { url: `https://report.test/${hash}`, runScripts: 'outside-only', pretendToBeVisual: true });
  for (const script of siteScripts.slice(0, 2)) dom.window.eval(script);
  dom.window.eval(data);
  dom.window.eval(siteScripts[2]);
  return dom;
}

const text = (dom, selector) => dom.window.document.querySelector(selector).textContent;
const all = (dom, selector) => [...dom.window.document.querySelectorAll(selector)];
const kpis = (dom) => all(dom, '#kpis .kpi .value').map((node) => node.textContent);
const filteredKpis = (dom) => all(dom, '#kpis-filtered .kpi .value').map((node) => node.textContent);
const filteredNotes = (dom) => all(dom, '#kpis-filtered .kpi .note').map((node) => node.textContent);
const articles = (dom) => all(dom, '#results tr td:nth-child(2) > :first-child').map((node) => node.textContent);
const orderNumbers = (dom) => all(dom, '#results tr td:nth-child(2) a:not(.offline-link)').map((node) => node.textContent);
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));
const money = (value) => value.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

async function perOrder(dom) {
  dom.window.document.getElementById('view-orders').click();
  return dom;
}

test('the page opens on every article the harvest found', async () => {
  const dom = await open();
  assert.match(text(dom, '#dataset-meta'), /^2 orders/);
  assert.deepEqual(articles(dom), ['Example Gigbag', 'Example Stage Piano', 'Example Bass Strings'],
    'newest first: what was bought last is what a reader wants to see');
  assert.equal(text(dom, '#results-count'), '3 article lines · 649,80\u00a0€ in articles');
  assert.equal(kpis(dom)[0], '2');
  assert.equal(dom.window.document.getElementById('kpis-filtered').hidden, true,
    'with nothing filtered the two number rows would be the same row');
});

test('the numbers under the search box say what they are part of', async () => {
  const dom = await open('#q=gigbag');

  assert.equal(kpis(dom)[0], '2', 'the whole harvest keeps both orders');
  assert.equal(kpis(dom)[3], (649.8).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));
  assert.equal(filteredKpis(dom)[0], '1', 'the filter keeps one order');
  assert.equal(filteredNotes(dom)[0], 'of 2');
  assert.equal(filteredNotes(dom)[3], 'of ' + (649.8).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));
});

test('typing narrows the report to the articles the words reach', async () => {
  const dom = await open();
  const input = dom.window.document.getElementById('q');
  input.value = 'gigbag';
  input.dispatchEvent(new dom.window.Event('input'));
  await settle();

  assert.deepEqual(articles(dom), ['Example Gigbag']);
  assert.equal(filteredKpis(dom)[0], '1');
  assert.equal(filteredKpis(dom)[3], (30).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));
});

test('a category chip keeps what is below it, and the URL remembers the question', async () => {
  const dom = await open();
  const chip = all(dom, '.chip').find((node) => node.textContent.startsWith('Gitarren und Bässe'));
  chip.click();

  assert.equal(filteredKpis(dom)[0], '2');
  assert.deepEqual(articles(dom), ['Example Gigbag', 'Example Bass Strings']);
  assert.match(dom.window.location.hash, /c=Gitarren\+und\+B%C3%A4sse/);
  assert.ok(all(dom, '.pill').some((pill) => pill.textContent.includes('Gitarren und Bässe')));
});

test('a year bar narrows to that year', async () => {
  const dom = await open();
  const bar = all(dom, '#by-year .chart-cell').find((node) => node.textContent.startsWith('2024'));
  bar.click();

  assert.deepEqual(articles(dom), ['Example Bass Strings']);
  assert.match(dom.window.location.hash, /y=2024/);
});

test('a link to a filtered view opens on that view', async () => {
  const dom = await open('#c=Tasteninstrumente');
  assert.deepEqual(articles(dom), ['Example Stage Piano']);
  assert.equal(filteredKpis(dom)[0], '1');
});

test('the same filter can be read per order', async () => {
  const dom = await perOrder(await open());

  assert.deepEqual(orderNumbers(dom), ['2025.1', '2024.1']);
  assert.match(dom.window.location.hash, /v=orders/);
  assert.equal(dom.window.document.getElementById('view-orders').getAttribute('aria-pressed'), 'true');
});

test('the card at the end of an order row shows the articles it was made of', async () => {
  const dom = await perOrder(await open());
  all(dom, '#results tr.clickable')[0].querySelector('button.expand').click();

  const items = all(dom, '.order-items li .name').map((node) => node.textContent);
  assert.deepEqual(items, ['Example Stage Piano', 'Example Gigbag']);
  assert.equal(all(dom, '.order-items a')[0].getAttribute('href'), 'pages/article-piano.html',
    'a product name leads to our own page for it, not to the shop');
});

test('the handle that opens an order sits where the reading starts, and says what it did', async () => {
  const dom = await perOrder(await open());
  const handle = () => all(dom, '#results tr.clickable')[0].querySelector('button.expand');

  assert.equal(handle().closest('.summary-line').firstElementChild, handle(),
    'the handle comes before the article names it opens');
  assert.equal(handle().getAttribute('aria-expanded'), 'false');

  handle().click();

  assert.equal(handle().getAttribute('aria-expanded'), 'true', 'and it says the order is open now');
  assert.equal(all(dom, '.order-items li').length > 0, true, 'because the articles are below it');
});

test('clearing brings the whole report back', async () => {
  const dom = await open('#q=piano');
  assert.deepEqual(articles(dom), ['Example Stage Piano']);

  dom.window.document.getElementById('reset').click();
  assert.equal(articles(dom).length, 3);
  assert.equal(dom.window.location.hash, '');
});

test('a filter that reaches nothing says so', async () => {
  const dom = await open('#q=bassoon');
  assert.match(text(dom, '#results'), /Nothing matches this filter/);
});

test('the any-word switch widens a two-word search', async () => {
  const dom = await open('#q=bass+piano');
  assert.deepEqual(articles(dom), []);
  assert.ok(all(dom, '#results .chip').some((node) => node.textContent === 'try any word'));

  dom.window.document.getElementById('mode-any').click();
  assert.deepEqual(articles(dom), ['Example Stage Piano', 'Example Bass Strings']);
  assert.match(dom.window.location.hash, /any=1/);
  assert.equal(dom.window.document.getElementById('mode-any').getAttribute('aria-pressed'), 'true');
});

test('a quoted word is asked for exactly, and the page says which word that was', async () => {
  const loose = await open('#q=pian');
  assert.deepEqual(articles(loose), ['Example Stage Piano'], 'a word still being typed reaches what begins with it');

  const exact = await open('#q=%22piano%22');
  assert.deepEqual(articles(exact), ['Example Stage Piano']);
  assert.match(text(exact, '#results-count'), /· exactly "piano"/, 'the page says the word was demanded, not guessed');

  const half = await open('#q=%22pian%22');
  assert.deepEqual(articles(half), [], 'in quotes, half a word is not a word');
});

test('the month chart has an axis a person can read', async () => {
  const dom = await open();

  const ticks = all(dom, '#by-month .chart-y span').map((node) => node.textContent);
  assert.equal(ticks.length, 3);
  assert.equal(ticks[2], '0');
  assert.ok(ticks[0].endsWith('€'), `a top tick should be an amount, got "${ticks[0]}"`);

  const labels = all(dom, '#by-month .chart-label').map((node) => node.textContent).filter(Boolean);
  assert.ok(labels.length >= 1);
  assert.ok(labels.every((label) => /^\d{1,2}\/\d{2}$/.test(label)), labels.join(', '));
});

test('one year graph shows the articles and the shipping of that year', async () => {
  const dom = await open();
  const column = all(dom, '#by-year .chart-cell').find((node) => node.textContent.startsWith('2024'));

  assert.ok(column.querySelector('.bar-articles'), 'the articles are the base of the column');
  assert.ok(column.querySelector('.bar-shipping'), 'the shipping sits on top of them');
  assert.match(column.getAttribute('title'), /24,80\u00a0€/);
  assert.match(column.getAttribute('title'), /19,80\u00a0€ in articles \+ 5,00\u00a0€ shipping/);
  assert.equal(all(dom, '#by-year .chart-cell').length, 2, 'one column per year, not two lists');
});

/* ---- every pill, clicked -------------------------------------------------
 *
 * One test per kind of pill, each clicking the pill the page offers and then
 * asking the results table what is left. The first is the trivial case (a year);
 * the rest are the ones where a chip can quietly select nothing.
 */

const openChips = (hash = '') => open(hash, 'chips');
const chipNamed = (dom, label) => all(dom, '#chips .chip').find((node) => node.textContent.startsWith(label));

test('the year pill keeps that year', async () => {
  const dom = await openChips();
  chipNamed(dom, '2023').click();

  assert.deepEqual(articles(dom), ['Example Mystery Box', 'Thomann E-Guitar Gigbag Eco']);
  assert.equal(text(dom, '#results-count'), '2 article lines · 50,00\u00a0€ in articles');
  assert.match(dom.window.location.hash, /y=2023/);
});

test('the numbers on the chips follow the filter, without zeroing their own group', async () => {
  const dom = await openChips();
  const number = (label) => chipNamed(dom, label).querySelector('.count').textContent;

  assert.equal(number('2023'), money(50), 'every year counts what it holds');
  assert.equal(number('2024'), money(620));

  chipNamed(dom, 'Tasteninstrumente').click();

  assert.equal(number('2024'), money(600), 'the chosen area left 600 € in 2024');
  assert.equal(number('2023'), money(0), 'and nothing in 2023');
  assert.equal(chipNamed(dom, '2023').disabled, true, 'so that chip is dimmed, not gone');
  assert.equal(chipNamed(dom, '2024').disabled, false);
  assert.equal(number('Gitarren und Bässe'), money(60),
    'a group never counts itself: the other areas still say what they hold');
});

test('the area pill keeps everything below the area', async () => {
  const dom = await openChips();
  chipNamed(dom, 'Tasteninstrumente').click();

  assert.deepEqual(articles(dom), ['Example Stage Piano']);
  assert.equal(filteredKpis(dom)[3], (600).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));
});

test('one selected area offers its sub-areas as pills of their own', async () => {
  const dom = await openChips();
  assert.equal(chipNamed(dom, 'Gitarren Zubehör'), undefined, 'no sub-area pills before an area is chosen');

  chipNamed(dom, 'Gitarren und Bässe').click();
  chipNamed(dom, 'Gitarren Zubehör').click();

  assert.deepEqual(articles(dom), ['Thomann E-Guitar Gigbag Eco'],
    'a sub-area narrows the area; it must not leave the strings in');
  assert.equal(all(dom, '.pill').length, 1, 'the area is replaced by its child, not kept beside it');
});

test('the brand pill keeps that brand', async () => {
  const dom = await openChips();
  chipNamed(dom, 'Thomann').click();

  assert.deepEqual(articles(dom), ['Thomann E-Guitar Gigbag Eco']);
  assert.match(dom.window.location.hash, /b=Thomann/);
});

test('the pill for articles without a brand keeps those articles', async () => {
  const dom = await openChips();
  chipNamed(dom, '(no brand)').click();

  assert.deepEqual(articles(dom), ['Example Mystery Box']);
  assert.equal(filteredKpis(dom)[0], '1');
  assert.ok(all(dom, '.pill').some((pill) => pill.textContent.includes('(no brand)')));
});

test('the pill for articles without a category keeps those articles', async () => {
  const dom = await openChips();
  chipNamed(dom, '(uncategorised)').click();

  assert.deepEqual(articles(dom), ['Example Mystery Box']);
});

test('the payment pill keeps the orders paid that way', async () => {
  const dom = await openChips();
  chipNamed(dom, 'Rechnung').click();

  assert.deepEqual(articles(dom), ['Example Bass Strings', 'Example Stage Piano']);
  assert.equal(text(dom, '#results-count'), '2 article lines · 620,00\u00a0€ in articles');
});

test('a status keeps the orders that ended that way, in three answers instead of a thousand', async () => {
  const dom = await openChips();
  const statuses = all(dom, '.chip-row')
    .find((row) => row.textContent.startsWith('Status'))
    .querySelectorAll('.chip:not(.period)');

  const names = [...statuses].map((chip) => chip.textContent.replace(/\s*\d+×$/, ''));
  assert.ok(names.length <= 3, 'three answers at most, not one chip per sentence the shop wrote');
  assert.deepEqual(names.filter((name) => ['delivered', 'cancelled', 'open'].indexOf(name) === -1), [],
    'and every one of them is one of those three');

  chipNamed(dom, 'delivered').click();
  assert.deepEqual(articles(dom), [
    'Example Bass Strings',
    'Example Stage Piano',
    'Example Mystery Box',
    'Thomann E-Guitar Gigbag Eco',
  ]);
  assert.match(dom.window.location.hash, /s=delivered/);
});

test('the period beside the statuses leaves out everything older than it', async () => {
  const dom = await openChips();
  const select = dom.window.document.getElementById('period');

  assert.deepEqual([...select.options].map((option) => option.textContent),
    ['all time', 'last 90 days', 'last year', 'last 3 years', 'last 5 years', 'last 10 years']);

  select.value = '1y';
  select.dispatchEvent(new dom.window.Event('change'));

  assert.equal(text(dom, '#results-count'), 'nothing', 'the newest order in this dataset is from 2024-06-01');
  assert.match(dom.window.location.hash, /t=1y/);
  assert.ok(all(dom, '.pill').some((pill) => pill.textContent.includes('last year')));
});

test('a click on a header sorts that column, and a second click turns it around', async () => {
  const dom = await openChips();
  const header = (label) => all(dom, '#results th.sortable')
    .find((th) => th.textContent.startsWith(label));

  assert.equal(header('Pieces').getAttribute('aria-sort'), 'none', 'nothing is sorted until a header is asked');

  header('Paid').querySelector('button').click();
  assert.deepEqual(articles(dom), ['Example Stage Piano', 'Thomann E-Guitar Gigbag Eco', 'Example Bass Strings', 'Example Mystery Box'],
    'first click: the biggest amount first');
  assert.equal(header('Paid').getAttribute('aria-sort'), 'descending');

  header('Paid').querySelector('button').click();
  assert.deepEqual(articles(dom), ['Example Mystery Box', 'Example Bass Strings', 'Thomann E-Guitar Gigbag Eco', 'Example Stage Piano'],
    'second click: the same column the other way up');
  assert.equal(header('Paid').getAttribute('aria-sort'), 'ascending');
  assert.match(decodeURIComponent(dom.window.location.hash), /sort=items:paid:asc/);
});

test('the tables below sort too, and by their own columns', async () => {
  const dom = await openChips();
  const header = (table, label) => all(dom, '#' + table + ' th.sortable')
    .find((th) => th.textContent.startsWith(label));

  const products = () => all(dom, '#by-product tr.clickable').map((row) => row.children[0].querySelector('span').textContent);

  header('by-product', 'Spent').querySelector('button').click();
  assert.equal(products()[0], 'Example Stage Piano', 'the article that cost most comes first');

  header('by-product', 'Spent').querySelector('button').click();
  assert.equal(products()[0], 'Example Mystery Box', 'and the other way up on the second click');

  header('periods', 'Spent').querySelector('button').click();
  const years = all(dom, '#periods tr.clickable').map((row) => row.children[0].textContent);
  assert.equal(years[0], '2024', 'the dearest year first, not the newest');
});

test('clicking an article in the top-articles table keeps that article', async () => {
  const dom = await openChips();
  const row = all(dom, '#by-product tr.clickable').find((node) => node.textContent.includes('Example Mystery Box'));
  row.click();

  assert.deepEqual(articles(dom), ['Example Mystery Box']);
});

test('a pill can be taken off again', async () => {
  const dom = await openChips();
  chipNamed(dom, '2023').click();
  assert.equal(articles(dom).length, 2);

  const remove = all(dom, '.pill button')[0];
  remove.click();

  assert.equal(articles(dom).length, 4);
  assert.equal(dom.window.location.hash, '');
});

test('every order offers the document the report wrote for it', async () => {
  const dom = await perOrder(await openChips());
  const local = all(dom, '#results a[href^="pages/"]');

  assert.deepEqual(local.map((link) => link.getAttribute('href')).sort(), ['pages/order-c1.html', 'pages/order-c2.html']);
  assert.match(local[0].getAttribute('title'), /document/);
});

test('the article view links each line to its order document and its article document', async () => {
  const dom = await openChips();
  const local = all(dom, '#results a[href^="pages/"]');
  const orders = local.filter((link) => /^pages\/order-c[12]\.html$/.test(link.getAttribute('href')));
  const articles = local.filter((link) => /^pages\/article-/.test(link.getAttribute('href')));

  assert.equal(orders.length, 4, 'one per article line');
  assert.ok(articles.length >= 1, 'and the article document where we harvested one');

  const offlineButtons = all(dom, '#results a.offline-link');
  assert.ok(offlineButtons.length >= 1, 'the article document has its own button');
  assert.ok(offlineButtons.every((link) => /^pages\//.test(link.getAttribute('href'))),
    'and every one of those is one of our own files');
  assert.ok(articles.some((link) => link.textContent !== 'offline'),
    'the article name reaches it too, not only the small button');
});

test('an order opened under a filter marks the articles the filter leaves out', async () => {
  const dom = await openChips('#c=Gitarren+und+B%C3%A4sse+%3E+Gitarren+Zubeh%C3%B6r');
  await perOrder(dom);

  const row = all(dom, '#results tr.clickable').find((node) => node.textContent.includes('C.1'));
  row.querySelector('button.expand').click();

  const items = all(dom, '.order-items li');
  assert.deepEqual(items.map((li) => li.querySelector('.name').textContent), ['Thomann E-Guitar Gigbag Eco', 'Example Mystery Box']);
  assert.equal(items[0].classList.contains('not-in-filter'), false);
  assert.ok(items[1].classList.contains('not-in-filter'), 'the mystery box is outside the filter and says so');
  assert.match(items[1].textContent, /outside the current filter/);
});

test('top articles say in which years an article was bought', async () => {
  const dom = await openChips();
  const row = all(dom, '#by-product tr.clickable').find((node) => node.textContent.includes('Example Mystery Box'));

  assert.equal(row.children[1].textContent, '2023', 'the years column');
});

test('an article whose page was never read still gets a document of its own', async () => {
  const dom = await open('', 'unpaged');
  const row = all(dom, '#results tr.clickable').find((node) => node.textContent.includes('Example Unread Book'));
  const name = row.querySelector('td:nth-child(2) a');

  assert.equal(row.textContent.includes('no longer sold'), false, 'nobody read its page, so nobody may say it is gone');
  assert.equal(row.textContent.includes('not for sale'), false);
  assert.equal(name.getAttribute('href'), 'pages/article-3934020186.html',
    'the purchase gets a document of its own, not a link away from the report');
  assert.equal(name.hasAttribute('target'), false, 'and that document opens in place');

  const document = await fs.readFile(path.join(reports.unpaged, 'pages/article-3934020186.html'), 'utf8');
  assert.match(document, /Example Unread Book/, 'it says what was bought');
  assert.match(document, /has not been harvested yet/, 'and what it does not know');
  assert.match(document, /amazon\.de\/-\/en\/dp\/3934020186/, 'with the address of the page it is missing');
});

test('an article whose page says it is unavailable is said to be unavailable, and is still linked', async () => {
  const dom = await open('', 'unpaged');
  const row = all(dom, '#results tr.clickable').find((node) => node.textContent.includes('Example Sold Out'));

  assert.match(row.textContent, /not for sale at the moment/, 'the page said so, in the page\'s own sense');
  assert.equal(row.querySelector('td:nth-child(2) a').getAttribute('href'), 'pages/article-4000000001.html',
    'its page was harvested, so the name opens our own copy of it');
});

test('an article that is no longer sold says so and is not linked', async () => {
  const dom = await openChips('#p=strings.htm');
  const row = all(dom, '#results tr.clickable')[0];

  assert.match(row.textContent, /no longer sold/);
  const links = [...row.children[1].querySelectorAll('a')].map((link) => link.getAttribute('href'));
  assert.deepEqual([...new Set(links)], ['pages/article-strings.html'],
    'the name and the offline button both lead to our own copy, never to a page the shop took down');
  assert.ok(row.children[3].querySelector('a'), 'the order itself is still reachable');
});

test('a price that moved today is named, an unchanged one is not', async () => {
  const dom = await openChips('#q=piano');
  const moved = all(dom, '#results tr.clickable')[0];
  const same = await openChips('#q=gigbag');

  assert.match(moved.children[5].textContent, /now 649,00/, 'the piano is dearer now');
  assert.doesNotMatch(all(same, '#results tr.clickable')[0].children[5].textContent, /now/);
});

test('the order number goes to the shop, the offline button to our own copy', async () => {
  const dom = await open();
  const row = all(dom, '#results tr.clickable').find((node) => node.textContent.includes('2025.1'));
  const links = row.querySelector('.order-links').querySelectorAll('a');

  assert.equal(links[0].textContent, '2025.1');
  assert.match(links[0].getAttribute('href'), /^https:\/\/www\.amazon\.de\//);
  assert.equal(links[1].textContent, 'offline');
  assert.match(links[1].getAttribute('href'), /^pages\/order-o2\.html$/, 'a file beside the report, not a shop address');
});

const labels = (dom) => all(dom, '#kpis .kpi .label').map((node) => node.textContent);

test('the spend is said once, not once as articles and once as paid', async () => {
  const dom = await open();
  const money = labels(dom).filter((label) => /spent|paid/i.test(label));

  assert.deepEqual(money, ['spent on articles']);
});

const kpiValue = (dom, label) => {
  const card = all(dom, '#kpis .kpi').find((node) => node.querySelector('.label').textContent === label);
  return card ? card.querySelector('.value').textContent : null;
};

test('a returned amount is named, and only when something was returned', async () => {
  const withReturn = await open('', 'returns');
  const without = await open('', 'chips');

  assert.equal(kpiValue(withReturn, 'returned'), (30).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));
  assert.equal(kpiValue(withReturn, 'spent on articles'), (60).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }),
    'the credit note does not eat into what was spent');
  assert.ok(!labels(without).some((label) => label.includes('returned')), 'nothing was returned there');
});

test('clicking an article row reads its document in this tab, it does not quietly filter', async () => {
  const dom = await open();
  const opened = [];
  dom.window.open = (href) => { opened.push(href); return null; };

  const row = all(dom, '#results tr.clickable')[0];
  row.click();

  assert.deepEqual(opened, [], 'our own document is read in this tab, not sent to another one');
  assert.equal(row.querySelector('a[href]').getAttribute('href'), 'pages/article-gigbag.html',
    'the row points at the document the click reads');
  assert.equal(dom.window.location.hash, '', 'a click must not change the question');
});

test('our own documents open in this tab; only the shop gets a new one', async () => {
  const dom = await open();
  const anchors = all(dom, '#results a[href]');
  const mine = anchors.filter((anchor) => !/^https?:/.test(anchor.getAttribute('href')));
  const theirs = anchors.filter((anchor) => /^https?:/.test(anchor.getAttribute('href')));

  assert.ok(mine.length > 0, 'the report links its own documents');
  assert.deepEqual(mine.filter((anchor) => anchor.hasAttribute('target')).map((anchor) => anchor.getAttribute('href')), [],
    'a document of ours replaces the page, it does not open a tab');
  assert.ok(theirs.length > 0, 'and it links the shop too');
  assert.deepEqual(theirs.filter((anchor) => anchor.getAttribute('target') !== '_blank').map((anchor) => anchor.getAttribute('href')), [],
    'the shop is not part of the report, so its page gets its own tab');
});

test('top articles can be ranked by what one piece cost', async () => {
  const dom = await openChips();
  const order = () => all(dom, '#by-product tr.clickable').map((row) => row.querySelector('span').textContent);

  dom.window.document.getElementById('rank-piece').click();

  assert.equal(dom.window.document.getElementById('rank-piece').getAttribute('aria-pressed'), 'true');
  assert.match(dom.window.location.hash, /r=piece/);
  assert.deepEqual(order(), ['Example Stage Piano', 'Thomann E-Guitar Gigbag Eco', 'Example Bass Strings', 'Example Mystery Box']);
});

test('a returned piece is not counted as a piece kept, and the returned money is a column', async () => {
  const dom = await open('', 'returns');
  const head = all(dom, '#by-product th').map((node) => node.textContent);
  const row = all(dom, '#by-product tr.clickable').find((node) => node.textContent.includes('Example Bass Strings'));

  assert.deepEqual(head, ['Article', 'Years', 'Pieces', 'Piece', 'Orders', 'Spent', 'Returned']);
  assert.equal(row.children[2].textContent, '1', 'one was bought; the credit note is not a second piece');
  assert.equal(row.children[5].textContent, money(30), 'what that one cost');
  assert.equal(row.children[6].textContent, money(30), 'and it came back');
});

test('a name with an apostrophe is found however it is typed', async () => {
  const typed = await open('#q=d\'addar', 'names');
  const dropped = await open('#q=daddar', 'names');
  const middle = await open('#q=addar', 'names');

  assert.deepEqual(articles(typed), ["D'Addario EXL110"]);
  assert.deepEqual(articles(dropped), ["D'Addario EXL110"]);
  assert.deepEqual(articles(middle), ["D'Addario EXL110"], 'the middle of the name, which is not how it starts');
});

test('a fragment from the middle of a word is found, and the page says why', async () => {
  const dom = await open('#q=xamp');

  assert.equal(articles(dom).length, 3, 'every "Example …" article');
  assert.match(text(dom, '#results-count'), /matched inside the words/);
});

test('the numbers row says spent, returned and spent after returns', async () => {
  const dom = await open('', 'returns');

  assert.equal(kpiValue(dom, 'spent on articles'), money(60));
  assert.equal(kpiValue(dom, 'returned'), money(30));
  assert.equal(kpiValue(dom, 'spent after returns'), money(30));
  assert.equal(kpiValue(await open('', 'chips'), 'spent after returns'), null, 'nothing came back there, so no third number');
});

test('a credit note is returned money, never a negative total', async () => {
  const dom = await open('', 'returns');
  const head = all(dom, '#results th').map((node) => node.textContent);
  const credit = all(dom, '#results tr.clickable').find((row) => row.textContent.includes('returned'));

  assert.deepEqual(head, ['Date', 'Article', 'Category', 'Order', 'Pieces', 'Unit', 'Paid', 'Returned']);
  assert.equal(credit.children[4].textContent, '—', 'no piece was kept');
  assert.equal(credit.children[6].textContent, '—', 'nothing was paid');
  assert.equal(credit.children[7].textContent, money(30), 'it came back');
});

test('the year column says what came back, so the bar cannot be misread', async () => {
  const dom = await open('', 'returns');
  const bar = all(dom, '#by-year .chart-cell').find((node) => node.textContent.startsWith('2024'));

  assert.match(bar.getAttribute('title'), /30,00\s€ came back/);
  assert.match(text(dom, 'section.panel.wide h2'), /returns not deducted/);
});

test('the month chart shows the whole range in view, gaps and all', async () => {
  const dom = await open();
  const cells = all(dom, '#by-month .chart-cell');
  const labels = cells.map((cell) => cell.querySelector('.chart-label').textContent);

  assert.equal(labels[0], '5/24', 'the first month that is in view');
  assert.equal(labels[labels.length - 1], '2/25', 'the last one, not a cap');
  assert.equal(cells.length, 10, 'every month between them, including the empty ones');
  assert.ok(cells.some((cell) => cell.className.includes('empty')), 'the gaps are drawn, not skipped');
});
