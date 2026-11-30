import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { fetchPictures, pictureKey } from '../src/images.js';
import { createClient } from '../src/client.js';
import { createFileCache } from '../src/cache.js';

test('a picture is cached under the article it belongs to', () => {
  assert.equal(pictureKey({ slug: 'example_gigbag.htm', image: 'https://cdn/thumb/pics/prod/1.jpg' }), 'image/example_gigbag.jpg');
  assert.equal(pictureKey({ articleNo: '100001', image: 'https://cdn/thumb/pics/prod/2.png' }), 'image/100001.png');
  assert.equal(pictureKey({ name: 'No slug', image: 'https://cdn/pics/prod/3.jpeg' }), 'image/No_slug.jpg');
});

async function harness(responses) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'thomann-pictures-'));
  const cache = createFileCache(dir, { encoding: null });
  const asked = [];
  const client = createClient({
    cache,
    polite: { delayMs: 0, maxAttempts: 2, retryAfterCapMs: 1000 },
    sleep: async () => {},
    log: () => {},
    rememberMissing: false,
    request: async (url) => {
      asked.push(url);
      const next = responses.shift();
      if (!next) throw new Error(`unexpected ${url}`);
      return { status: next.status ?? 200, headers: {}, body: Buffer.from(next.body ?? '') };
    },
  });
  return { cache, client, asked };
}

test('the same article picture is downloaded once, however often it was bought', async () => {
  const { client, cache, asked } = await harness([{ body: 'jpeg bytes' }]);
  const items = [
    { slug: 'example_gigbag.htm', image: 'https://cdn/1.jpg' },
    { slug: 'example_gigbag.htm', image: 'https://cdn/1.jpg' },
  ];

  const first = await fetchPictures({ client, cache, items });
  assert.deepEqual(first, { fetched: 1, missing: [] });

  const second = await fetchPictures({ client, cache, items });
  assert.deepEqual(second, { fetched: 0, missing: [] });
  assert.deepEqual(asked, ['https://cdn/1.jpg']);
});

test('a picture that will not come does not stop the others', async () => {
  const { client, cache } = await harness([
    { status: 404, body: '' },
    { body: 'jpeg bytes' },
  ]);
  const items = [
    { slug: 'gone.htm', image: 'https://cdn/gone.jpg' },
    { slug: 'here.htm', image: 'https://cdn/here.jpg' },
  ];

  const result = await fetchPictures({ client, cache, items });
  assert.equal(result.fetched, 1);
  assert.equal(await cache.has('image/here.jpg'), true);
});

test('an article without a picture asks for nothing', async () => {
  const { client, cache, asked } = await harness([]);
  assert.deepEqual(await fetchPictures({ client, cache, items: [{ slug: 'x.htm', image: null }] }), { fetched: 0, missing: [] });
  assert.deepEqual(asked, []);
});

test('two articles that share one picture each get their own file', async () => {
  const { client, cache, asked } = await harness([
    { body: 'jpeg bytes' },
    { body: 'jpeg bytes' },
  ]);
  const items = [
    { slug: 'first.htm', image: 'https://cdn/shared.jpg' },
    { slug: 'second.htm', image: 'https://cdn/shared.jpg' },
  ];

  const result = await fetchPictures({ client, cache, items });

  assert.equal(result.fetched, 2);
  assert.equal(await cache.has(pictureKey(items[0])), true);
  assert.equal(await cache.has(pictureKey(items[1])), true, 'a shared picture belongs to both articles');
  assert.equal(asked.length, 2);
});
