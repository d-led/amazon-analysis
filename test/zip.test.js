import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { zipBytes } from '../src/zip.js';

const unzip = (args, options = {}) => execFileSync('unzip', args, options);

/** The archive on disk, so the real `unzip` is the judge, not our own reader. */
async function written(entries, options) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'thomann-zip-'));
  const file = path.join(dir, 'bundle.zip');
  await fs.writeFile(file, zipBytes(entries, options));
  return file;
}

test('an archive checks out and gives every file back byte for byte', async () => {
  const picture = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0xfe, 0x01]);
  const file = await written([
    { name: 'index.html', data: '<h1>hello</h1>' },
    { name: 'images/one.png', data: picture },
  ]);

  assert.match(unzip(['-t', file], { encoding: 'utf8' }), /No errors detected/);
  assert.equal(unzip(['-p', file, 'index.html'], { encoding: 'utf8' }), '<h1>hello</h1>');
  assert.deepEqual(unzip(['-p', file, 'images/one.png'], { encoding: 'buffer' }), picture);
});

test('a file that compresses is stored smaller, one that does not is stored whole', async () => {
  const words = Buffer.from('order '.repeat(500));
  const noise = crypto.randomBytes(512);
  const small = zipBytes([{ name: 'words.txt', data: words }]);
  const stored = zipBytes([{ name: 'noise.bin', data: noise }]);

  assert.ok(small.length < words.length, 'repetitive text shrinks');
  assert.ok(stored.length > noise.length, 'incompressible bytes are stored, not grown twice');
  assert.ok(stored.length < noise.length + 120, 'and only by the header it needs');
});

test('the archive holds the names it was given, and nothing else', async () => {
  const file = await written([
    { name: 'index.html', data: 'one' },
    { name: 'pages/order-1.html', data: 'two' },
  ]);

  const listing = unzip(['-Z1', file], { encoding: 'utf8' }).trim().split('\n');

  assert.deepEqual(listing, ['index.html', 'pages/order-1.html']);
});
