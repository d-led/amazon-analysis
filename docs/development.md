# Developing amazon-analysis

Contributor notes for this repo. To *run* it, see [../README.md](../README.md).

## What must stay true

- **The report is a file.** It is opened from `file://`: no fetch, no module
  imports, no absolute `http` in the page. Pictures, documents and invoices travel
  inside the folder. Anything that needs a server belongs in `scripts/serve.js`,
  which nothing depends on.
- **Our documents are ours.** An order page, an invoice or an article page opens
  in place; only the shop's own pages get `target="_blank"`. A reader must never
  confuse our copy with a link off the machine.
- **Only shopping facts are parsed.** `src/parse/` returns plain records and
  drops the customer; a test per reader asserts it.
- **The repo is public.** Fixtures and comments carry no real order number,
  invoice number, product title, address or account. Replace, do not redact:
  shaped fakes (`028-1000000-0000005`, `Example Flatbed Scanner`), so parsers and
  sorts behave as they did. `test/fixtures.test.js` judges every fixture by the
  *shape* of personal data.
- **A fact about the shop is never invented.** Availability is three states
  (`true`, `false`, `null` = unread); unread is silent, never "no longer sold".

## Pipeline

```
tab snippet / playwright ─→ output/raw/<kind>/<key>.html ─→ ingest ─→ output/data/*.json
                                                                  └─→ dataset ─→ build ─→ output/report/
```

`src/raw.js` is write-once: a page is stored exactly as fetched and never
rewritten, so ingest and build can be re-run against one harvest for ever. That
is why the report can be rebuilt with no network and no browser.

## Where things live

| path | job |
| --- | --- |
| `src/config.js` | paths, the shop's URLs, the pauses — the first place to look |
| `src/cli.js` | `ingest`, `build`, `report`, `harvest`, `status`, `verify`, `package` |
| `src/raw.js` | the page store: one file per page, never rewritten |
| `src/parse/` | one reader per page kind, HTML → plain record; `expected.js` holds what a page must contain to be believed |
| `src/ingest.js` | `raw/` → orders and products |
| `src/dataset.js` | orders + products → the flat `purchases` the page works on |
| `src/client.js` · `cache.js` · `request.js` | the polite caching client and the ways in |
| `src/work.js` | what is still owed, reserved page by page for the workers |
| `src/harvest.js` · `scripts/collector.js` · `scripts/capture-in-tab.js` | the two routes |
| `src/build.js` | `data.js`, the site, the pictures, our documents |
| `src/order-page.js` · `article-page.js` · `package.js` · `zip.js` | the documents and the archive |
| `templates/analysis-note.txt` | the note `scripts/package-analysis.sh` writes into `output/`, so it travels inside the archive instead of beside it |
| `site/engine.js` | what a filter means, what the tables and graphs aggregate — **shared by the page and the tests** |
| `site/app.js` · `index.html` · `styles.css` | the page: draws, decides nothing |

## Shop quirks that cost time

- Order pages arrive **encrypted**; only a rendered DOM has anything in it.
- Throttling is a bare 503 ("Tut uns Leid!", `ref/…cs_503_logo`) or the
  *Weiter shoppen* gate. Both are `pushback`: answered `429`, nothing stored, the
  year stays open. The gate click is never scripted — it is a human-present check.
- A year with no orders answers a **valid page** ("Looks like you didn't place an
  order in…"). Missing that starves the queue; treating a shop error as it ends a
  year. `work.refuse()` closes a year only when a page of it is stored.
- The invoice PDF is named inside a small popover and its uuid is **signed and
  per-request**, so the file is taken in the same breath as the page that names
  it, and anything that is not really a PDF is rejected.
- Pictures must be keyed by cache key, not URL: many articles share one URL.
- Order summaries differ by era (net "Total Before VAT", giftwrap, free lines) —
  see `src/parse/amounts.js` and the money tests before touching prices.

## Being a good guest

- **Ask only for what is missing.** `src/raw.js` stores a page once and never
  rewrites it; `src/cache.js` answers any page, picture or invoice already on
  disk from disk. A re-run of a finished harvest fetches nothing.
- **One request at a time, with a gap.** `POLITE` in `src/config.js` is 1.2 s
  between pages and 150 ms between pictures; these are the requests a person
  clicking through their own orders makes, at a person's pace.
- **Honour the shop's own hint.** A `Retry-After` header — seconds or an HTTP
  date — is waited out exactly, capped at a minute, for at most four attempts;
  then the harvest stops and names the URL.
- **Never remember a refusal as data.** A throttle page is not a year without
  orders and not a year's last page: it is answered `429`, nothing is stored, and
  the work stays owed.
- **Never click the human check.** The *Weiter shoppen* gate is a person-present
  test; a script that clicks it is not a person. The harvest stops instead.
- **Remember what is gone.** A `404`/`410` page is kept with its body and never
  asked for again; a picture `404` is not remembered, because it is not a
  picture.
- **Workers share reservations.** `src/work.js` hands each page to one worker,
  so three tabs open three different pages, never the same one twice.

Static data is treated the same way on the reader's side: search is a vendored
MiniSearch (no CDN), the report makes no request at all once open, and `build.js`
stamps `?v=<build time>` on its scripts and `data.js` so a rebuilt report is
never served from a stale browser cache. `serve.js` adds `Cache-Control:
no-store` for the same reason — it is a preview, not the report.

## Tests and fixtures

```bash
npm test        # node --test test/, no network, no browser
```

Each `test/<module>.test.js` mirrors `src/<module>.js` and pins behaviour, not
implementation: what a page yields, what a filter selects, what the page shows in
jsdom. Site behaviour is tested through `site/engine.js`; `site/app.js` is wired
to it by `test/site.test.js`.

Fixtures are trimmed real markup, rebuilt with
`node scripts/trim-fixture.js <kind> <page.html> [--redact "First Last"]` and
then made synthetic (see *What must stay true*). Never paste a whole harvested
page into `test/fixtures/`.

## Recipes

- **The shop changed a page** → fix the reader in `src/parse/`, extend its
  fixture, add the fact it now shows.
- **Ask for another page kind** → `src/config.js` (URL), `src/work.js` (owed),
  the collector's kinds, a reader in `src/parse/`, and a document in `src/build.js`.
- **The report shows the wrong thing** → `site/engine.js` first; `site/app.js`
  only draws what engine decided.
- **Slow down / speed up** → `POLITE` and `PICTURE_POLITE` in `src/config.js`.
- **A page that slipped through** → `npm run verify` judges every stored page;
  `npm run status` says what is still owed.
