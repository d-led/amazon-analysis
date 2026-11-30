import fs from 'node:fs/promises';
import path from 'node:path';

import { SNAPSHOTS_DIR } from './config.js';
import { ensureDir } from './fsx.js';
import { count, money } from './html.js';
import { zipBytes } from './zip.js';

/**
 * The report as one archive a reader can open from disk: the site at the root
 * of the zip, so unzipping it and opening `index.html` is the whole of it, and
 * a note on top that says what the archive holds.
 *
 * The note is where the privacy lives: an invoice PDF carries a name and an
 * address, so the archive says out loud that it is not for publishing.
 */

const NOTES = 'README.txt';
/** Without these two there is no report to package, only a folder. */
const REQUIRED = ('index.html data.js').split(' ');

export function snapshotName(date = new Date()) {
  return `amazon-report-${localDate(date)}.zip`;
}

/** YYYY-MM-DD as the person's own calendar reads it, not as UTC would. */
function localDate(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function defaultDestination(date = new Date()) {
  return path.join(SNAPSHOTS_DIR, snapshotName(date));
}

/** Bytes as a person would say them: whole bytes, a decimal above. */
export function humanSize(size) {
  if (size < 1000) return `${Math.round(size)} B`;
  let left = size;
  for (const unit of ['kB', 'MB', 'GB']) {
    left /= 1000;
    if (left < 1000) return `${left.toFixed(1)} ${unit}`;
  }
  return `${left.toFixed(1)} TB`;
}

/** @returns {{destination: string, files: number, bytes: number}} */
export async function snapshot({ reportDir, destination = defaultDestination(), date = new Date() }) {
  const files = await contents(reportDir, date);
  await ensureDir(path.dirname(destination));
  await fs.writeFile(destination, zipBytes(files, { date }));
  const { size } = await fs.stat(destination);
  return { destination, files: files.length, bytes: size };
}

/** The same contents unpacked, for a shell that would rather read a folder. */
export async function unpack({ reportDir, destination, date = new Date() }) {
  const files = await contents(reportDir, date);
  for (const file of files) {
    const target = path.join(destination, ...file.name.split('/'));
    await ensureDir(path.dirname(target));
    await fs.writeFile(target, file.data);
  }
  const bytes = files.reduce((total, file) => total + file.data.length, 0);
  return { destination, files: files.length, bytes };
}

async function contents(reportDir, date) {
  const names = await reportFiles(reportDir);
  const missing = REQUIRED.find((name) => !names.includes(name));
  if (missing) {
    throw new Error(
      `no report to package in ${reportDir}: ${missing} is missing. Build it first:  npm run report`,
    );
  }
  const meta = await metaOf(path.join(reportDir, 'data.js'));
  const files = await Promise.all(names.map(async (name) => ({
    name,
    data: await fs.readFile(path.join(reportDir, ...name.split('/'))),
  })));
  return [{ name: NOTES, data: notes({ names, meta, date }) }, ...files];
}

/** Every file of the report as a slash-separated name, in a stable order. */
async function reportFiles(dir, prefix = '') {
  const found = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((left, right) => (left.name < right.name ? -1 : 1))) {
    if (entry.name === '.DS_Store') continue;
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...await reportFiles(path.join(dir, entry.name), name));
    else if (entry.isFile()) found.push(name);
  }
  return found;
}

/** The numbers the report itself carries, so the note cannot disagree. */
async function metaOf(dataFile) {
  const text = (await fs.readFile(dataFile, 'utf8')).trim();
  const assigned = /^window\.AMAZON_DB = (.*);$/s.exec(text);
  if (!assigned) {
    throw new Error(`${dataFile} holds no dataset; rebuild the report:  npm run report`);
  }
  return JSON.parse(assigned[1]).meta;
}

const plural = (value, one, many) => `${count(value)} ${value === 1 ? one : many}`;

function notes({ names, meta, date }) {
  const documents = (pattern) => names.filter((name) => pattern.test(name)).length;
  const orders = documents(/^pages\/order-.*\.html$/);
  const articles = documents(/^pages\/article-.*\.html$/);
  const pictures = documents(/^images\/[^/]+$/);
  const invoices = documents(/^invoices\/.*\.(pdf|html)$/);

  const creditNotes = meta.creditNotes
    ? `  ${plural(meta.creditNotes, 'credit note', 'credit notes')} beside them: money that came\n  back, not purchases.\n`
    : '';
  const cameBack = meta.returned
    ? `\n  ${money(meta.returned)} came back as credit notes.`
    : '';

  return `The Amazon purchasing report

Packaged ${localDate(date)}. Open index.html: every link inside
is relative, so the folder can be unpacked anywhere and read with no server and
no network.

What it covers
  ${plural(meta.orders, 'order', 'orders')} from ${meta.firstDate} to ${meta.lastDate}.
${creditNotes}  ${money(meta.spend)} spent on articles.${cameBack}
  ${plural(meta.purchases, 'article line', 'article lines')}, ${plural(meta.items, 'piece', 'pieces')},
  ${plural(meta.products, 'different article', 'different articles')}.

Inside
  pages/     ${plural(orders, 'order document', 'order documents')} and ${plural(articles, 'article document', 'article documents')}
  images/    ${plural(pictures, 'article picture', 'article pictures')}, cached when harvested
  invoices/  ${plural(invoices, 'invoice document', 'invoice documents')}

This is your own purchase history. The invoices carry your name and your
address, so keep the archive; it is not a thing to publish.
`;
}
