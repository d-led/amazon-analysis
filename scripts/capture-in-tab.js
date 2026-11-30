/* Paste this whole file into the console of an amazon.de tab you are logged
 * into, with `npm run collect` running in a terminal. It hands every page of
 * your order history to the local inbox, which then builds output/report/.
 * Re-running it is cheap: the inbox only asks for pages it does not have.
 *
 * Amazon renders old orders in the page itself (the HTML it sends is encrypted
 * and undone by the page's own scripts), so a plain fetch would return nothing
 * readable. Each page is therefore opened in a hidden iframe of this tab — same
 * session, nothing clicked, nothing typed — and what comes back is the page as
 * it looks after it rendered.
 */
(function captureAmazonOrders() {
  'use strict';

  var INBOX = 'http://127.0.0.1:8789';
  var PAUSE_MS = 900;        // between two pages, like a person clicking
  var POLL_MS = 150;         // the page's own decryption is what we wait for
  var PATIENCE_MS = 8000;    // give up waiting a page that never renders

  /** The shop saying "not now": a 503 or a request to prove you are a person.
   *  Nothing about these pages is worth storing, and hammering makes them worse. */
  var PUSHBACK = /Tut uns Leid|technischer Fehler|Something went wrong|Enter the characters|Geben Sie die Zeichen|Klicke auf die Schaltfl\u00e4che unten|click the button below to continue shopping/i;

  if (!/(^|\.)amazon\.de$/.test(location.hostname)) {
    console.warn('Run this in an amazon.de tab.');
    return;
  }

  var sleep = function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };

  // What a settled page has: the same evidence `src/parse/expected.js` demands
  // when the page arrives, so the browser and the inbox never disagree about
  // what "the page is ready" means. A year with nothing bought is ready too —
  // the shop says "Looks like you didn't place an order in 1998" and that is
  // the whole answer for that year.
  var NO_ORDERS = /no orders|keine bestellungen|didn't place an order|did not place an order/i;

  function ready(kind, doc) {
    var body = doc.body ? doc.body.innerText : '';
    if (kind === 'list') {
      return !!(doc.querySelector('.js-order-card') || NO_ORDERS.test(body));
    }
    if (kind === 'entry') {
      return !!(doc.querySelector('#orderDetails') || doc.querySelector('.od-line-item-row'));
    }
    if (kind === 'product') {
      return !!doc.querySelector('#productTitle');
    }
    if (kind === 'popover') {
      return !!doc.querySelector('.invoice-list a, a[href*="/documents/download/"]');
    }
    return !!(doc.querySelector('#od-subtotals') || /order summary|bestellübersicht/i.test(body));
  }

  /** What is stored is the rendered page: the scripts already ran, and their
   *  sources would only make the file ten times larger. */
  function stored(doc) {
    var copy = doc.documentElement.cloneNode(true);
    copy.querySelectorAll('script, style, noscript, link[rel="stylesheet"], svg, iframe, video')
      .forEach(function (node) { node.remove(); });
    return copy.outerHTML;
  }

  function render(url, kind) {
    return new Promise(function (resolve, reject) {
      var frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;left:-99999px;top:0;width:1280px;height:900px;border:0';
      var finished = false;
      var started = Date.now();
      var timer = null;

      function done(html) {
        if (finished) return;
        finished = true;
        if (timer) clearTimeout(timer);
        frame.remove();
        resolve(html);
      }

      function poll() {
        var doc = null;
        try { doc = frame.contentDocument; } catch (error) { doc = null; }
        if (doc && ready(kind, doc) && doc.documentElement.outerHTML.length > 500) {
          done(stored(doc));
          return;
        }
        // A page that says "sorry, technical error" will not become readable by
        // waiting; it is the shop asking us to stop. Its greeting can sit below
        // the navigation it ships first, so the whole body is looked at.
        if (doc && doc.body && PUSHBACK.test(doc.body.innerText.slice(0, 2000))) {
          if (timer) clearTimeout(timer);
          finished = true;
          frame.remove();
          reject(new Error('the shop is throttling (it answered a 503-style page); nothing was stored'));
          return;
        }
        if (Date.now() - started > PATIENCE_MS + 17000) {
          if (doc && doc.documentElement.outerHTML.length > 500) done(stored(doc));
          else { frame.remove(); reject(new Error('could not open ' + url)); }
          return;
        }
        timer = setTimeout(poll, POLL_MS);
      }

      frame.src = url;
      document.body.appendChild(frame);
      timer = setTimeout(poll, POLL_MS);
    });
  }

  async function api(path, init) {
    var response = await fetch(INBOX + path, init);
    if (!response.ok) throw new Error(path + ' answered ' + response.status);
    return response.json();
  }

  /**
   * The invoice PDF an order's "Rechnung" page names, as base64.
   *
   * The address is signed and short-lived — the same order answers a different
   * one a second later — so the file has to be taken in the same breath as the
   * page that named it. What comes back is checked before it is sent on: a 503
   * page is not an invoice, and the inbox must not be told it is.
   */
  async function invoicePdf(html) {
    var links = [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('a[href]')]
      .map(function (anchor) { return anchor.getAttribute('href'); });
    var href = links.find(function (link) { return /\/documents\/download\/[^/]+\/invoice\.pdf$/i.test(link); });
    if (!href) return null;

    var response = await fetch(new URL(href, location.origin).href, { credentials: 'include' });
    var bytes = new Uint8Array(await response.arrayBuffer());
    var magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (magic !== '%PDF') {
      throw new Error('the invoice document was not a PDF (' + response.status + ') — harvest paused');
    }
    var binary = '';
    for (var index = 0; index < bytes.length; index += 8192) {
      binary += String.fromCharCode.apply(null, bytes.subarray(index, index + 8192));
    }
    return btoa(binary);
  }

  async function capture(work) {
    var html = await render(work.url, work.kind);
    var pdf = work.kind === 'popover' ? await invoicePdf(html) : null;
    var stored = await fetch(INBOX + '/raw', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ kind: work.kind, key: work.key, html: html, pdf: pdf }),
    });
    if (stored.status === 422) {
      // The page arrived, but it was not the page that was asked for. The inbox
      // says what it was; the worker stops rather than storing a wrong record.
      var verdict = await stored.json();
      throw new Error('the page was not a ' + work.kind + ' page — ' + String(verdict.found || '').slice(0, 140));
    }
    if (stored.status === 429) {
      throw new Error('the shop is throttling — wait a while, then run this again; nothing was lost');
    }
    if (!stored.ok) throw new Error('inbox refused ' + work.kind + '/' + work.key);
    return html.length;
  }

  /** Fetch up to `budget` pages; returns how many were done and what is left.
   *  `pauseMs` is for a shop that is pushing back: a longer gap is the only
   *  thing that makes it stop. */
  async function run(budget, pauseMs) {
    var pause = pauseMs || PAUSE_MS;
    var done = 0;
    var total = budget || 1000;
    for (; done < total; done += 1) {
      var work = await api('/next');
      if (work.done) {
        console.log('harvest complete', work.pending);
        return { done: done, complete: true, pending: work.pending };
      }
      try {
        await capture(work);
      } catch (error) {
        await fetch(INBOX + '/release', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: JSON.stringify({ kind: work.kind, key: work.key }),
        }).catch(function () {});
        console.warn('stopped at ' + work.kind + '/' + work.key + ': ' + error.message);
        return { done: done, complete: false, failed: work, pending: work.pending };
      }
      if (done % 10 === 9) {
        console.log((done + 1) + ' pages · ' + JSON.stringify(work.pending));
      }
      await sleep(pause);
    }
    var state = await api('/status');
    return { done: done, complete: false, pending: state.pending };
  }

  window.amazonCapture = {
    run: run,
    /** Several workers at once: each asks the inbox for the next page, and the
     *  inbox never hands the same page to two of them. */
    start: function (workers, budget, pauseMs) {
      var results = [];
      for (var index = 0; index < workers; index += 1) {
        results.push(run(budget, pauseMs));
      }
      return Promise.all(results);
    },
    /**
     * One named page, for work the queue cannot reach yet — an article whose
     * page the harvest owes, asked for on its own. The inbox judges it exactly
     * like a page off the queue, so a 503 or a wrong page is still refused.
     */
    captureOne: function (kind, key, url) {
      return capture({ kind: kind, key: key, url: url });
    },
    status: function () { return api('/status'); },
  };
  console.log('amazon capture armed: window.amazonCapture.start(3, 60) runs three workers');
  run(0).then(function (result) { console.log('armed', result.pending); })
    .catch(function (error) { console.error('capture stopped:', error.message); });
})();
