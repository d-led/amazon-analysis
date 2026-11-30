import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createClient } from '../src/client.js';
import { createFileCache } from '../src/cache.js';

/* A client that fakes the shop and the clock: what matters is how many times it
   asks, how long it waits, and that it stops asking for what it has. */

const POLITE = { delayMs: 900, maxAttempts: 3, retryAfterCapMs: 60_000 };

async function harness(responses, options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'thomann-client-'));
  const cache = createFileCache(dir, { encoding: options.encoding ?? 'utf8' });
  const asked = [];
  const slept = [];
  let clock = 1_000_000;

  const client = createClient({
    cache,
    polite: POLITE,
    rememberMissing: options.rememberMissing ?? true,
    now: () => clock,
    sleep: async (ms) => { slept.push(ms); clock += ms; },
    log: () => {},
    request: async (url) => {
      asked.push(url);
      const next = responses.shift();
      if (!next) throw new Error(`unexpected request ${url}`);
      return { status: next.status ?? 200, headers: next.headers ?? {}, body: next.body ?? '' };
    },
  });

  return { client, cache, asked, slept, dir };
}

test('a page is fetched once and answered from the cache afterwards', async () => {
  const { client, asked } = await harness([{ body: '<html>one</html>' }]);

  assert.equal(await client.get('product/example.htm', 'https://shop/de/example.htm'), '<html>one</html>');
  assert.equal(await client.get('product/example.htm', 'https://shop/de/example.htm'), '<html>one</html>');

  assert.deepEqual(asked, ['https://shop/de/example.htm']);
  assert.equal(client.stats().hits, 1);
});

test('cached pages survive the client, because the cache is the folder', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'thomann-client-'));
  const cache = createFileCache(dir);
  await cache.write('entry/1.html', '<html>kept</html>');

  const client = createClient({
    cache,
    request: async () => { throw new Error('must not be asked'); },
    sleep: async () => {},
  });

  assert.equal(await client.get('entry/1.html', 'https://shop/de/x'), '<html>kept</html>');
});

test('requests to different pages are spaced by the pause', async () => {
  const { client, slept } = await harness([
    { body: 'a' },
    { body: 'b' },
    { body: 'c' },
  ]);

  await client.get('product/a', 'https://shop/de/a');
  await client.get('product/b', 'https://shop/de/b');
  await client.get('product/c', 'https://shop/de/c');

  assert.deepEqual(slept, [900, 900]);
});

test('a page that answers 429 is retried after the time the shop asked for', async () => {
  const { client, asked, slept } = await harness([
    { status: 429, headers: { 'retry-after': '7' } },
    { body: 'finally' },
  ]);

  assert.equal(await client.get('product/busy', 'https://shop/de/busy'), 'finally');
  assert.equal(asked.length, 2);
  assert.deepEqual(slept, [7000]);
});

test('a pause longer than an hour is capped, not obeyed', async () => {
  const { client, slept } = await harness([
    { status: 503, headers: { 'retry-after': '86400' } },
    { body: 'ok' },
  ]);

  await client.get('product/slow', 'https://shop/de/slow');
  assert.deepEqual(slept, [POLITE.retryAfterCapMs]);
});

test('a discontinued article is remembered instead of retried forever', async () => {
  const { client, cache, asked } = await harness([{ status: 404, body: '<html>not here</html>' }]);

  assert.equal(await client.get('product/gone', 'https://shop/de/gone'), '<html>not here</html>');
  assert.equal(await client.get('product/gone', 'https://shop/de/gone'), '<html>not here</html>');
  assert.equal(asked.length, 1);
  assert.equal(await cache.read('product/gone'), '<html>not here</html>');
});

test('a page that keeps failing stops the harvest with the url it failed on', async () => {
  const { client } = await harness([
    { status: 429 },
    { status: 429 },
    { status: 429 },
  ]);

  await assert.rejects(() => client.get('product/busy', 'https://shop/de/busy'), /https:\/\/shop\/de\/busy kept failing/);
});

test('a refusal that is not about rate limits is not cached', async () => {
  const { client, cache } = await harness([{ status: 401, body: 'login' }]);

  await assert.rejects(() => client.get('product/secret', 'https://shop/de/secret'), /401/);
  assert.equal(await cache.read('product/secret'), null);
});

test('a client that does not remember missing resources treats a 404 as a miss', async () => {
  const { client, cache } = await harness([{ status: 404, body: 'not here' }], { rememberMissing: false });

  await assert.rejects(() => client.get('image/gone.jpg', 'https://cdn/gone.jpg'), /404/);
  assert.equal(await cache.read('image/gone.jpg'), null);
});
