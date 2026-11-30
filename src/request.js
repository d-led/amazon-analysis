/** How the two harvest drivers reach the shop: same shape, different session. */

/**
 * Plain HTTP, no cookies. Enough for the pictures, which are public.
 * @returns async (url) => {status, headers, body: Buffer}
 */
export function nodeRequest({ userAgent = 'thomann-analysis/0.1 (personal order history)' } = {}) {
  return async (url) => {
    const response = await fetch(url, { headers: { 'user-agent': userAgent } });
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    };
  };
}

/**
 * The browser session the user logged into — this is what gets past the login
 * wall on the order pages.
 * @returns async (url) => {status, headers, body: Buffer}
 */
export function playwrightRequest(context) {
  return async (url) => {
    const response = await context.request.get(url, { timeout: 60_000 });
    return { status: response.status(), headers: response.headers(), body: await response.body() };
  };
}
