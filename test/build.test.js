import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { build } from '../src/build.js';
import { writeJson } from '../src/fsx.js';

const orders = [
  {
    id: '91482503',
    number: '202600.000001',
    date: '2026-09-30',
    status: 'Abgeschlossen',
    invoice: 'mythomann_invoice_55500002.pdf',
    complete: true,
    total: 113.1,
    itemsTotal: 109.1,
    shipping: 4,
    items: [
      { articleNo: '100002', name: 'Example Gigbag', qty: 4, unitPrice: 14.9, lineTotal: 59.6, slug: 'example_gigbag.htm', description: 'padded' },
    ],
  },
];

const products = [
  { slug: 'example_gigbag.htm', title: 'Example Gigbag', brand: 'Example', categories: ['Gitarren und Bässe', 'Taschen, Koffer & Cases'] },
];

async function built() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'thomann-build-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  await writeJson(path.join(dataDir, 'orders.json'), orders);
  await writeJson(path.join(dataDir, 'products.json'), products);
  const result = await build({ dataDir, reportDir, generatedAt: '2026-11-29T12:00:00.000Z' });
  return { reportDir, ...result };
}

test('the report is the site plus one dataset file and what it shows', async () => {
  const { reportDir } = await built();
  assert.deepEqual((await fs.readdir(reportDir)).sort(), [
    'app.js', 'data.js', 'engine.js', 'index.html', 'minisearch.js', 'pages', 'styles.css',
  ]);
});

test('each order gets a document of our own, not the shop\u2019s page', async () => {
  const { reportDir, pages } = await built();
  assert.equal(pages.written, 1);

  const page = await fs.readFile(path.join(reportDir, 'pages', 'order-91482503.html'), 'utf8');
  assert.match(page, /<h1>Order 202600\.000001<\/h1>/, 'our heading, from our data');
  assert.match(page, /Example Gigbag/);
  assert.doesNotMatch(page, /<script/i, 'nothing runs');
  assert.doesNotMatch(page, /fx-|<svg/i, 'none of the shop\u2019s markup or icons survives');
  assert.doesNotMatch(page, /Lieferanschrift/, 'no address travels with the report');
});

test('the dataset points at the order document', async () => {
  const { reportDir } = await built();
  const source = await fs.readFile(path.join(reportDir, 'data.js'), 'utf8');
  const dataset = JSON.parse(source.slice('window.AMAZON_DB = '.length).replace(/;\s*$/, ''));

  assert.equal(dataset.orders[0].pageLocal, 'pages/order-91482503.html');
});

test('the dataset in data.js is the joined dataset, ready for the page', async () => {
  const { reportDir } = await built();
  const source = await fs.readFile(path.join(reportDir, 'data.js'), 'utf8');

  assert.ok(source.startsWith('window.AMAZON_DB = {'));
  const dataset = JSON.parse(source.slice('window.AMAZON_DB = '.length).replace(/;\s*$/, ''));
  assert.equal(dataset.meta.orders, 1);
  assert.equal(dataset.orders[0].items[0].brand, 'Example');
  assert.equal(dataset.purchases[0].path, 'Gitarren und Bässe > Taschen, Koffer & Cases');
});

test('building reports what it built', async () => {
  const { meta } = await built();
  assert.equal(meta.orders, 1);
  assert.equal(meta.spend, 59.6);
  assert.equal(meta.firstDate, '2026-09-30');
});

test('each bought article gets a document of our own: the offline product page', async () => {
  const { reportDir, pages } = await built();
  assert.equal(pages.articles, 1);

  const page = await fs.readFile(path.join(reportDir, 'pages', 'article-example_gigbag.html'), 'utf8');
  assert.match(page, /<h1>Example Gigbag<\/h1>/);
  assert.match(page, /Gitarren und Bässe &gt; Taschen, Koffer &amp; Cases/);
  assert.match(page, /202600\.000001/, 'the order it came in, by our own number');
  assert.doesNotMatch(page, /<script/i);
});

test('the dataset points at the article document', async () => {
  const { reportDir } = await built();
  const source = await fs.readFile(path.join(reportDir, 'data.js'), 'utf8');
  const dataset = JSON.parse(source.slice('window.AMAZON_DB = '.length).replace(/;\s*$/, ''));

  assert.equal(dataset.purchases[0].articlePage, 'pages/article-example_gigbag.html');
});

test('the report asks the browser for its own scripts by build, not by memory', async () => {
  const { reportDir } = await built();
  const html = await fs.readFile(path.join(reportDir, 'index.html'), 'utf8');

  assert.match(html, /src="app\.js\?v=20261129120000"/);
  assert.match(html, /src="engine\.js\?v=20261129120000"/);
  assert.match(html, /src="data\.js\?v=20261129120000"/, 'the dataset is stamped too: it changes at every harvest');
  assert.match(html, /href="styles\.css\?v=20261129120000"/);
});

test('the order document and the article document point at each other', async () => {
  const { reportDir } = await built();
  const order = await fs.readFile(path.join(reportDir, 'pages', 'order-91482503.html'), 'utf8');
  const article = await fs.readFile(path.join(reportDir, 'pages', 'article-example_gigbag.html'), 'utf8');

  assert.match(order, /href="\.\/article-example_gigbag\.html"/, 'the article name is a door');
  assert.match(article, /href="\.\/order-91482503\.html"/, 'and the order number too');
});

test('an article document counts what was kept apart from what came back', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'thomann-credit-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  await writeJson(path.join(dataDir, 'orders.json'), [
    { ...orders[0], kind: 'credit', id: 'c1', number: '202600.000002' },
    orders[0],
  ]);
  await writeJson(path.join(dataDir, 'products.json'), products);
  await build({ dataDir, reportDir, generatedAt: '2026-11-29T12:00:00.000Z' });

  const page = await fs.readFile(path.join(reportDir, 'pages', 'article-example_gigbag.html'), 'utf8');
  assert.match(page, /<td colspan="2">Bought<\/td><td class="num">4<\/td>/, 'the credit note is not a purchase');
  assert.match(page, /<td colspan="4">Returned<\/td><td class="num">59,60/);
});

test('the order document links the shop page it came from and its invoice', async () => {
  const { reportDir } = await built();
  const page = await fs.readFile(path.join(reportDir, 'pages', 'order-91482503.html'), 'utf8');

  assert.match(page, /<a href="https:\/\/www\.amazon\.de\/-\/en\/your-orders\/order-details\?orderID=91482503">this order on amazon\.de<\/a>/);
  assert.doesNotMatch(page, /invoice \(/, 'no copy harvested yet, so no invoice link either');
});

test('a harvested invoice is copied into the report and linked from its order', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-invoice-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  const invoiceDir = path.join(root, 'invoices');
  const name = '91482503.html';

  await writeJson(path.join(dataDir, 'orders.json'), [{ ...orders[0], invoice: '91482503' }]);
  await writeJson(path.join(dataDir, 'products.json'), products);
  await fs.mkdir(path.join(invoiceDir, 'invoice'), { recursive: true });
  await fs.writeFile(path.join(invoiceDir, 'invoice', name), '<html>invoice</html>');

  const result = await build({ dataDir, reportDir, invoiceDir, generatedAt: '2026-11-29T12:00:00.000Z' });

  assert.equal(result.invoices.copied, 1);
  assert.equal(await fs.readFile(path.join(reportDir, 'invoices', name), 'utf8'), '<html>invoice</html>');
  const page = await fs.readFile(path.join(reportDir, 'pages', 'order-91482503.html'), 'utf8');
  assert.match(page, /<a href="\.\.\/invoices\/91482503\.html">invoice \(printable copy\)<\/a>/);
});

test('an order whose lines cost more than it charged shows both numbers', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-reduced-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  await writeJson(path.join(dataDir, 'orders.json'), [{ ...orders[0], itemsTotal: 180, total: 120 }]);
  await writeJson(path.join(dataDir, 'products.json'), products);
  await build({ dataDir, reportDir, generatedAt: '2026-11-29T12:00:00.000Z' });

  const page = await fs.readFile(path.join(reportDir, 'pages', 'order-91482503.html'), 'utf8');
  assert.match(page, /Articles<\/td><td class="num">180,00/);
  assert.match(page, /Paid<\/td><td class="num">120,00/);
  assert.doesNotMatch(page, /Included in the price/);
});

test('an article the shop cannot sell is not called "on sale"', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-unavailable-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  await writeJson(path.join(dataDir, 'orders.json'), orders);
  await writeJson(path.join(dataDir, 'products.json'), [{
    ...products[0],
    live: false,
    retired: false,
    price: 14.9,
    availability: 'Currently unavailable. We do not know when this item will be back in stock.',
  }]);
  await build({ dataDir, reportDir, generatedAt: '2026-11-29T12:00:00.000Z' });

  const page = await fs.readFile(path.join(reportDir, 'pages', 'article-example_gigbag.html'), 'utf8');

  assert.match(page, /not for sale at the moment/);
  assert.match(page, /Currently unavailable/);
  assert.doesNotMatch(page, /on sale/);
});

test('an invoice is copied as a document, without the shop\'s scripts', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-invoice-scripts-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  const invoiceDir = path.join(root, 'invoices');
  const name = '91482503.html';

  await writeJson(path.join(dataDir, 'orders.json'), [{ ...orders[0], invoice: '91482503' }]);
  await writeJson(path.join(dataDir, 'products.json'), products);
  await fs.mkdir(path.join(invoiceDir, 'invoice'), { recursive: true });
  await fs.writeFile(
    path.join(invoiceDir, 'invoice', name),
    '<html><body><p>Order Summary</p><script>window.uet=1;</script></body></html>',
  );

  await build({ dataDir, reportDir, invoiceDir, generatedAt: '2026-11-29T12:00:00.000Z' });

  const page = await fs.readFile(path.join(reportDir, 'invoices', name), 'utf8');
  assert.match(page, /Order Summary/);
  assert.doesNotMatch(page, /window\.uet/);
});

test('an order the shop never invoiced has no invoice missing', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-no-invoice-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  await writeJson(path.join(dataDir, 'orders.json'), [{ ...orders[0], invoicePopover: null }]);
  await writeJson(path.join(dataDir, 'products.json'), products);

  const result = await build({ dataDir, reportDir, invoiceDir: path.join(root, 'invoices'), generatedAt: '2026-11-29T12:00:00.000Z' });

  assert.equal(result.invoices.missing, 0, 'nothing was offered, so nothing is missing');
});

test('an order the shop invoiced, whose copy did not come, says so', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-lost-invoice-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  await writeJson(path.join(dataDir, 'orders.json'), [{ ...orders[0], invoicePopover: '/your-orders/invoice/popover?orderId=91482503' }]);
  await writeJson(path.join(dataDir, 'products.json'), products);

  const result = await build({ dataDir, reportDir, invoiceDir: path.join(root, 'invoices'), generatedAt: '2026-11-29T12:00:00.000Z' });

  assert.equal(result.invoices.missing, 1);
});

test('the shop\'s own invoice PDF is copied beside the printable one and linked', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-invoice-pdf-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  const pdfDir = path.join(root, 'pdf');

  await writeJson(path.join(dataDir, 'orders.json'), [orders[0]]);
  await writeJson(path.join(dataDir, 'products.json'), products);
  await fs.mkdir(pdfDir, { recursive: true });
  await fs.writeFile(path.join(pdfDir, '91482503.pdf'), Buffer.from('%PDF-1.4 invoice'));

  const result = await build({ dataDir, reportDir, pdfDir, generatedAt: '2026-11-29T12:00:00.000Z' });

  assert.equal(result.pdfs.copied, 1);
  assert.equal(await fs.readFile(path.join(reportDir, 'invoices', '91482503.pdf'), 'latin1'), '%PDF-1.4 invoice');
  const page = await fs.readFile(path.join(reportDir, 'pages', 'order-91482503.html'), 'utf8');
  assert.match(page, /<a href="\.\.\/invoices\/91482503\.pdf">invoice \(PDF\)<\/a>/);
});

test('the PDF count says how many the shop offered, not only how many came', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-pdf-offered-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  const pdfDir = path.join(root, 'pdf');

  await writeJson(path.join(dataDir, 'orders.json'), [
    { ...orders[0], invoicePdfOffered: true },
    { ...orders[0], id: 'second', number: 'second', invoicePdfOffered: true },
    { ...orders[0], id: 'third', number: 'third', invoicePdfOffered: false },
  ]);
  await writeJson(path.join(dataDir, 'products.json'), products);
  await fs.mkdir(pdfDir, { recursive: true });
  await fs.writeFile(path.join(pdfDir, '91482503.pdf'), Buffer.from('%PDF-1.4 invoice'));

  const result = await build({ dataDir, reportDir, pdfDir, generatedAt: '2026-11-29T12:00:00.000Z' });

  assert.deepEqual(result.pdfs, { copied: 1, offered: 2 });
});

test('an order that was paid for less than it was placed for says what was taken off', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-reduced-by-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  await writeJson(path.join(dataDir, 'orders.json'), [{ ...orders[0], discount: 5.12 }]);
  await writeJson(path.join(dataDir, 'products.json'), products);
  await build({ dataDir, reportDir, generatedAt: '2026-11-30T03:00:00.000Z' });

  const page = await fs.readFile(path.join(reportDir, 'pages', 'order-91482503.html'), 'utf8');

  assert.match(page, /<td colspan="3">Taken off<\/td><td class="num">−5,12/);
});

test('an order the shop would not hand over says which figures are unknown', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-partial-'));
  const dataDir = path.join(root, 'data');
  const reportDir = path.join(root, 'report');
  await writeJson(path.join(dataDir, 'orders.json'), [{ ...orders[0], complete: false, total: null, itemsTotal: null }]);
  await writeJson(path.join(dataDir, 'products.json'), products);
  await build({ dataDir, reportDir, generatedAt: '2026-11-30T04:00:00.000Z' });

  const page = await fs.readFile(path.join(reportDir, 'pages', 'order-91482503.html'), 'utf8');

  assert.match(page, /The shop did not hand over this order’s own page/, 'the reader is told why the prices are missing');
});
