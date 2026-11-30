import { parseDocument, text, attr, visibleText } from './dom.js';
import { parseEuro } from './amounts.js';

/**
 * Read a product page: what the article is, who makes it, where it sits in the
 * shop's taxonomy, what it costs today, whether it is still sold — and every
 * picture the page carries.
 *
 * The breadcrumb is Amazon's own taxonomy:
 *
 *   Computer & Accessories > Scanners & Accessories
 *
 * An article that has been taken off sale answers with a page of its own kind
 * (or with nothing at all). It keeps its title, and it is marked `retired`, so
 * the report can say "no longer sold" instead of pretending at a price.
 *
 * @returns {{slug: string, title: string, brand: string|null, categories: string[],
 *            retired: boolean, live: boolean, description: string,
 *            image: string|null, pictures: string[], price: number|null,
 *            availability: string}}
 */
export function parseProduct(html, { slug }) {
  const doc = parseDocument(html);
  const heading = text(doc.querySelector('#productTitle'));
  const retired = !heading;
  const availability = availabilityOf(doc);
  // A page that exists but says "currently unavailable" is not a price anybody
  // can pay; the report says "no longer sold" instead of quoting it.
  const buyable = !retired && !UNAVAILABLE.test(availability);

  return {
    slug,
    title: heading || text(doc.querySelector('title')) || slug,
    brand: brandOf(doc),
    categories: categoriesOf(doc),
    retired,
    live: buyable,
    description: descriptionOf(doc),
    image: picturesOf(doc)[0] || null,
    pictures: picturesOf(doc),
    price: buyable ? priceOf(doc) : null,
    availability,
  };
}

/** What the shop writes when there is nothing to buy. */
const UNAVAILABLE = /currently unavailable|not available|out of stock|derzeit nicht verfügbar|nicht auf lager/i;

/** `Visit the Anker Store` and `Brand: Anker` both name the brand; the name is
 *  the part after the phrase. */
function brandOf(doc) {
  const byline = text(doc.querySelector('#bylineInfo'));
  if (!byline) return null;
  const named = /(?:visit the|brand:|marke:)\s*(.+?)(?:\s+store)?$/i.exec(byline);
  return (named ? named[1] : byline).replace(/\s+/g, ' ').trim() || null;
}

function categoriesOf(doc) {
  return [...doc.querySelectorAll('#wayfinding-breadcrumbs_feature_div a')]
    .map((anchor) => text(anchor))
    .filter(Boolean);
}

function priceOf(doc) {
  const shown = doc.querySelector('#corePrice_feature_div .a-offscreen')
    || doc.querySelector('.a-price .a-offscreen')
    || doc.querySelector('#priceblock_ourprice')
    || doc.querySelector('#priceblock_dealprice');
  const fromText = parseEuro(text(shown));
  if (fromText !== null) return fromText;
  // A page with a price in machine-readable form (rare, but exact).
  const meta = attr(doc.querySelector('meta[itemprop="price"]'), 'content');
  return meta && /^\d+(\.\d+)?$/.test(meta.trim()) ? Number.parseFloat(meta) : null;
}

function availabilityOf(doc) {
  return visibleText(doc.querySelector('#availability'));
}

/**
 * The description is the product description where there is one, and the
 * feature bullets where the shop only wrote a list of them.
 */
function descriptionOf(doc) {
  const body = text(doc.querySelector('#productDescription'));
  if (body) return body;
  const bullets = [...doc.querySelectorAll('#feature-bullets li')]
    .map((item) => text(item))
    .filter(Boolean);
  if (bullets.length) return bullets.join(' · ');
  return attr(doc.querySelector('meta[name="description"]'), 'content') || '';
}

/**
 * Every picture the page offers, biggest first: the gallery's own full-size
 * links, then the landing image's variants, then the social card.
 *
 * Amazon serves a thumbnail by putting a size modifier in the file name
 * (`ID._AC_US40_.jpg`); the full picture is the same name without it.
 */
function picturesOf(doc) {
  const found = [];
  for (const image of doc.querySelectorAll('#altImages li img, #imageBlock img, #landingImage')) {
    found.push(attr(image, 'data-old-hires'));
    const variants = attr(image, 'data-a-dynamic-image');
    if (variants) {
      const sized = Object.entries(safeJson(variants))
        .map(([url, size]) => ({ url, area: (size[0] || 0) * (size[1] || 0) }))
        .sort((left, right) => right.area - left.area)
        .map((entry) => entry.url);
      found.push(...sized);
    }
    found.push(attr(image, 'src'));
  }
  found.push(attr(doc.querySelector('meta[property="og:image"]'), 'content'));

  const seen = new Set();
  const pictures = [];
  for (const url of found.map(fullSize).filter(Boolean)) {
    if (seen.has(url)) continue;
    seen.add(url);
    pictures.push(url);
  }
  return pictures;
}

function safeJson(value) {
  try {
    return JSON.parse(value) || {};
  } catch {
    return {};
  }
}

/** `…/I/41A97P891GL._AC_US40_.jpg` -> `…/I/41A97P891GL.jpg` */
export function fullSize(url) {
  if (!url || /^data:/.test(url)) return null;
  return url.replace(/\._[A-Za-z0-9,_-]+_\.(jpe?g|png|gif|webp)$/i, '.$1');
}
