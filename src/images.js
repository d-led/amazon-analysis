import { safeKey } from './raw.js';

/**
 * Pictures are cached under one key per article — and one more per gallery
 * picture, because the user asked for all of them, not just the thumbnail the
 * order list shows. Buying the same article twice costs one download.
 */
export function pictureKey(purchase) {
  const name = purchase.slug || purchase.articleNo || purchase.name || 'picture';
  return `image/${safeKey(stripExtension(name))}${extensionOf(purchase.image)}`;
}

/** The n-th picture of an article's gallery: `image/<asin>-2.jpg`. */
export function galleryKey(slug, index, url) {
  return `image/${safeKey(stripExtension(slug || 'picture'))}-${index + 1}${extensionOf(url)}`;
}

function stripExtension(name) {
  return String(name).replace(/\.(htm|html)$/i, '');
}

function extensionOf(url) {
  const match = /\.(jpe?g|png|webp|gif|avif)(?:$|\?)/i.exec(url || '');
  return match ? `.${match[1].toLowerCase().replace('jpeg', 'jpg')}` : '.jpg';
}

/**
 * Bring every picture the dataset points at into the cache, politely: the
 * thumbnail the order list names, and every picture of every article's page.
 *
 * A picture that cannot be fetched is not fatal: the report falls back to the
 * shop's own URL for it.
 *
 * @returns {Promise<{fetched: number, missing: string[]}>}
 */
export async function fetchPictures({ client, cache, items, products = [], log = () => {} }) {
  // Keyed by cache key, not by URL: the shop shows one picture for many
  // articles (a shared placeholder, a series), and each article's report has to
  // name a file of its own.
  const wanted = new Map();
  for (const item of items) {
    if (item.image) wanted.set(pictureKey(item), item.image);
  }
  for (const product of products) {
    (product.pictures || []).forEach((url, index) => {
      wanted.set(galleryKey(product.slug, index, url), url);
    });
  }

  const missing = [];
  let fetched = 0;
  let done = 0;
  for (const [key, url] of wanted) {
    done += 1;
    if (await cache.has(key)) continue;
    try {
      await client.get(key, url);
      fetched += 1;
      if (fetched % 100 === 0) log(`pictures: ${fetched} fetched of ${wanted.size}`);
    } catch (error) {
      missing.push(url);
      log(`picture ${url} — ${error.message}`);
    }
    if (done % 2000 === 0) log(`pictures: ${done}/${wanted.size} looked at, ${fetched} fetched`);
  }
  return { fetched, missing };
}

/** Every cached picture of an article's gallery that exists on disk, in order. */
export async function galleryFiles(cache, slug, pictures) {
  const found = [];
  for (let index = 0; index < (pictures || []).length; index += 1) {
    const key = galleryKey(slug, index, pictures[index]);
    if (await cache.has(key)) found.push({ key, url: pictures[index] });
  }
  return found;
}
