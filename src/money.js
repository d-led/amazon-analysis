/**
 * Does an order's money add up on its own page?
 *
 * The report's headline comes from what the shop said was paid per order, so it
 * is exact whatever this says. What this checks is the *reading*: if the lines a
 * page prints, plus postage, minus anything taken off, do not make the total the
 * page prints, then something on that page was read imperfectly — a price that
 * is a unit price, a line the page lists but does not charge, a refund row, or a
 * summary written net while the lines are gross.
 *
 * Three cents is the tolerance: the shop rounds its own lines, and a cent per
 * line adds up.
 */
export const TOLERANCE = 0.03;

export function reconcile(orders) {
  const off = [];
  let checked = 0;

  for (const order of orders) {
    // An order whose own page was never read has no figures to be wrong about;
    // it says unknown, and its document says so.
    if (order.complete === false) continue;
    if (typeof order.total !== 'number' || !Array.isArray(order.items) || !order.items.length) continue;
    checked += 1;

    const said = round((order.itemsTotal || 0) + (order.shipping || 0) - (order.discount || 0));
    const difference = round(said - order.total);
    if (Math.abs(difference) > TOLERANCE) off.push({ id: order.id, date: order.date, difference });
  }

  return { checked, off };
}

function round(value) {
  return Math.round(value * 100) / 100;
}
