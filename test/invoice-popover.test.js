import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseInvoicePopover } from '../src/parse/invoice-popover.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name) => fs.readFile(path.join(fixtures, name), 'utf8');

test('an order\'s invoice page names the printable summary and the invoice PDF', async () => {
  const documents = parseInvoicePopover(await fixture('popover-028-1000000-0000001.html'));

  assert.equal(documents.pdf, '/-/en/documents/download/d4fdd66e-710a-4ce4-8b3a-61398d2bb977/invoice.pdf');
  assert.match(documents.summary, /^\/-\/en\/gp\/css\/summary\/print\.html\?orderID=028-1000000-0000001/);
});

test('an order the shop has no documents for names nothing', () => {
  const documents = parseInvoicePopover('<html><body><ul class="invoice-list"></ul></body></html>');

  assert.deepEqual(documents, { summary: null, pdf: null });
});
