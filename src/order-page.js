import { money, marks, count, escape, shorten, DOCUMENT_STYLE } from './html.js';

/**
 * One order as a document of our own making: our markup, our styles, our numbers.
 *
 * The harvested page is read, not replayed — no shop HTML survives into the
 * report, so nothing of theirs can break the layout and nothing of theirs (their
 * scripts, their tracking, the address block) travels with you.
 *
 * @param order a dataset order, with items carrying imageLocal where a picture was harvested
 */
export function orderDocument(order, { generatedAt = '' } = {}) {
  const title = `Order ${order.number || order.id}`;
  const shopUrl = `https://www.amazon.de/-/en/your-orders/order-details?orderID=${order.id}`;
  const invoice = order.invoiceLocal
    ? `<a href="../${escape(order.invoiceLocal)}">invoice (printable copy)</a>`
    : '';
  const invoicePdf = order.invoicePdfLocal
    ? `<a href="../${escape(order.invoicePdfLocal)}">invoice (PDF)</a>`
    : '';
  const meta = [
    order.date || '',
    order.status || '',
    order.statusDetail || '',
    order.paymentMethod ? 'paid with ' + order.paymentMethod : '',
  ].filter(Boolean).join(' · ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>${DOCUMENT_STYLE}</style>
</head>
<body>
<a class="back" href="../index.html">&larr; back to the report</a>
<h1>${escape(title)}</h1>
<p class="meta">${escape(meta)}</p>
<p class="links"><a href="${escape(shopUrl)}">this order on amazon.de</a>${invoice ? ' · ' + invoice : ''}${invoicePdf ? ' · ' + invoicePdf : ''}</p><table>
  <thead>
    <tr>
      <th>Article</th>
      <th class="num">Pieces</th>
      <th class="num">Unit</th>
      <th class="num">Total</th>
    </tr>
  </thead>
  <tbody>
${order.items.map(itemRow).join('\n')}
  </tbody>
  <tfoot>
    <tr><td colspan="3">Articles</td><td class="num">${money(order.itemsTotal)}${order.currency === 'DEM' ? `<div class="sub">${marks(order.originalItemsTotal)}</div>` : ''}</td></tr>
${order.discount ? `    <tr><td colspan="3">Taken off</td><td class="num">−${money(order.discount)}</td></tr>\n` : ''}    <tr><td colspan="3">Paid</td><td class="num">${money(order.total)}${order.currency === 'DEM' ? `<div class="sub">${marks(order.originalTotal)}</div>` : ''}</td></tr>
  </tfoot>
</table>
<p class="note">
  ${count(order.items.length)} article ${order.items.length === 1 ? 'line' : 'lines'}, harvested from your own order history${generatedAt ? ' on ' + escape(generatedAt.slice(0, 10)) : ''}.
  ${order.complete === false ? 'The shop did not hand over this order\u2019s own page, so the line prices are unknown and the article names are the ones the order list shows. ' : ''}${order.currency === 'DEM' ? 'This order was paid in Deutsche Mark; the euro figures are at the fixed rate of 1 € = 1,95583 DM. ' : ''}The rendered page stays in <code>output/raw/entry/${escape(order.id)}.html</code>.
</p>
</body>
</html>
`;
}

function itemRow(item) {
  const picture = item.imageLocal
    ? `<img src="../${escape(item.imageLocal)}" alt="" loading="lazy">`
    : '';
  const article = item.articlePage
    ? `<a href="./${escape(item.articlePage.replace(/^pages\//, ''))}">${escape(item.name)}</a>`
    : (item.slug && !item.retired
      ? `<a href="https://www.amazon.de/-/en/dp/${escape(item.slug)}" target="_blank" rel="noreferrer">${escape(item.name)}</a>`
      : escape(item.name));
  const sub = [
    item.brand,
    item.articleNo ? 'no. ' + item.articleNo : '',
    item.live === true
      ? (item.priceNow !== null && item.priceNow !== undefined ? 'costs ' + money(item.priceNow) + ' now' : '')
      : (item.live === false
        ? (item.retired ? 'no longer sold' : (item.availability ? 'not for sale at the moment' : 'no price on its page'))
        : ''),
    item.free ? 'already paid, delivered free' : '',
  ].filter(Boolean).join(' · ');
  // The follow-up line's description is its name again, with a position number
  // in front of it; saying the same thing twice helps nobody.
  const described = String(item.description || '').replace(/^\d+[.,]\d+\s*/, '');
  const description = described && described !== item.name
    ? `<div class="sub">${escape(shorten(described))}</div>`
    : '';

  return `    <tr>
      <td>
        <div class="article">${picture}<div>
          <div class="name">${article}</div>
          ${sub ? `<div class="sub">${escape(sub)}</div>` : ''}
          ${description}
        </div></div>
      </td>
      <td class="num">${count(item.qty)}</td>
      <td class="num">${money(item.unitPrice)}${item.originalUnitPrice === undefined ? '' : `<div class="sub">${marks(item.originalUnitPrice)}</div>`}</td>
      <td class="num">${money(item.lineTotal)}${item.originalLineTotal === undefined ? '' : `<div class="sub">${marks(item.originalLineTotal)}</div>`}</td>
    </tr>`;
}
