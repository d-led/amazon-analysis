import { parseDocument, text, attr } from './dom.js';
import { parseEuro, parseDate, parseMoney, parseQuantity, roundCents } from './amounts.js';

/**
 * Read one "Order details" page into an order with its articles.
 *
 * Only shopping facts are read. The page also shows the customer's name, the
 * delivery address and the payment card; those are deliberately left out of the
 * record, and a test asserts that a page full of them leaves none of it behind.
 *
 * @returns {{
 *   id: string, kind: 'order'|'credit', currency: 'EUR', number: string,
 *   date: string|null, status: string, statusDetail: string|null,
 *   invoicePopover: string|null, paymentMethod: string|null,
 *   total: number|null, orderTotal: number|null, discount: number,
 *   netTotal: number|null, itemsTotal: number|null, shipping: number|null,
 *   vat: number|null, complete: boolean,
 *   items: Array<{
 *     articleNo: string, name: string, qty: number, unitPrice: number|null,
 *     free: boolean, lineTotal: number|null, slug: string|null,
 *     image: string|null, description: string, availability: string
 *   }>
 * }}
 */
export function parseOrderEntry(html, { id }) {
  const doc = parseDocument(html);
  const items = itemBlocks(doc).map(parseItem).filter(Boolean);
  const rows = summaryRows(doc);
  const itemSubtotal = amount(rows.get('itemSubtotal'));

  const shippingRow = amount(rows.get('shipping'));
  const netTotal = amount(rows.get('netTotal'));
  const orderTotal = amount(rows.get('orderTotal'));
  const paid = amount(rows.get('paid'));
  const total = paid ?? orderTotal ?? null;
  const namedVat = amount(rows.get('vat'));
  const vat = namedVat ?? (orderTotal !== null && netTotal !== null ? roundCents(orderTotal - netTotal) : null);

  // Old pages write their summary net of VAT — "Total Before VAT" is the net
  // total, and the line prices are the only gross figures on them.
  const summaryIsNet = netTotal !== null;

  // A quantity is printed in front of the title, and the price beside the article
  // is sometimes the price of one piece. When an order has a single article and
  // that price times the pieces makes the gross figure the page shows — its own
  // subtotal on a gross page, its total on a page written net — it is a unit
  // price, and the line is the product of the two.
  if (items.length === 1) {
    const [only] = items;
    const grossArticles = summaryIsNet ? orderTotal : itemSubtotal;
    if (only.lineTotal !== null && only.qty > 1 && grossArticles !== null
      && Math.abs(roundCents(only.lineTotal * only.qty) - grossArticles) < 0.02) {
      only.lineTotal = roundCents(only.lineTotal * only.qty);
      only.unitPrice = roundCents(only.lineTotal / only.qty);
    }
  }

  // What the articles cost is the shop's own subtotal when that subtotal is a
  // gross figure: it is what was charged, and the page sometimes lists an article
  // without charging for it. Where the summary is written net, the gross articles
  // are the lines (each of them is gross) — and when the page prices no lines at
  // all, the order total less postage is the gross figure for the articles.
  const allPriced = items.length > 0 && items.every((item) => item.lineTotal !== null);
  const linesTotal = roundCents(sum(items));
  const itemsTotal = items.length === 0 && itemSubtotal === null
    ? null
    : (itemSubtotal !== null && !summaryIsNet
      ? itemSubtotal
      : (allPriced
        ? linesTotal
        : (orderTotal !== null ? roundCents(orderTotal - (shippingRow ?? 0)) : linesTotal)));
  const shipping = summaryIsNet && shippingRow !== null && shippingRow > 0
    && orderTotal !== null && itemsTotal !== null
    ? roundCents(orderTotal - itemsTotal)
    : shippingRow;
  const discount = orderTotal !== null && total !== null && orderTotal > total
    ? roundCents(orderTotal - total)
    : 0;

  return {
    id,
    kind: kindOf(doc),
    currency: moneyOf(rows),
    number: id,
    date: dateOf(doc),
    status: statusOf(doc),
    statusDetail: null,
    invoicePopover: attr(doc.querySelector('a[href*="invoice/popover"]'), 'href'),
    paymentMethod: paymentMethod(doc),
    // `total` is what was paid, `orderTotal` what the order was placed for, and
    // the difference is a reduction — three facts, three figures.
    total: total ?? itemsTotal,
    orderTotal: orderTotal ?? total ?? itemsTotal,
    discount,
    netTotal,
    itemsTotal,
    shipping,
    vat,
    complete: true,
    items,
  };
}

/**
 * A refund is not an order: its page says "Refund" or "Erstattung" where an
 * order says "Order details", and its amounts are money coming back.
 */
function kindOf(doc) {
  const heading = `${headerText(doc)} ${title(doc)}`;
  return /refund|erstattung|rückerstattung|gutschrift/i.test(heading) ? 'credit' : 'order';
}

function title(doc) {
  return text(doc.querySelector('h1'));
}

/** "Order placed 29 November 2026 Order No. 028-… Invoice" */
function headerText(doc) {
  const header = doc.querySelector('#orderDetails header, .order-header, h1');
  return text(header && header.parentElement ? header.parentElement : header);
}

/** The page names the date's own element; the header text is the fallback. */
function dateOf(doc) {
  const stamped = doc.querySelector('[data-component="orderDate"]');
  return parseDate(text(stamped)) ?? parseDate(headerText(doc));
}

function statusOf(doc) {
  const messages = [...doc.querySelectorAll('.od-status-message')]
    .map((node) => text(node))
    .filter(Boolean);
  return messages.join(' · ');
}

function paymentMethod(doc) {
  const instrument = doc.querySelector('.payment-instrument-name, .payment-instrument-art');
  return instrument ? text(instrument) : null;
}

/**
 * The order summary is a table of label/value rows. Its labels are translated,
 * so they are matched by meaning in both languages the shop writes them in —
 * and matched on the whole label, because "Total" and "Total Before VAT" are
 * two different figures on the same page.
 */
const ROW_LABELS = [
  ['itemSubtotal', /^item\(s\) subtotal$|^zwischensumme$/i],
  ['shipping', /^(postage (&|and) packing|versand(kosten)?|shipping)$/i],
  ['netTotal', /^(total before vat|summe vor mwst|nettobetrag)$/i],
  ['orderTotal', /^(total|gesamt)$/i],
  ['paid', /^(grand total|endbetrag|zu zahlender betrag)$/i],
  ['vat', /^(vat|estimated vat|mwst|umsatzsteuer)$/i],
];

function summaryRows(doc) {
  const rows = new Map();
  for (const row of doc.querySelectorAll('.od-line-item-row')) {
    const label = normalise(text(row.querySelector('.od-line-item-row-label')));
    const value = text(row.querySelector('.od-line-item-row-content'));
    const known = ROW_LABELS.find(([, pattern]) => pattern.test(label));
    if (known && !rows.has(known[0])) rows.set(known[0], value);
  }
  return rows;
}

/** "Total Before VAT:" and "Total Before VAT" are one label. */
function normalise(label) {
  return label.toLowerCase().replace(/[\s:]+$/, '').trim();
}

function amount(value) {
  return value === undefined ? null : parseEuro(value);
}

/** The summary says the money once; a mark-era order says "DM". */
function moneyOf(rows) {
  const said = [...rows.values()].map(parseMoney).find((money) => money.value !== null);
  return said ? said.currency : 'EUR';
}

/**
 * Each article of the order is one fixed-left grid: picture on the left, title,
 * seller and line price on the right. The title link is the anchor that names
 * the product (`/dp/<ASIN>`), so it is what anchors the block.
 */
function itemBlocks(doc) {
  const blocks = [];
  for (const link of doc.querySelectorAll('a[href*="/dp/"]')) {
    const href = attr(link, 'href') || '';
    if (!/ref_=[^"']*title|asin_title/i.test(href)) continue;
    const block = link.closest('.a-fixed-left-grid-inner') || link.closest('.a-fixed-left-grid');
    if (block && !blocks.includes(block)) blocks.push(block);
  }
  return blocks;
}

function parseItem(block) {
  // The block holds two links to the same article: the picture (no text) and the
  // title. The title is the one that names it.
  const titled = [...block.querySelectorAll('a[href*="/dp/"]')].filter((link) => text(link));
  const link = titled[0];
  const name = link ? text(link) : '';
  if (!name) return null;

  const asin = /\/dp\/([A-Z0-9]{10})/.exec(attr(link, 'href') || '')?.[1] || null;
  // Amazon prints the price of the whole line next to the article; a quantity
  // larger than one is spread back over the pieces so the unit price means it.
  const lineTotal = priceOf(block);
  const qty = parseQuantity(quantityText(block));
  return {
    articleNo: asin || '',
    name,
    qty,
    unitPrice: lineTotal === null ? null : roundCents(lineTotal / qty),
    free: lineTotal === 0,
    lineTotal,
    slug: asin,
    image: attr(block.querySelector('img'), 'src'),
    description: '',
    availability: '',
  };
}

/** The price of the line is the one amount the block shows, seller excluded. */
function priceOf(block) {
  const candidates = [...block.querySelectorAll('.a-color-price, .a-price .a-offscreen, span')]
    .map((node) => text(node))
    .filter((line) => /[€$£]|\bEUR\b/.test(line) && /\d/.test(line));
  return candidates.length ? parseEuro(candidates[0]) : null;
}

function quantityText(block) {
  // The page puts the number of pieces in an element of its own, in front of the
  // title: "2 Example Travel Guide for Germany".
  const marked = text(block.querySelector('.od-item-view-qty'));
  if (marked) return marked;

  const labelled = [...block.querySelectorAll('*')]
    .map((node) => (node.children.length ? '' : text(node)))
    .find((line) => /qty|menge|anzahl/i.test(line));
  return labelled || '';
}

function sum(items) {
  return items.reduce((total, item) => total + (item.lineTotal || 0), 0);
}
