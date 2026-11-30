import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const fixtures = path.join(root, 'test', 'fixtures');

/** A port nobody else is on, so two runs of the suite cannot collide. */
async function freePort() {
  const server = net.createServer().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * One request, one connection, closed afterwards: a test process that keeps a
 * socket open never finishes.
 */
function ask(port, method, pathname, body = null) {
  return new Promise((resolve, reject) => {
    const request = http.request({
      host: '127.0.0.1',
      port,
      method,
      path: pathname,
      agent: false,
      headers: { 'Content-Type': 'text/plain', Connection: 'close' },
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { json = null; }
        resolve({ status: response.statusCode, text, json });
      });
    });
    request.on('error', reject);
    request.end(body === null ? undefined : JSON.stringify(body));
  });
}

/** The inbox as it runs for a person: its own process, its own output tree. */
async function inbox() {
  const output = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-inbox-'));
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(root, 'scripts', 'collector.js')], {
    env: { ...process.env, AMAZON_OUTPUT: output, AMAZON_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the inbox never started')), 30_000);
    const watch = (stream) => stream.on('data', (chunk) => {
      if (/inbox listening/.test(String(chunk))) {
        clearTimeout(timer);
        resolve();
      }
    });
    // The inbox reports on stderr, like every other command here.
    watch(child.stdout);
    watch(child.stderr);
    child.on('exit', (code) => reject(new Error(`the inbox exited (${code})`)));
  });

  return {
    output,
    post: (body) => ask(port, 'POST', '/raw', body),
    get: async (pathname) => (await ask(port, 'GET', pathname)).json,
    stop: () => child.kill(),
  };
}

test('a page that is what was asked for goes into the harvest', async () => {
  const server = await inbox();
  try {
    const html = await fs.readFile(path.join(fixtures, 'product-B09BZF7DPH.html'), 'utf8');
    const response = await server.post({ kind: 'product', key: 'B09BZF7DPH', html });

    assert.equal(response.status, 200);
    const stored = await fs.readFile(path.join(server.output, 'raw', 'product', 'B09BZF7DPH.html'), 'utf8');
    assert.equal(stored, html);
  } finally {
    server.stop();
  }
});

test('a page that is not what was asked for is refused, and the inbox says what arrived', async () => {
  const server = await inbox();
  try {
    const loginWall = '<html><body><form action="/ap/signin"><h1>Sign in</h1><input name="email"></form></body></html>';
    const response = await server.post({ kind: 'product', key: 'B0BLOCKED', html: loginWall });

    assert.equal(response.status, 422);
    assert.match(response.json.found, /Sign in/);
    await assert.rejects(
      fs.access(path.join(server.output, 'raw', 'product', 'B0BLOCKED.html')),
      'nothing is stored under a name it does not deserve',
    );
  } finally {
    server.stop();
  }
});

test('the refused page stays owed, so the harvest asks for it again', async () => {
  const server = await inbox();
  try {
    const list = await fs.readFile(path.join(fixtures, 'list-year-2005-page0.html'), 'utf8');
    await server.post({ kind: 'list', key: 'year-2005-page0', html: list });
    await server.post({ kind: 'product', key: 'B0BLOCKED', html: '<html><body>nope</body></html>' });

    const pending = await server.get('/status');

    assert.equal(pending.pending.orders, 2, 'the list page was believed');
    assert.equal(pending.pending.product, 1, 'the refused article is still missing');
  } finally {
    server.stop();
  }
});

test('the shop throttling is not the end of a year, and not a page to store', async () => {
  const server = await inbox();
  try {
    const list = await fs.readFile(path.join(fixtures, 'list-year-2005-page0.html'), 'utf8');
    await server.post({ kind: 'list', key: 'year-2005-page0', html: list });
    const before = await server.get('/status');

    const throttled = await fs.readFile(path.join(fixtures, 'shop-throttling.html'), 'utf8');
    const response = await server.post({ kind: 'list', key: 'year-2005-page1', html: throttled });

    assert.equal(response.status, 429);
    assert.equal(response.json.pushback, true);
    const after = await server.get('/status');
    assert.equal(after.pending.list, before.pending.list, 'the year still has pages to come');
    assert.equal(after.stored.list, before.stored.list, 'an error page is never stored');
  } finally {
    server.stop();
  }
});

test('a year the shop says has no orders is finished with, not asked for again', async () => {
  const server = await inbox();
  try {
    const before = await server.get('/status');
    const empty = await fs.readFile(path.join(fixtures, 'list-year-1998-page0.html'), 'utf8');

    const response = await server.post({ kind: 'list', key: 'year-1998-page0', html: empty });

    assert.equal(response.status, 200);
    const after = await server.get('/status');
    assert.equal(after.pending.list, before.pending.list - 1, '1998 is answered: nothing was bought');
  } finally {
    server.stop();
  }
});

test('the invoice PDF is kept beside the page that named it', async () => {
  const server = await inbox();
  try {
    const html = await fs.readFile(path.join(fixtures, 'popover-028-1000000-0000001.html'), 'utf8');
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('a tiny invoice')]);

    const response = await server.post({ kind: 'popover', key: '028-1000000-0000001', html, pdf: pdf.toString('base64') });

    assert.equal(response.status, 200);
    const stored = await fs.readFile(path.join(server.output, 'pdf', '028-1000000-0000001.pdf'));
    assert.equal(stored.toString('latin1'), pdf.toString('latin1'));
  } finally {
    server.stop();
  }
});

test('a document that is not a PDF leaves its order owed, and nothing is stored', async () => {
  const server = await inbox();
  try {
    const html = await fs.readFile(path.join(fixtures, 'popover-028-1000000-0000001.html'), 'utf8');
    const notAPdf = Buffer.from('<html><body>Tut uns Leid!</body></html>');
    const before = await server.get('/status');

    const response = await server.post({ kind: 'popover', key: '028-1000000-0000001', html, pdf: notAPdf.toString('base64') });

    assert.equal(response.status, 429);
    const after = await server.get('/status');
    assert.equal(after.pending.popover, before.pending.popover, 'the order is asked for again later');
    await assert.rejects(fs.access(path.join(server.output, 'raw', 'popover', '028-1000000-0000001.html')));
    await assert.rejects(fs.access(path.join(server.output, 'pdf', '028-1000000-0000001.pdf')));
  } finally {
    server.stop();
  }
});
