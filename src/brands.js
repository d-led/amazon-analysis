/**
 * The brand of an article whose own page did not name one.
 *
 * A discontinued article answers with the shop's "no longer in range" page,
 * which has no brand field — but the title still begins with the brand, and that
 * is where a person reading it finds it. Two words are normal ("Harley Benton",
 * "the t.bone"), so a brand already seen on another article wins over a guess;
 * only when none is known is the first word taken.
 */
const TWO_WORD_BRANDS = ['Electro Harmonix', 'Electro-Harmonix'];

export function brandFromTitle(title, knownBrands = []) {
  const text = String(title || '').trim();
  if (!text) return null;

  const lower = text.toLowerCase();
  const known = [...knownBrands, ...TWO_WORD_BRANDS]
    .filter((brand) => brand && lower.startsWith(brand.toLowerCase() + ' '))
    .sort((a, b) => b.length - a.length);
  if (known.length) return known[0];

  const firstWord = text.split(/[\s,]+/)[0];
  return /[a-z]/i.test(firstWord) ? firstWord : null;
}
