import { parseDocument, text, attr } from './dom.js';
import { parseEuro, parseDate, parseMoney } from './amounts.js';

/**
 * Read one page of "Your Orders".
 *
 * A card shows the order's number, date, total, delivery status, its invoice
 * link and the first few articles with their pictures — but no per-article
 * price. The detail page carries those; this parse exists so a partially
 * harvested order already shows up, searchable and countable, with its amounts
 * marked as unknown.
 *
 * @returns {{orders: Array<{
 *   id: string, number: string, date: string|null, total: number|null,
 *   status: string, invoicePopover: string|null, items: Array<object>,
 *   itemNames: string[]
 * }>}}
 */
export function parseOrderList(html) {
  const doc = parseDocument(html);
  const orders = [...doc.querySelectorAll('.js-order-card')].map(parseCard).filter(Boolean);
  return { orders };
}

function parseCard(card) {
  const header = [...card.querySelectorAll('.order-header__header-list-item')].map((item) => text(item));
  const id = orderId(card, header);
  if (!id) return null;

  const date = header.map(parseDate).find(Boolean) || null;
  const money = header.map((line) => (hasAmount(line) ? parseMoney(line) : null)).find((value) => value !== null && value.value !== null);
  const items = itemsOf(card);

  return {
    id,
    number: id,
    date,
    // The first years of the shop were paid in marks; the header says which.
    currency: money ? money.currency : 'EUR',
    total: money ? money.value : null,
    status: statusOf(card),
    invoicePopover: attr(card.querySelector('a[href*="invoice/popover"]'), 'href'),
    items,
    itemNames: items.map((item) => item.name),
  };
}

/** "ORDER # 028-1000000-0000005", or the same number inside the details link. */
function orderId(card, header) {
  const stamped = /ORDER\s*#\s*([\d-]{8,})/i.exec(card.innerText || '')
    || /Bestellnummer[:\s]*([\d-]{8,})/i.exec(card.innerText || '');
  if (stamped) return stamped[1];
  const inHeader = header.map((line) => /([\d]{3}-[\d]{7}-[\d]{7})/.exec(line)).find(Boolean);
  if (inHeader) return inHeader[1];
  const link = [...card.querySelectorAll('a[href*="orderID="]')]
    .map((anchor) => /orderID=([\d-]{8,})/.exec(attr(anchor, 'href') || ''))
    .find(Boolean);
  return link ? link[1] : null;
}

function hasAmount(line) {
  return /[€$£]|\bEUR\b|\bTOTAL\b|\bSumme\b/i.test(line) && /\d/.test(line);
}

function statusOf(card) {
  const status = card.querySelector('.yohtmlc-shipment-status-primaryText, .yohtmlc-shipment-status');
  return text(status) || '';
}

/**
 * The card lists its articles in order: one title, one picture and one product
 * link each. They are paired by that order rather than by a wrapper class,
 * because the wrapper changes with the item's box type.
 */
function itemsOf(card) {
  const titles = [...card.querySelectorAll('.yohtmlc-product-title')].map((node) => text(node));
  const pictures = [...card.querySelectorAll('.product-image img')].map((node) => attr(node, 'src')).map(pictureOf);
  const asins = uniqueOf([...card.querySelectorAll('a[href*="/dp/"]')]
    .map((anchor) => /\/dp\/([A-Z0-9]{10})/.exec(attr(anchor, 'href') || '')?.[1]));

  return titles.map((name, index) => ({
    name,
    articleNo: asins[index] || '',
    slug: asins[index] || null,
    qty: 1,
    unitPrice: null,
    lineTotal: null,
    image: pictures[index] || pictures[0] || null,
    description: '',
    availability: '',
  }));
}

function uniqueOf(values) {
  return [...new Set(values.filter(Boolean))];
}

/**
 * The card of an order whose article has no picture still carries an <img>: the
 * shop's own blank spacer (a few hundred bytes of transparent GIF). That is not
 * a picture of anything, and keeping it would put a blank square in the report
 * and a permanent "1 picture not harvested" against an article that never had
 * one.
 */
const BLANK_PICTURE = /\/images\/I\/01QFb8SNuTL[.\w]*\.gif$/i;

function pictureOf(url) {
  return url && BLANK_PICTURE.test(url) ? null : url;
}
