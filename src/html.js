const euros = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const integers = new Intl.NumberFormat('de-DE');

/** German money, or a dash when the shop never told us a number. */
export const money = (value) => (value === null || value === undefined ? '—' : euros.format(value));
export const count = (value) => integers.format(value || 0);

/** The Deutsche Mark amount as the page wrote it; the euro figure is beside it. */
export const marks = (value) => (value === null || value === undefined ? '—' : `${euros.format(value).replace(/\s*€/, '')} DEM`);

export function escape(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The shop's description is a long comma list; a document wants the start of it. */
export function shorten(value, limit = 140) {
  const text = String(value);
  return text.length > limit ? text.slice(0, limit).replace(/[,;\s]+$/, '') + '…' : text;
}

/** The styles every document the report writes shares. */
export const DOCUMENT_STYLE = `  :root { --ink: #1b1e27; --muted: #6b7280; --line: #e3e6ef; --accent: #4f46e5; --wash: #ecebfe; }
  * { box-sizing: border-box; }
  body { margin: 0 auto; padding: 32px 20px 64px; max-width: 60rem; background: #fff; color: var(--ink);
         font: 15px/1.55 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .back { font-size: 13px; }
  h1 { margin: 10px 0 4px; font-size: 24px; letter-spacing: -0.01em; }
  .meta { margin: 0 0 6px; color: var(--muted); font-size: 13px; }
  .links { margin: 0 0 24px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted);
       font-weight: 600; padding: 8px 10px; border-bottom: 1px solid var(--line); }
  td { padding: 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  tbody tr:nth-child(even) { background: #fafafe; }
  .article { display: flex; gap: 12px; align-items: flex-start; }
  .article img { width: 44px; height: 44px; object-fit: contain; background: #f4f5fa; border-radius: 6px; flex: 0 0 44px; }
  .picture { display: block; width: 220px; max-height: 220px; object-fit: contain; background: #f4f5fa;
             border-radius: 10px; padding: 8px; margin: 0 0 20px; }
  .gallery { display: flex; flex-wrap: wrap; gap: 10px; margin: 0 0 20px; }
  .gallery .picture { margin: 0; width: 150px; max-height: 150px; }
  .article .name { font-weight: 600; }
  .sub { color: var(--muted); font-size: 12px; }
  tfoot td { border-bottom: 0; padding-top: 12px; }
  tfoot tr:last-child td { font-size: 16px; font-weight: 650; }
  .note { margin-top: 28px; padding-top: 14px; border-top: 1px solid var(--line); color: var(--muted); font-size: 12px; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.95em; }
  @media print { body { padding: 0; max-width: none; } .back, .note { display: none; } }
`;
