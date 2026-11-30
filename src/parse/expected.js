import { parseDocument, text, visibleText } from './dom.js';

/**
 * Did the page that arrived turn out to be the page that was asked for?
 *
 * The shop does not always answer with what its URL says: a page can be a
 * login wall, a "something went wrong" shell, or a form asking you to prove
 * you are a person. None of those is a product, an order or an invoice, and
 * storing one would quietly turn into a wrong record — an article with no
 * price, an order with no lines.
 *
 * So each kind says what its own page must contain to be believed. That is the
 * whole rule: no list of block-page greetings, only "does it look like the
 * thing I asked for". When it does not, the caller keeps the page out of the
 * harvest and shows a human the first lines of what arrived.
 */
const EVIDENCE = {
  // A year with nothing bought is a list page too; it just has no cards.
  list: (doc) => doc.querySelector('.js-order-card') || NO_ORDERS.test(text(doc.body)),
  // An order page the shop could not load is a page with an error banner, and
  // its empty shell would otherwise look like an order with nothing in it.
  entry: (doc) => !doc.querySelector('[data-component="errorbanner"], [data-component="errorBanner"]')
    && (doc.querySelector('#orderDetails') || doc.querySelector('.od-line-item-row')),
  // The title is the one thing every product page has and no other page has.
  product: (doc) => doc.querySelector('#productTitle'),
  invoice: (doc) => doc.querySelector('#od-subtotals') || /order summary|bestellübersicht/i.test(text(doc.body)),
  // The little page behind "Rechnung": the shop's own list of its documents.
  popover: (doc) => doc.querySelector('.invoice-list')
    || doc.querySelector('a[href*="/documents/download/"]')
    || doc.querySelector('a[href*="summary/print.html"]'),
};

/**
 * How the shop says "nothing was bought in this period": "Looks like you didn't
 * place an order in 1998" and its German twin. The wording is the whole point
 * of a year's last page, so it is matched as the sentence it is.
 */
const NO_ORDERS = /no orders|keine bestellungen|didn't place an order|did not place an order|keine bestellung aufgegeben|keine bestellungen aufgegeben/i;

/**
 * The shop telling us to stop: it answered with its throttling, its "prove you
 * are a person" page, or its "click to continue shopping" gate instead of the
 * page that was asked for.
 *
 * That is not the end of a year and not a page that lost its content — nothing
 * can be read from it at all — so it is kept apart from a page that merely
 * turned out to be something else, and the harvest pauses instead of storing
 * an error as if it were an empty list.
 */
const PUSHBACK = /Tut uns Leid|technischer Fehler|Something went wrong|Enter the characters|Geben Sie die Zeichen|Klicke auf die Schaltfl\u00e4che unten|click the button below to continue shopping/i;

/**
 * @returns {{ok: boolean, found: string, pushback: boolean}} `found` is what the
 *   page said instead, for a human to read — not for matching on.
 */
export function looksLike(kind, html) {
  const evidence = EVIDENCE[kind];
  if (!evidence) throw new Error(`unknown page kind: ${kind}`);

  const doc = parseDocument(html);
  const ok = Boolean(evidence(doc));
  const pushback = !ok && PUSHBACK.test(text(doc.body));
  return { ok, found: firstLines(doc), pushback };
}

/**
 * The first few lines of the page, so a refusal says something useful — the
 * page's own heading when it has one, because the navigation comes first and
 * says nothing about why the page is not the one that was asked for.
 */
function firstLines(doc) {
  const heading = doc.querySelector('[data-component="errorbanner"] h4, .a-alert-heading, h1');
  const said = heading ? text(heading) : '';
  return (said || visibleText(doc.body)).slice(0, 200) || text(doc.querySelector('title')) || '(empty page)';
}
