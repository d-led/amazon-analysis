# amazon-analysis

Turns your own **amazon.de** order history into a **fully static report you can
ask questions of**: a search box, category and year tags, spend graphs and a
table of every order — with the articles, quantities and prices under each one.
It is the same pipeline, the same page and the same documents as
`../thomann_analysis`, reading a different shop.

The questions it is built to answer in one click or one word:

- *how many guitars have I bought here, and what did they cost together?*
- *what did 2019 cost me, in articles and in total?*
- *where did the money go — which areas, which brands, which articles?*
- *what did I pay for that thing the first time, and what does it cost now?*

## Your data stays out of git

Everything personal lives under `output/`, which is **gitignored**:

```
output/raw/        the pages as the browser rendered them (the durable source)
output/data/       orders.json, products.json — parsed out of raw/
output/images/     article pictures, every picture of every article, cached by article
output/invoices/   the printable invoice of each order
output/report/     the site you open: index.html + data.js + images/ + pages/
output/snapshots/  the report as one zip, one per day you package it
```

No name, address, customer number or card number is ever parsed: the readers take
only the shopping facts (`src/parse/`), and a test asserts that a page full of
personal data leaves none of it in the record.

## Read this before the first run: Amazon draws its own pages

An old order page does not arrive as readable HTML. The shop sends an encrypted
payload and the page's own scripts decrypt it into the DOM, so a plain `fetch()`
of the same URL returns nothing you can parse. Everything here is therefore read
from a **rendered** page — either a tab you are logged into, or a browser this
project drives.

## How to run

Two routes. Both end with the same files in `output/`.

### A · Harvest from the tab you are already logged into

```bash
npm install          # once
npm run collect      # starts a local inbox on http://127.0.0.1:8789
```

1. Open <http://127.0.0.1:8789> and copy the snippet it shows.
2. Open **Your Orders** at amazon.de, open the developer console, paste the
   snippet, press return.
3. Leave that tab open. It opens each missing page in a hidden iframe of the same
   tab — same session, nothing clicked — one page at a time, and hands the
   rendered result to the inbox. The inbox parses, builds and says what is left.

The snippet never guesses what to fetch: it asks the inbox for `/next`, and the
inbox answers with the one page it wants (`{kind, key, url}`). Re-running it is
cheap — a page already on disk is never asked for twice.

Three workers can run at once (`window.amazonCapture.start(3, 200)`); the inbox
reserves each page as it hands it out, so no two of them fetch the same thing.
The third argument is the pause between pages, for a shop that is pushing back:
`window.amazonCapture.start(1, 200, 2500)`.

### B · Standalone, with a browser window of its own

```bash
npm install --no-save playwright && npx playwright install chromium   # once
npm run harvest                       # opens Chromium, waits for your login
```

The window opens on the order list and **waits for you** to log in (2FA
included), then fetches only missing pages and builds the report. The login is
kept in `.chrome-profile/` (gitignored), so later runs go straight through.
Already have a Chromium with a debugging port?

```bash
npm run harvest -- --connect http://127.0.0.1:9222
```

Flags: `--limit 20` (try a few pages), `--profile <dir>`.

### After either route

```bash
npm run report   # re-parse output/raw/ and rebuild — no network, no browser
npm run status   # what the harvest still owes, read from the pages on disk
npm run package  # the report as one zip in output/snapshots/
npm test
```

The report is a folder of files: `output/report/index.html` is opened by
double-clicking it, from `file://`, with no server and no network. A zip from
`npm run package` works the same way once unzipped. `npm run serve` exists only
as a convenience while editing the page (it adds live reload); nothing in the
report needs it.

## Being a polite client

`src/client.js` is the one thing that fetches pictures and invoices, and both
routes pace their page loads the same way:

- **Cached**: a page, a picture or an invoice already in `output/` is answered
  from disk and never fetched twice; the cache *is* the harvest's own store, so a
  re-run asks only for what is missing.
- **Paced**: one page at a time per worker, with a gap between them (350 ms
  between pages, 300 ms between pictures).
- **Backing off**: `429`/`503`/`5xx` are retried after `Retry-After`, capped at a
  minute, at most four times, then the harvest stops and says which URL.

### When the shop says no

Amazon answers a share of requests with a bare 503 page ("Tut uns Leid! … ein
technischer Fehler ist aufgetreten") once it decides you are reading too fast,
and sometimes with its "click to continue shopping" gate. Neither page is an
empty year and neither is a year's last page, so:

- the snippet stops at once and says so, rather than storing an error as if it
  were a list;
- if one reaches the inbox anyway, it is answered `429`, nothing is stored, and
  the work stays owed — a throttle page never ends a year;
- `npm run verify` judges every stored page all the same, so a page that slipped
  through is named rather than built into the report.

Nothing is lost by stopping: the inbox only asks for pages it does not have. Wait
until the shop is calm, load the snippet again and carry on — with a longer pause
per page if it repeats. When it is the *click to continue shopping* gate, do the
clicking yourself in that tab: it is a check that a person is there, and a script
clicking it is not a person. Then load the snippet again.

## What is harvested, and why each piece

| page | what it gives |
| --- | --- |
| the order list, one page per year | order number, date, total, delivery status, the article names, pictures and ASINs, the invoice link |
| the order's own page | the price of each line, the subtotal, postage, VAT, the seller |
| the printable invoice | the document itself, kept so an order can be checked offline |
| the invoice page behind "Rechnung" | the shop's own invoice **PDF**, taken with the page that names it |
| each article's page | title, brand, the shop's own breadcrumbs (categories), the price today, availability, the description, **every picture** |

The list is paged by year — the year filter is the only way back to an old order.
A year's last page is not what the pager's highest number says (the pager shows a
window around the current page), so a year ends when one of its pages says
*"Looks like you didn't place an order in 1998"*: one extra request per year, and
no loop.

An order's invoice comes in two shapes, and both are kept: the printable order
summary (a page, harvested like every other page) and the shop's own invoice PDF.
The PDF is named only inside the little page behind the order's "Rechnung" link,
and that address is signed and short-lived — the same order answered a different
one a second later — so the browser takes the file in the same breath as the page
that named it (`output/pdf/<order>.pdf`) and the inbox rejects anything that is
not really a PDF. An order whose PDF did not come stays owed rather than being
recorded as an order without documents.

## What the page does

- **Search** every article by name, brand, category, description and order
  number. Words match by prefix, a typo is retried with one edit per word, and
  **all words** / **any word** switches the rule.
- **The results table** has one row per article bought (date, article, category
  path, order, pieces, unit price, paid) and switches to one row per order. It is
  paged, and the page number is in the URL. A click opens **our own document** for
  the order or the article, never the shop's page — those are separate links.
- **Tags** for years, the shop's own areas (from the product breadcrumbs), the
  areas inside the selected one, brands and status. Every tag shows what it would
  be worth, and selects exactly what it counts.
- **Graphs** of spend per year and per month — real column charts with an amount
  axis, a column per year or month, gaps for the periods with nothing in them,
  and a click that narrows the report to that period.
- **Ranked bars and tables** for areas, brands and the dearest articles, by spend
  or by what one piece cost.
- **Our own documents** for every order and every bought article
  (`output/report/pages/`): the numbers, the pictures, the article's current price
  and availability, the descriptions, and — for an order — its printable invoice.
- **The URL is the view**: `#q=gitarre&c=Musical+Instruments&y=2019` is a
  permalink, and the back button walks your questions back.

An article that can no longer be bought ("Currently unavailable") says so and is
shown with no price, because a price nobody can pay is not a price.

## Taking a snapshot

```bash
npm run package                          # output/snapshots/amazon-report-2026-11-30.zip
./scripts/package.sh --output ~/report.zip
npm run package -- --dir build/report    # the same contents, unpacked
```

The archive **is the report**, at the root of the zip: unzip it, open
`index.html`, and everything works — the pictures, the order and article
documents and the invoices travel with it, every link inside is relative, and
nothing needs a server, a network or a build step. `README.txt` sits on top and
says what the archive is, quotes the numbers the report itself carries, and says
the one thing a reader must not do — publish it, because the invoices carry a
name and an address.

### Moving the whole store

```bash
./scripts/package-analysis.sh            # output/snapshots/amazon-analysis-2026-11-30.zip
./scripts/package-analysis.sh ~/amazon-analysis.zip
```

A snapshot is the report a reader opens; this is everything behind it — `raw/`,
`data/`, `images/` and `report/`, under one `output/` folder — so a harvest need
not be repeated on the next disk. `snapshots/` stays out, because it holds these
archives and every run would carry the previous ones inside; that is why the
archive is written there. It will not overwrite an archive of the same name.
The pages compress well, so the archive is about half the size of `output/`.

## Files

| file | what it does |
| --- | --- |
| `src/cli.js` | commands: `ingest`, `build`, `report`, `harvest`, `package` |
| `src/config.js` | paths, the shop's URLs, the pauses |
| `src/client.js` · `src/cache.js` | the polite caching client and its folder cache |
| `src/request.js` | a plain HTTP fetch, for the pictures |
| `src/harvest.js` | route B: open a browser, wait for login, fetch what is missing |
| `scripts/collector.js` · `scripts/collector.html` | route A: the inbox and its page |
| `scripts/capture-in-tab.js` | the snippet you paste into the Amazon tab |
| `src/work.js` | what is still missing, reserved page by page for the workers |
| `src/raw.js` | the page store: one file per page, never rewritten |
| `src/parse/` | the readers: `amounts`, `order-list`, `order-entry`, `product`, `dom` |
| `src/ingest.js` | `output/raw/` → orders and products |
| `src/dataset.js` | orders + products → the flat `purchases` the page works on |
| `src/images.js` | every picture of every article into the cache |
| `src/invoices.js` | the printable invoice of each order into the cache |
| `src/build.js` | the dataset as `data.js`, the site, the pictures, the documents |
| `site/engine.js` | what a filter means and what the tables and graphs aggregate — shared by the page and the tests |
| `site/app.js` · `site/index.html` · `site/styles.css` | the page |
| `site/minisearch.js` | MiniSearch 7.2.0, vendored (MIT) so search needs no network |
| `scripts/package.sh` · `src/package.js` · `src/zip.js` | the snapshot |
| `scripts/package-analysis.sh` | all of `output/` as one archive, `snapshots/` left out |
| `scripts/serve.js` | optional static server for the report |
| `scripts/trim-fixture.js` | cut a harvested page down to a test fixture, with the customer redacted |

## Tests

```bash
npm test
```

| file | what it pins down |
| --- | --- |
| `test/amounts.test.js` | amounts in both of the shop's notations, mark-era money, dates, quantities |
| `test/order-list.test.js` | what a page of the order list yields, and that an empty year is not an error |
| `test/order-entry.test.js` | what an order page yields, and that no personal data survives |
| `test/product.test.js` | title, brand, breadcrumbs, price, availability, every picture, a retired article |
| `test/work.test.js` | a year ends on an empty page, reservations, the order work is handed out in |
| `test/ingest.test.js` | list + detail merged into one order; a card-only order still counts |
| `test/client.test.js` | cache hits, pacing, `Retry-After`, `404` remembered, failures not cached |
| `test/images.test.js` | one download per picture, a broken picture does not stop the rest |
| `test/dataset.test.js` | the shape of a purchase row, articles without a price |
| `test/engine.test.js` | filter semantics, prefix and typo search, all/any, aggregates |
| `test/build.test.js` | the report is the site plus one dataset file, plus our own documents |
| `test/site.test.js` | the page itself, driven in jsdom: type, click a tag, click a bar, open an order |
| `test/zip.test.js` · `test/package.test.js` | the archive the real `unzip` opens, the note on top |

Fixtures in `test/fixtures/` are trimmed copies of real pages, rebuilt with
`node scripts/trim-fixture.js` and carrying no name, address or card.

## Changing things

- **What is read from a page** — `src/parse/`. Every reader takes the HTML and
  returns a plain record; the fixtures are trimmed copies of the real markup.
- **What the report shows** — `site/engine.js` decides what a filter means and
  what is aggregated; `site/app.js` only draws it.
- **Pauses, retries, paths** — `src/config.js`. `AMAZON_OUTPUT` moves the whole
  `output/` tree elsewhere; `AMAZON_PORT` moves the inbox.
