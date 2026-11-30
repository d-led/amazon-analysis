import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseProduct, fullSize } from '../src/parse/product.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const product = async (name, slug) =>
  parseProduct(await fs.readFile(path.join(fixtures, name), 'utf8'), { slug });

test('a product page says what the article is and where it sits in the shop', async () => {
  const article = await product('product-B09BZF7DPH.html', 'B09BZF7DPH');

  assert.equal(article.title, 'Example Guitar Picks 0.8 mm Clear');
  assert.equal(article.brand, 'Example Picks', 'the name the byline gives, not one cut from the title');
  assert.deepEqual(article.categories, [
    'Musical Instruments & DJ',
    'Guitars, Basses & Kits',
    'Accessories',
    'Picks & Pick Holders',
  ]);
});

test('what it costs today, and whether it can be bought', async () => {
  const article = await product('product-B09BZF7DPH.html', 'B09BZF7DPH');

  assert.equal(article.price, 14.49);
  assert.equal(article.availability, 'Only 3 left in stock.');
  assert.equal(article.live, true);
  assert.equal(article.retired, false);
});

test('every picture the page carries is kept, not just the first', async () => {
  const article = await product('product-B09BZF7DPH.html', 'B09BZF7DPH');

  assert.ok(article.pictures.length >= 2, `pictures: ${article.pictures.length}`);
  assert.equal(new Set(article.pictures).size, article.pictures.length);
  assert.equal(article.image, article.pictures[0]);
  assert.match(article.image, /^https:\/\/m\.media-amazon\.com\/.*images\/I\//);
});

test('a picture is asked for at full size, whatever size the page linked', () => {
  assert.equal(
    fullSize('https://m.media-amazon.com/images/I/41A97P891GL._AC_US40_.jpg'),
    'https://m.media-amazon.com/images/I/41A97P891GL.jpg',
  );
  assert.equal(fullSize('data:image/gif;base64,AAA'), null);
});

test('an article the shop no longer sells says so, with no price to trust', async () => {
  const article = await product('product-B0BFKHHDZD.html', 'B0BFKHHDZD');

  assert.equal(article.live, false);
  assert.match(article.availability, /unavailable|out of stock/i);
  assert.equal(article.price, null);
});
