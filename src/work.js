import { listFilterPath, orderEntryPath, productPath, invoiceDocumentPath, invoicePopoverPath, yearFilters } from './config.js';
import { parseOrderList } from './parse/order-list.js';
import { parseOrderEntry } from './parse/order-entry.js';

/**
 * What the harvest still needs, kept up to date as pages arrive.
 *
 * Scanning every stored page for every question would cost a jsdom parse per
 * page per question; a harvest of a thousand pages would spend all its time
 * re-reading itself. So each page is read once, when it is stored, and what it
 * names is remembered: the years and pages of the order list, the orders, the
 * invoices, the articles.
 *
 * A year's last page is not what the shop's pager says it is — the pager shows a
 * window around the current page, so its highest number keeps growing as you
 * walk. A year ends when one of its pages comes back with no orders, which costs
 * exactly one extra request per year and cannot loop.
 *
 * Work is reserved as it is handed out, so several workers can fetch at the same
 * time without asking for the same page twice.
 */
export class WorkQueue {
  constructor({ years = yearFilters(), reservationMs = 180_000 } = {}) {
    this.years = years;
    this.reservationMs = reservationMs;
    /** year -> { fetched: Set<number>, empty: boolean } */
    this.lists = new Map();
    this.entryKeys = new Set();
    this.invoiceKeys = new Set();
    this.popoverKeys = new Set();
    this.productKeys = new Set();
    this.orderIds = new Set();
    /** The orders the shop itself offered an invoice for — no others are asked. */
    this.invoiceIds = new Set();
    this.asins = new Set();
    /** order id -> the date its card shows, so the newest order is read first */
    this.dates = new Map();
    /** "kind/key" -> when it was handed out */
    this.reserved = new Map();
  }

  /** Read every page already on disk once, so a resumed run picks up where it stopped. */
  seed(pages) {
    for (const page of pages) this.add(page.kind, page.key, page.html);
  }

  add(kind, key, html) {
    this.reserved.delete(`${kind}/${key}`);
    if (kind === 'list') this.addList(key, html);
    else if (kind === 'entry') this.addEntry(key, html);
    else if (kind === 'product') this.productKeys.add(key);
    else if (kind === 'invoice') this.invoiceKeys.add(key);
    else if (kind === 'popover') this.popoverKeys.add(key);
  }

  /** A page that could not be fetched is handed out again. */
  release(kind, key) {
    this.reserved.delete(`${kind}/${key}`);
  }

  /**
   * The shop answered, but not with the page that was asked for.
   *
   * For an order list that is the end of the year: past its last page the shop
   * answers an error page instead of an empty list, so asking again would never
   * stop. The year is closed only when some of its pages are already stored, so
   * a transient error on the first page is not mistaken for the end of a year.
   * Every other kind stays owed, because its page may well come good.
   *
   * @returns {boolean} true when the refusal was taken as the end of the year
   */
  refuse(kind, key) {
    this.reserved.delete(`${kind}/${key}`);
    if (kind !== 'list') return false;

    const { year } = splitListKey(key);
    const state = this.lists.get(year) || { fetched: new Set(), empty: false };
    if (state.fetched.size === 0) return false;
    state.empty = true;
    this.lists.set(year, state);
    return true;
  }

  addList(key, html) {
    const { year, page } = splitListKey(key);
    const state = this.lists.get(year) || { fetched: new Set(), empty: false };
    state.fetched.add(page);
    const { orders } = parseOrderList(html);
    if (!orders.length) state.empty = true;
    for (const order of orders) {
      this.orderIds.add(order.id);
      if (order.date) this.dates.set(order.id, order.date);
      if (order.invoicePopover) this.invoiceIds.add(order.id);
      for (const item of order.items) if (item.slug) this.asins.add(item.slug);
    }
    this.lists.set(year, state);
  }

  addEntry(key, html) {
    this.entryKeys.add(key);
    const entry = parseOrderEntry(html, { id: key });
    if (entry.invoicePopover) this.invoiceIds.add(key);
    for (const item of entry.items) {
      if (item.slug) this.asins.add(item.slug);
    }
  }

  /**
   * The next page to fetch, or `{done: true}` when the harvest is complete.
   *
   * The order is the order a reader cares about: the article pages before the
   * small page that names an invoice PDF, because an article page is what turns
   * a line of an order into a document of its own.
   */
  next() {
    return this.nextList()
      || this.take('entry', ordered(this.entryKeys, this.orderIds, this.dates), orderEntryPath)
      || this.take('invoice', ordered(this.invoiceKeys, this.invoiceIds, this.dates), invoiceDocumentPath)
      || this.take('product', missing(this.productKeys, this.asins), productPath)
      || this.take('popover', ordered(this.popoverKeys, this.invoiceIds, this.dates), invoicePopoverPath)
      || { done: true };
  }

  nextList() {
    for (const year of this.years) {
      const state = this.lists.get(year) || { fetched: new Set(), empty: false };
      if (state.empty) continue;
      let page = 0;
      while (state.fetched.has(page)) page += 1;
      const key = `${year}-page${page}`;
      if (this.isReserved('list', key)) continue;
      return this.reserve({ kind: 'list', key, url: listFilterPath(year, page) });
    }
    return null;
  }

  /** The first unreserved key, newest first. */
  take(kind, keys, url) {
    for (const key of keys) {
      if (this.isReserved(kind, key)) continue;
      return this.reserve({ kind, key, url: url(key) });
    }
    return null;
  }

  isReserved(kind, key) {
    const at = this.reserved.get(`${kind}/${key}`);
    if (at === undefined) return false;
    if (Date.now() - at < this.reservationMs) return true;
    // A worker that died must not keep its page out of the harvest for ever.
    this.reserved.delete(`${kind}/${key}`);
    return false;
  }

  reserve(work) {
    this.reserved.set(`${work.kind}/${work.key}`, Date.now());
    return work;
  }

  /** How much of each kind is still to come, for the terminal and the status page. */
  pending() {
    let list = 0;
    for (const year of this.years) {
      const state = this.lists.get(year) || { fetched: new Set(), empty: false };
      if (!state.empty) list += 1;
    }
    return {
      list,
      entry: missing(this.entryKeys, this.orderIds).length,
      invoice: missing(this.invoiceKeys, this.invoiceIds).length,
      popover: missing(this.popoverKeys, this.invoiceIds).length,
      product: missing(this.productKeys, this.asins).length,
      orders: this.orderIds.size,
      articles: this.asins.size,
    };
  }
}

function splitListKey(key) {
  const match = /^(.*)-page(\d+)$/.exec(key);
  return match ? { year: match[1], page: Number(match[2]) } : { year: key, page: 0 };
}

/** Everything still missing, newest first. */
function missing(seen, wanted) {
  return [...wanted]
    .filter((key) => !seen.has(key))
    .sort((left, right) => String(right).localeCompare(String(left)));
}

/** The same, ordered by the date each order's card showed. */
function ordered(seen, wanted, dates) {
  return missing(seen, wanted)
    .sort((left, right) => String(dates.get(right) || '').localeCompare(String(dates.get(left) || '')));
}