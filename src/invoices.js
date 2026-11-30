import { safeKey } from './raw.js';

/**
 * An order's invoice, named by the order itself: the printable order summary,
 * which the harvest keeps as a page and the report copies. The shop's own PDF,
 * where there is one, is a separate document — see `pdf.js`.
 */
export function invoiceKey(order) {
  return order.invoice ? `invoice/${safeKey(order.invoice)}.html` : null;
}
