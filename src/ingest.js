import { eachRaw } from './raw.js';
import { parseOrderList } from './parse/order-list.js';
import { parseOrderEntry } from './parse/order-entry.js';
import { parseProduct } from './parse/product.js';
import { parseInvoicePopover } from './parse/invoice-popover.js';

/**
 * Turn the stored pages into orders and products.
 *
 * Raw pages are the durable store: they are never rewritten, so ingesting is
 * repeatable and costs nothing when the harvest is re-run. A page that fails to
 * parse is reported and skipped rather than aborting the ingest.
 *
 * Pages are read one at a time and only the records are kept: a thousand order
 * pages are far more HTML than fits in memory at once.
 *
 * @returns {Promise<{
 *   orders: Array<object>, products: Array<object>, problems: string[],
 *   stats: {listPages: number, entries: number, products: number,
 *           invoices: number, withoutEntry: string[]}
 * }>}
 */
export async function ingestRaw(rawDir) {
  const problems = [];

  const teasers = new Map();
  let listPages = 0;
  for await (const page of eachRaw(rawDir, 'list')) {
    listPages += 1;
    try {
      for (const order of parseOrderList(page.html).orders) teasers.set(order.id, order);
    } catch (error) {
      problems.push(`list page ${page.key}: ${error.message}`);
    }
  }

  const entries = new Map();
  for await (const page of eachRaw(rawDir, 'entry')) {
    try {
      entries.set(page.key, parseOrderEntry(page.html, { id: page.key }));
    } catch (error) {
      problems.push(`order ${page.key}: ${error.message}`);
    }
  }

  const products = [];
  for await (const page of eachRaw(rawDir, 'product')) {
    try {
      products.push(parseProduct(page.html, { slug: page.key }));
    } catch (error) {
      problems.push(`product ${page.key}: ${error.message}`);
    }
  }

  const invoices = new Set();
  for await (const page of eachRaw(rawDir, 'invoice')) invoices.add(page.key);

  // The little "Rechnung" page is the only place that says whether an order has a
  // PDF at all, so it is read for that one fact: without it the report cannot
  // tell "no PDF offered" from "PDF not harvested yet".
  const pdfOffered = new Set();
  for await (const page of eachRaw(rawDir, 'popover')) {
    try {
      if (parseInvoicePopover(page.html).pdf) pdfOffered.add(page.key);
    } catch (error) {
      problems.push(`invoice page ${page.key}: ${error.message}`);
    }
  }

  const orders = mergeOrders(teasers, entries, invoices, pdfOffered);
  return {
    orders,
    products,
    problems,
    stats: {
      listPages,
      entries: entries.size,
      products: products.length,
      invoices: invoices.size,
      withoutEntry: [...teasers.keys()].filter((id) => !entries.has(id)),
    },
  };
}

/**
 * The list page knows every order; the detail page knows what each piece cost.
 * An order with both is complete; an order with only its card still counts, and
 * its amounts say they are unknown.
 */
function mergeOrders(teasers, entries, invoices, pdfOffered = new Set()) {
  const ids = [...new Set([...teasers.keys(), ...entries.keys()])];
  return ids.map((id) => {
    // A detail page that yielded neither an article nor a total was never read:
    // the shop answered "we're unable to load your order details", and believing
    // its empty shell would record an order of 0,00 €.
    const found = entries.get(id);
    const entry = found && (found.items.length > 0 || found.total !== null) ? found : null;
    const teaser = teasers.get(id) || {};
    if (!entry) {
      return {
        ...teaser,
        id,
        kind: 'order',
        currency: teaser.currency || 'EUR',
        number: id,
        statusDetail: null,
        paymentMethod: null,
        itemsTotal: null,
        shipping: null,
        vat: null,
        orderTotal: null,
        discount: 0,
        netTotal: null,
        invoicePdfOffered: pdfOffered.has(id),
        complete: false,
      };
    }
    return {
      ...entry,
      // The card is the only place the delivery status and the invoice link are.
      invoicePopover: teaser.invoicePopover || entry.invoicePopover,
      status: entry.status || teaser.status || '',
      date: entry.date || teaser.date || null,
      // The card's total is what the order list says was paid; the detail page
      // is the finer account of it.
      total: entry.total ?? teaser.total ?? null,
      invoice: invoices.has(id) ? id : null,
      invoicePdfOffered: pdfOffered.has(id),
      complete: true,
    };
  });
}
