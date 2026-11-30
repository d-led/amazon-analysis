import { JSDOM, VirtualConsole } from 'jsdom';

/**
 * Parse a captured page. No scripts run, no resources load: parsing only.
 *
 * The shop ships CSS its own parser accepts and jsdom's does not, and a harvest
 * is thousands of pages long; a virtual console keeps that difference out of the
 * log, where only our own problems belong.
 */
export function parseDocument(html) {
  return new JSDOM(html, { virtualConsole: new VirtualConsole() }).window.document;
}

/** Trimmed text with non-breaking spaces folded to plain spaces. */
export function text(node) {
  if (!node) return '';
  return node.textContent.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

export function attr(node, name) {
  return node ? node.getAttribute(name) : null;
}

/**
 * Text a reader sees. The shop slips a script or a style into blocks that look
 * like plain text (the availability line does), and its source is not the fact.
 */
export function visibleText(node) {
  if (!node) return '';
  const copy = node.cloneNode(true);
  for (const hidden of copy.querySelectorAll('script, style, noscript')) hidden.remove();
  return text(copy);
}
