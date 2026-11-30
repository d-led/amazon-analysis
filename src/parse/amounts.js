/**
 * Shop amounts in the two shapes this account writes them: English
 * ("€1,234.56", "€26.59") and German ("1.234,56 €", "26,59 €").
 *
 * The separator that comes last is the decimal one, and a lone separator with
 * exactly three digits behind it is a thousands mark — that is the only reading
 * that is right in both locales.
 *
 * @returns a number rounded to cents, or null when the text holds no amount
 */
export function parseEuro(value) {
  if (typeof value === 'number') return roundCents(value);
  if (!value) return null;
  // One text can hold the same amount twice — the shop prints a price for the
  // eye and again for a screen reader ("€8.49€8.49"). Only the first amount is
  // the amount; reading both together would turn 8,49 into 8,498.
  const first = /-?\d[\d.,]*/.exec(String(value));
  if (!first) return null;
  const cleaned = first[0].replace(/[^\d.,-]/g, '').replace(/[.,]$/, '');
  if (!/\d/.test(cleaned)) return null;

  const dot = cleaned.lastIndexOf('.');
  const comma = cleaned.lastIndexOf(',');
  let decimal = null;
  if (dot >= 0 && comma >= 0) decimal = dot > comma ? '.' : ',';
  else if (comma >= 0) decimal = /,\d{1,2}$/.test(cleaned) ? ',' : null;
  else if (dot >= 0) decimal = /\.\d{1,2}$/.test(cleaned) ? '.' : null;

  const plain = decimal === null
    ? cleaned.replace(/[.,]/g, '')
    : cleaned.replace(new RegExp(`\\${decimal === ',' ? '.' : ','}`, 'g'), '')
      .replace(decimal, '.');

  const amount = Number.parseFloat(plain);
  return Number.isFinite(amount) ? roundCents(amount) : null;
}

export function roundCents(value) {
  return Math.round(value * 100) / 100;
}

/** The Deutsche Mark was fixed at this rate when the euro arrived; it never moved. */
export const DEM_PER_EURO = 1.95583;

/**
 * An amount and the money it is in. The first years of the shop were paid in
 * marks, so the text decides: "DM 176,00" is not 176,00 €.
 */
export function parseMoney(value) {
  const text = String(value == null ? '' : value);
  return {
    value: parseEuro(text),
    currency: /\bDEM\b|\bDM\b/i.test(text) ? 'DEM' : 'EUR',
  };
}

/** What a shop amount is worth in euro. */
export function toEuro(value, currency) {
  if (value === null || value === undefined) return null;
  return currency === 'DEM' ? roundCents(value / DEM_PER_EURO) : value;
}

const MONTHS = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7,
  august: 8, september: 9, october: 10, november: 11, december: 12,
  januar: 1, februar: 2, marz: 3, märz: 3, mai: 5, juni: 6, juli: 7,
  oktober: 10, dezember: 12,
};

/** "29 November 2026", "29. November 2026", "November 29, 2026", "29.11.2026". */
export function parseDate(value) {
  const text = String(value || '').replace(/\u00a0/g, ' ');
  const dayFirst = /(\d{1,2})\.?\s+([\p{L}]+)\.?\s+(\d{4})/u.exec(text);
  if (dayFirst) {
    const month = MONTHS[dayFirst[2].toLowerCase()];
    if (month) return iso(dayFirst[3], month, dayFirst[1]);
  }
  const monthFirst = /([\p{L}]+)\.?\s+(\d{1,2}),?\s+(\d{4})/u.exec(text);
  if (monthFirst) {
    const month = MONTHS[monthFirst[1].toLowerCase()];
    if (month) return iso(monthFirst[3], month, monthFirst[2]);
  }
  const numeric = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text);
  if (numeric) return iso(numeric[3], numeric[2], numeric[1]);
  return null;
}

/** The order list writes its dates in one of these; the details page in another. */
export const parseGermanDate = parseDate;

function iso(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "Qty: 2", "2 Stück", "2x", nothing -> 1. */
export function parseQuantity(value) {
  const text = String(value || '').trim();
  const marked = /(?:qty|menge|anzahl)[:.\s]*(\d+)/i.exec(text);
  if (marked) return Number.parseInt(marked[1], 10);
  const bare = /(\d+)\s*(?:x\b|stück)/i.exec(text);
  if (bare) return Number.parseInt(bare[1], 10);
  // Some pages put nothing but the number in the field: "2" is two pieces.
  if (/^\d+$/.test(text)) return Number.parseInt(text, 10);
  return 1;
}
