import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

/**
 * A fixture is a page of the shop with nothing of the customer in it: no name,
 * no street, no postcode, no card.
 *
 * `scripts/trim-fixture.js` drops the sections that hold them and redacts the
 * names, but nothing in the suite would notice if it stopped working — a fixture
 * with a real delivery address in it is a leak, and it would sit in the diff
 * looking like any other HTML. So every fixture is read here and judged.
 *
 * What is looked for is the *shape* of a personal detail, never a spelling of
 * this customer's: the sections the trimmer exists to drop, a postcode in front
 * of a town, a street, an e-mail address, a card number. That is what keeps this
 * file publishable — it says the same thing in a public repository as here.
 *
 * A name on its own has no shape to recognise, so taking it out stays the job of
 * the trimmer's `--redact`; these patterns keep the rest of the address from
 * travelling with it.
 */
const PERSONAL = [
  {
    what: 'a section that holds an address or a card',
    pattern: /dispatch to|ship to|sent to|versand an|lieferadresse|rechnungsadresse|payment method|zahlungsart|bezahlmethode/i,
    sample: '<h5>Dispatch to</h5>',
  },
  {
    what: 'a postcode in front of a town',
    pattern: /\b\d{5}\s+[A-ZÄÖÜ][a-zäöüß]{2,}/,
    sample: '12345 Musterstadt',
  },
  {
    what: 'a street',
    pattern: /\b[A-ZÄÖÜ][a-zäöüß]*(straße|str\.|weg|gasse|platz|allee)\b/,
    sample: 'Musterstraße 12',
  },
  {
    what: 'an e-mail address',
    pattern: /[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
    sample: 'kunde@example.de',
  },
  {
    what: 'a card number',
    pattern: /\b\d{4}(?:[ -]?\d{4}){3}\b/,
    sample: '4111 1111 1111 1111',
  },
  {
    what: 'an opaque tracking blob that could carry an account',
    pattern: /eyJ[A-Za-z0-9%._-]{40,}/,
    sample: 'eyJjdXN0b21lcklkIjoiQTI0QUFHTzVRM0lXN1oifQ%3D%3D',
  },
];

test('the guard recognises what it looks for', () => {
  for (const { what, pattern, sample } of PERSONAL) {
    assert.match(sample, pattern, `the pattern for ${what} matches nothing at all`);
  }
});

test('no fixture carries a name, a street or a postcode', async () => {
  const names = (await fs.readdir(dir)).filter((name) => name.endsWith('.html'));
  assert.ok(names.length > 5, 'the fixtures are there to be read');

  const found = [];
  for (const name of names) {
    const html = await fs.readFile(path.join(dir, name), 'utf8');
    for (const { what, pattern } of PERSONAL) {
      const match = pattern.exec(html);
      if (match) found.push(`${name}: ${what} — ${match[0]}`);
    }
  }

  assert.deepEqual(found, [], 'a fixture may hold the shop’s markup, never the customer’s address');
});
