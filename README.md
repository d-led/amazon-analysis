# amazon-analysis

Your own amazon.de order history as a **static report you can ask questions of**.
Search, tags, spend graphs, every order with its articles, quantities and prices —
`index.html` on disk, no server, no network, no account.

Built to answer in one click or one word: *how many guitars, and what did they
cost?* · *what did a year cost me?* · *where did the money go?* · *what did that
thing cost the first time, and what does it cost now?*

Same pipeline, page and documents as its sibling `thomann_analysis`, reading a
different shop.

## Get the data

```bash
npm install
npm run collect                 # inbox on http://127.0.0.1:8789
```

Open that address, copy the snippet it shows, paste it into the developer console
of a logged-in amazon.de tab, press return, leave the tab visible. It renders each
missing page in a hidden iframe of that tab — same session, nothing clicked — and
hands it to the inbox, which parses, builds and says what is still owed.

Amazon does not serve readable order HTML: the page decrypts its own payload, so
a plain `fetch()` returns nothing to parse. The render is the only way in. Two
alternatives, both driven by a browser of its own:

```bash
npm install --no-save playwright && npx playwright install chromium   # once
npm run harvest                        # waits for your login, 2FA included
npm run harvest -- --connect http://127.0.0.1:9222   # reuse a Chromium you have
```

Against a browser you already have open, using the session that is already in it:

```bash
# quit Chrome first, then start it listening
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --remote-debugging-port=9222
npm run harvest -- --connect http://127.0.0.1:9222
```

It drives that window: navigates to the order list, waits for the login that is
already there, and fetches only what the cache lacks. The flag is only read at a
fresh start — either quit Chrome first, or give the listening instance a profile
of its own with `--user-data-dir="$HOME/.cache/harvest-chrome"` and log in once
in it.

VS Code's browser has no debugging port to dial, and needs none: route A works
there — open the shop in the integrated browser, switch on its **Developer Tools**
from the browser toolbar, and paste the snippet into that console. Same session,
no flags, no second browser.

Re-running any route is cheap: a page already in `output/` is never asked for
twice.

## Open it

`output/report/index.html` — double-click. Every link inside is relative, so the
folder reads the same from anywhere, offline. `npm run serve` is only for editing
the page.

In the page: search matches prefixes, forgives one typo, and treats anything in
double quotes as exact (`"bass"`); tags show what they would be worth and select
what they count; clicking a row opens **our own document** for that order or
article; the URL is the view (`#q=…&c=…&y=…`), so back walks your questions back.

## Keep it, move it

```bash
npm run report                  # re-parse output/raw/ and rebuild, offline
npm run package                 # the report as one zip in output/snapshots/
./scripts/package-analysis.sh   # all of output/, to move the store to another disk
```

A snapshot is the report a reader opens. `package-analysis.sh` is everything
behind it, for a harvest that must not be repeated; it leaves `snapshots/` out
and will not overwrite an archive.

## Where the data lives

`output/`, gitignored: `raw/` the pages as rendered (the only irreplaceable part),
`images/` the picture cache, `data/` and `report/` derived. `AMAZON_OUTPUT` moves
the whole tree; `AMAZON_PORT` moves the inbox.

Nothing personal is parsed — no name, address, customer or card number — and the
test fixtures are synthetic for the same reason.

## If the shop pushes back

Amazon answers "Tut uns Leid!" or a *click to continue shopping* gate when it
wants you to slow down. Nothing is stored and the work stays owed; wait, then run
the snippet again with a longer pause: `window.amazonCapture.start(1, 200, 3000)`.
When it is the gate, do the click yourself — that is the check it makes.

The pauses, the retries and the caching behind this are in
[`docs/development.md`](docs/development.md#being-a-good-guest) — the short of
it: one request at a time with a gap, nothing fetched twice, and the shop's own
`Retry-After` obeyed.

## More

[`docs/development.md`](docs/development.md) — how it is put together, and where
to change what.

## License

The Unlicense: public domain, no conditions. See [LICENSE](LICENSE).
