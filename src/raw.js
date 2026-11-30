import path from 'node:path';

import { ensureDir, listFiles, readText, writeText } from './fsx.js';

/** The kinds of page a harvest keeps, each in its own folder. */
export const KINDS = ['list', 'entry', 'product', 'invoice', 'popover'];

/** A page is stored under its kind and a key that is safe as a file name. */
export function rawFile(rawDir, kind, key) {
  return path.join(rawDir, kind, `${safeKey(key)}.html`);
}

export function safeKey(key) {
  return String(key).replace(/[^\w.-]+/g, '_');
}

/** Store one page. Already-present pages are not rewritten (a harvest is resumable). */
export async function writeRaw(rawDir, kind, key, html) {
  const file = rawFile(rawDir, kind, key);
  await ensureDir(path.dirname(file));
  await writeText(file, html);
  return file;
}

export async function readRaw(rawDir, kind, key) {
  return readText(rawFile(rawDir, kind, key));
}

/** Every stored page of one kind, as {key, html}, in key order. */
export async function listRaw(rawDir, kind) {
  const pages = [];
  for await (const page of eachRaw(rawDir, kind)) pages.push(page);
  return pages;
}

/**
 * One page at a time. A harvest of a thousand pages is a gigabyte of HTML, so
 * nothing here may collect them: read a page, parse it, let it go.
 */
export async function* eachRaw(rawDir, kind) {
  const dir = path.join(rawDir, kind);
  for (const name of await listFiles(dir, '.html')) {
    const html = await readText(path.join(dir, name));
    if (html !== null) yield { key: name.slice(0, -'.html'.length), html };
  }
}

/** The keys of stored pages, without reading them. */
export async function rawKeys(rawDir, kind) {
  const names = await listFiles(path.join(rawDir, kind), '.html');
  return names.map((name) => name.slice(0, -'.html'.length));
}
