import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { writeRaw } from '../src/raw.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const fixtures = path.join(root, 'test', 'fixtures');

/** `npm run status` as a person runs it: its own process, its own output tree. */
async function statusOf(output) {
  const child = spawn(process.execPath, [path.join(root, 'src', 'cli.js'), 'status'], {
    env: { ...process.env, AMAZON_OUTPUT: output },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const chunks = [];
  child.stdout.on('data', (chunk) => chunks.push(String(chunk)));
  child.stderr.on('data', (chunk) => chunks.push(String(chunk)));
  const code = await new Promise((resolve) => child.on('exit', resolve));
  assert.equal(code, 0, Buffer.concat(chunks.map(Buffer.from)).toString());
  return chunks.join('');
}

test('status says what is owed and what to run next', async () => {
  const output = await fs.mkdtemp(path.join(os.tmpdir(), 'amazon-status-'));
  await writeRaw(output + '/raw', 'list', 'year-2005-page0',
    await fs.readFile(path.join(fixtures, 'list-year-2005-page0.html'), 'utf8'));

  const printed = await statusOf(output);

  assert.match(printed, /2 orders · 1 article known/);
  assert.match(printed, /still owed: 32 year pages/, 'every year nobody has asked for yet');
  assert.match(printed, /2 order pages/);
  assert.match(printed, /1 article page\b/);
  assert.match(printed, /next: npm run collect/);
});
