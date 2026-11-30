import { parseDocument, attr } from './dom.js';

/**
 * The little page behind an order's "Rechnung" link: the shop's own list of the
 * documents it will hand over.
 *
 * It is the only place the invoice PDF is named, and that name is signed and
 * short-lived — the same order answered a different address a second later — so
 * the link has to be used as soon as it is read, not stored for later.
 *
 * @returns {{summary: string|null, pdf: string|null}} paths as the page writes
 *   them; `null` when the shop offers no such document for this order.
 */
export function parseInvoicePopover(html) {
  const doc = parseDocument(html);
  const links = [...doc.querySelectorAll('a[href]')].map((anchor) => attr(anchor, 'href'));

  return {
    summary: links.find((href) => /\/summary\/print\.html/i.test(href)) || null,
    pdf: links.find((href) => /\/documents\/download\/[^/]+\/invoice\.pdf$/i.test(href)) || null,
  };
}
