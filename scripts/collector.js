/* A local inbox for a capture taken in a tab you are already logged into.
 *
 *   1. npm run collect          (starts the inbox on 127.0.0.1)
 *   2. open http://127.0.0.1:8789 and copy the snippet
 *   3. paste it into the console of the amazon.de orders tab
 *
 * The snippet only hands pages over; parsing, ingesting and building all happen
 * here, so the page holds no logic of ours and nothing leaves the machine.
 *
 * The inbox also decides what to fetch next: the order lists name the orders,
 * the orders name the articles, and each page is read once as it arrives.
 */
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';

import { COLLECTOR, RAW_DIR, PDF_DIR } from '../src/config.js';
import { listFiles, readText } from '../src/fsx.js';
import { writeRaw, KINDS, eachRaw } from '../src/raw.js';
import { WorkQueue } from '../src/work.js';
import { report } from '../src/report.js';
import { looksLike } from '../src/parse/expected.js';
import { isPdf, writePdf } from '../src/pdf.js';
import { log, warn } from '../src/log.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const snippetPath = path.join(here, 'capture-in-tab.js');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function send(response, status, body, type = 'application/json; charset=utf-8') {
  response.writeHead(status, { ...CORS, 'Content-Type': type, 'Cache-Control': 'no-store' });
  response.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function counts() {
  const pairs = await Promise.all(KINDS.map(async (kind) => [
    kind,
    (await listFiles(path.join(RAW_DIR, kind), '.html')).length,
  ]));
  return Object.fromEntries(pairs);
}

/**
 * One pass over what is already stored, so a resumed run knows where it stopped.
 *
 * The order lists are read first, because they name the orders — that is enough to
 * start working. The order, invoice and article pages are read in the background:
 * they only add the articles behind the orders, and holding the inbox shut for
 * four minutes while it re-reads a thousand pages would waste the harvest.
 */
const work = new WorkQueue();

async function seed(kinds) {
  const started = Date.now();
  for (const kind of kinds) {
    for await (const page of eachRaw(RAW_DIR, kind)) work.add(kind, page.key, page.html);
  }
  const pending = work.pending();
  log(`${kinds.join('/')} read in ${Math.round((Date.now() - started) / 1000)}s · ${pending.orders} orders, ${pending.articles} articles, ${pending.entry} order pages, ${pending.product} article pages to fetch`);
}

let listsReady = false;
const seededLists = seed(['list']).then(() => { listsReady = true; });
seededLists
  .then(() => seed(['entry', 'invoice', 'popover', 'product']))
  .catch((error) => warn(`reading the stored pages — ${error.message}`));

async function ingestAndBuild() {
  const built = await report();
  return { meta: built.meta, stats: built.stats, problems: built.problems, pictures: built.pictures, invoices: built.invoices };
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${COLLECTOR.host}:${COLLECTOR.port}`);

  if (request.method === 'OPTIONS') return send(response, 204, '');

  try {
    if (request.method === 'GET' && url.pathname === '/') {
      return send(response, 200, await readText(path.join(here, 'collector.html')), 'text/html; charset=utf-8');
    }
    if (request.method === 'GET' && url.pathname === '/capture.js') {
      return send(response, 200, await readText(snippetPath), 'text/javascript; charset=utf-8');
    }
    if (request.method === 'GET' && url.pathname === '/status') {
      // Answers at once, even while the inbox is still reading the disk.
      return send(response, 200, { stored: await counts(), pending: work.pending(), seeding: !listsReady });
    }
    if (request.method === 'GET' && url.pathname === '/next') {
      // The lists are what decide what comes next; the rest can catch up later.
      await seededLists;
      const next = work.next();
      return send(response, 200, { ...next, pending: work.pending() });
    }
    if (request.method === 'POST' && url.pathname === '/release') {
      const payload = JSON.parse(await readBody(request));
      work.release(payload.kind, payload.key);
      return send(response, 200, { released: `${payload.kind}/${payload.key}` });
    }
    if (request.method === 'POST' && url.pathname === '/raw') {
      const payload = JSON.parse(await readBody(request));
      if (!KINDS.includes(payload.kind) || !payload.key || typeof payload.html !== 'string') {
        return send(response, 400, { error: 'expected {kind, key, html}' });
      }
      // A page is only stored when it is the page that was asked for: a login
      // wall or a "prove you are a person" form is not a product or an order,
      // and a record built from one would be wrong rather than missing.
      const verdict = looksLike(payload.kind, payload.html);
      if (verdict.pushback) {
        // The shop is asking us to stop. That page says nothing about what is
        // in this year, so the work stays owed and the run pauses: reading a
        // throttle page as the end of a year would cut the harvest short.
        work.release(payload.kind, payload.key);
        warn(`${payload.kind}/${payload.key}: the shop is throttling — harvest paused`);
        return send(response, 429, { pushback: true, found: verdict.found.slice(0, 140) });
      }
      if (!verdict.ok) {
        const delivered = work.refuse(payload.kind, payload.key);
        warn(`${payload.kind}/${payload.key} was not a ${payload.kind} page: ${verdict.found.slice(0, 80)}`);
        if (delivered) {
          // Past its last page the shop answers an error instead of an empty list.
          return send(response, 200, { ignored: true, reason: verdict.found.slice(0, 140) });
        }
        return send(response, 422, { error: 'unexpected page', kind: payload.kind, key: payload.key, found: verdict.found });
      }
      // The invoice address a popover names is signed and short-lived, so the
      // file travels with the page that named it — and a page whose file did not
      // come is not stored at all, or its order would look done without one.
      const invoice = payload.kind === 'popover' && payload.pdf
        ? Buffer.from(String(payload.pdf), 'base64')
        : null;
      if (invoice && !isPdf(invoice)) {
        work.release(payload.kind, payload.key);
        const said = invoice.subarray(0, 60).toString('utf8').replace(/\s+/g, ' ');
        warn(`popover/${payload.key}: the invoice document came back as "${said}" — harvest paused`);
        return send(response, 429, { pushback: true, found: said });
      }
      await writeRaw(RAW_DIR, payload.kind, payload.key, payload.html);
      work.add(payload.kind, payload.key, payload.html);
      if (invoice) await writePdf(PDF_DIR, payload.key, invoice);
      return send(response, 200, { stored: `${payload.kind}/${payload.key}`, bytes: payload.html.length });
    }
    if (request.method === 'POST' && url.pathname === '/done') {
      return send(response, 200, await ingestAndBuild());
    }
    return send(response, 404, { error: `no route ${request.method} ${url.pathname}` });
  } catch (error) {
    warn(`${request.method} ${url.pathname} — ${error.message}`);
    return send(response, 500, { error: error.message });
  }
});

server.listen(COLLECTOR.port, COLLECTOR.host, () => {
  log(`inbox listening on http://${COLLECTOR.host}:${COLLECTOR.port}`);
  log('open it for the snippet, then paste the snippet into your amazon.de orders tab');
});
