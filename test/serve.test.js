import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { createReportServer } from '../scripts/serve.js';

/* The preview server is not part of the report, but it is how the page is looked
 * at while it is edited — so it must never serve a build that is no longer there. */

async function serve(t, files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'report-serve-'));
  for (const [name, body] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), body);
  }
  const server = createReportServer(dir);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    dir,
    get: (route) => fetch(`${origin}${route}`),
    // A browser normalises `..` away before asking; a hand-written request does not.
    raw: (route) => new Promise((resolve, reject) => {
      http.get(`${origin}${route}`, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => { body += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, body }));
      }).on('error', reject);
    }),
  };
}

test('the preview never lets a browser keep a file, so a rebuild is seen at once', async (t) => {
  const site = await serve(t, { 'index.html': '<p>today</p>' });

  const response = await site.get('/index.html');

  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(await response.text(), '<p>today</p>', 'and it serves the file that is there now');
});

test('a rebuild is served, not the copy from before it', async (t) => {
  const site = await serve(t, { 'data.js': 'window.AMAZON_DB = { orders: [] };' });
  await fs.writeFile(path.join(site.dir, 'data.js'), 'window.AMAZON_DB = { orders: [1] };');

  assert.match(await (await site.get('/data.js')).text(), /orders: \[1\]/);
});

test('the root of the address is the report itself', async (t) => {
  const site = await serve(t, { 'index.html': '<p>root</p>' });
  assert.equal(await (await site.get('/')).text(), '<p>root</p>');
});

test('nothing outside the report is reachable', async (t) => {
  const site = await serve(t, { 'index.html': '<p>root</p>' });

  const response = await site.raw('/..%2Fpackage.json');

  assert.equal(response.status, 403);
  assert.equal(response.body, 'outside the report');
});
