import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { snapshot, unpack } from '../src/package.js';

const META = {
  orders: 74,
  creditNotes: 7,
  purchases: 141,
  items: 192,
  spend: 7881.7,
  returned: 751.27,
  products: 112,
  firstDate: '2001-04-17',
  lastDate: '2026-09-30',
};

/** A report as build leaves it, small enough to read: one of each kind. */
async function aReport() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'thomann-report-'));
  const write = async (name, body) => {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.writeFile(path.join(dir, name), body);
  };
  await write('index.html', '<!doctype html><h1>report</h1>');
  await write('data.js', `window.AMAZON_DB = ${JSON.stringify({ meta: META, orders: [], purchases: [] })};\n`);
  await write('styles.css', 'body { color: black }');
  await write('pages/order-1905950.html', '<h1>order</h1>');
  await write('pages/article-fender-strat.html', '<h1>article</h1>');
  await write('invoices/mythomann_invoice_1.pdf', '%PDF-1.4');
  await write('images/fender-strat.jpg', Buffer.from([0xff, 0xd8, 0xff]));
  await write('.DS_Store', 'droppings');
  return dir;
}

async function somewhere() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'thomann-pack-'));
}

const exists = (file) => fs.access(file).then(() => true, () => false);
const listing = (zip) => execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).trim().split('\n');
const inside = (zip, name) => execFileSync('unzip', ['-p', zip, name], { encoding: 'utf8' });
const packed = async (reportDir, date = new Date('2026-11-30T09:15:00')) =>
  snapshot({ reportDir, destination: path.join(await somewhere(), 'report.zip'), date });

test('the report sits at the root of the archive, so index.html is the way in', async () => {
  const bundle = await packed(await aReport());

  assert.deepEqual(listing(bundle.destination), [
    'README.txt',
    'data.js',
    'images/fender-strat.jpg',
    'index.html',
    'invoices/mythomann_invoice_1.pdf',
    'pages/article-fender-strat.html',
    'pages/order-1905950.html',
    'styles.css',
  ]);
  assert.equal(bundle.files, 8);
  assert.equal(bundle.bytes, (await fs.stat(bundle.destination)).size);
});

test('the note at the top says what the archive is, what it holds, and what not to do with it', async () => {
  const bundle = await packed(await aReport());
  const notes = inside(bundle.destination, 'README.txt');

  assert.match(notes, /Packaged 2026-11-30/);
  assert.match(notes, /Open index\.html/);
  assert.match(notes, /74 orders from 2001-04-17 to 2026-09-30/);
  assert.match(notes, /7 credit notes/);
  assert.match(notes, /7\.881,70/);
  assert.match(notes, /751,27/);
  assert.match(notes, /1 order document and 1 article document/);
  assert.match(notes, /1 invoice document/);
  assert.match(notes, /not a thing to publish/);
});

test('a folder with no report in it is refused, and says how to build one', async () => {
  const empty = await somewhere();
  const destination = path.join(empty, 'report.zip');

  await assert.rejects(
    snapshot({ reportDir: empty, destination }),
    /no report to package .*npm run report/,
  );
  assert.equal(await exists(destination), false, 'nothing half-written is left behind');
});

test('unpacked, it is the same folder a shell can read', async () => {
  const destination = path.join(await somewhere(), 'report');
  const bundle = await unpack({ reportDir: await aReport(), destination, date: new Date('2026-11-30') });

  assert.equal(await fs.readFile(path.join(destination, 'index.html'), 'utf8'), '<!doctype html><h1>report</h1>');
  assert.equal(await exists(path.join(destination, '.DS_Store')), false);
  assert.equal(bundle.files, 8);
});
