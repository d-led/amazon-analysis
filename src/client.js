import { POLITE } from './config.js';
import { warn } from './log.js';

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const MISSING = new Set([404, 410]);

/**
 * One client for everything fetched from the shop: it never asks twice for
 * something already cached, it keeps a gap between requests, and it backs off
 * when the shop says to.
 *
 * @param request async (url) => {status, headers, body}
 * @param cache createFileCache(...) — a hit is answered without any request
 * @param rememberMissing true for pages (keep the 404 page, stop asking),
 *        false for pictures (a 404 is not a picture)
 */
export function createClient({
  request, cache, polite = POLITE, sleep = defaultSleep, log = warn, now = Date.now, rememberMissing = true,
}) {
  const counters = { requests: 0, hits: 0, waits: 0 };
  let lastRequestAt = 0;

  async function pace() {
    const waitFor = lastRequestAt + polite.delayMs - now();
    if (waitFor > 0) {
      counters.waits += 1;
      await sleep(waitFor);
    }
    lastRequestAt = now();
  }

  async function backOff(response) {
    const milliseconds = retryAfterMs(response.headers, now()) ?? polite.retryAfterCapMs / 2;
    return Math.min(milliseconds, polite.retryAfterCapMs);
  }

  /**
   * @param key cache key, e.g. 'product/example.htm'
   * @param url what to fetch when the cache has nothing
   * @returns the body: a string, or a Buffer for a binary cache
   */
  async function get(key, url) {
    const cached = await cache.read(key);
    if (cached !== null) {
      counters.hits += 1;
      return cached;
    }

    for (let attempt = 1; attempt <= polite.maxAttempts; attempt += 1) {
      await pace();
      const response = await request(url);
      counters.requests += 1;

      if (response.status >= 200 && response.status < 300) {
        await cache.write(key, response.body);
        return response.body;
      }

      if (MISSING.has(response.status) && rememberMissing) {
        // A discontinued article answers 404; keep the page it came with, so the
        // next run does not ask for it again.
        log(`${url} answered ${response.status} — remembered as missing`);
        await cache.write(key, response.body);
        return response.body;
      }

      if (!RETRYABLE.has(response.status)) {
        throw new Error(`${url} answered ${response.status}`);
      }

      const wait = await backOff(response);
      log(`${url} answered ${response.status}; waiting ${Math.round(wait / 1000)}s (attempt ${attempt}/${polite.maxAttempts})`);
      await sleep(wait);
    }

    throw new Error(`${url} kept failing — stopping the harvest`);
  }

  return {
    get,
    has: (key) => cache.has(key),
    stats: () => ({ ...counters }),
  };
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Retry-After is either seconds or an HTTP date; both are capped by the caller. */
function retryAfterMs(headers, now) {
  const value = headers && (headers['retry-after'] || headers['Retry-After']);
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(date - now, 0);
}
