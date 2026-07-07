# CONVENTIONS.md

Plain-language reference for how this dashboard behaves — for anyone reading the numbers, not just people editing code. For engineering architecture, see `CLAUDE.md`.

## Where the data comes from

`raw_email` is a BigQuery Connected Sheet (backed by the `email_agg` BigQuery data). It refreshes on its own schedule, and there's also a manual **Refresh** button on the Email tab that clears the cache and pulls the latest data on demand.

## Why it feels fast (and when it won't)

There are two layers of caching stacked on top of each other:

1. **A shared cache, up to 6 hours old.** The first person to open a tab after the cache expires pays the cost of scanning the sheet; everyone else — across the whole team — gets served that same cached result instantly, for up to 6 hours (the longest Apps Script allows). This is why the dashboard is usually snappy: most visits hit the cache, not the sheet.
2. **A per-visit cache in your browser.** Once a tab's data has loaded, your browser holds onto it for the rest of that visit. Switching filters or the Daily/Weekly/Monthly view doesn't ask the server for anything — it's just re-slicing data you already have. That's why toggling feels instant.

**What this means in practice:**
- Opening a tab the first time in a visit takes a moment (it fetches the tab's data in one go); after that, everything in that tab is instant.
- Right after someone edits the underlying Sheet data, the dashboard can lag behind for up to 6 hours — unless someone clicks **Refresh**, which forces a real BigQuery pull and clears the cache immediately.
- The very first tab load of the day (or after a cache reset) will always feel a bit slower than every load after it — that's expected, not a bug.
- **Rule for anyone extending this:** a filter or view toggle should never trigger a new server request. Load the data once per tab visit, then filter/aggregate it in the browser.

## Date & period rules

- A "week" is **Monday through Sunday**.
- The Weekly and Monthly views only ever show **complete** periods. If this week or month isn't over yet, it's left out entirely rather than shown with an artificially low number — so if a period seems to be "missing," that's why.
- Categories under Inbound/Outbound (New, Reply From Customer, Follow Up Email, etc.) are ordered to match the original Sheet report, not by volume. Any brand-new category still shows up — just sorted by volume, after the known ones.

## Adding a new tab (Case, Voice Call, Messaging Session, …)

- Each tab is a `<Tab>.html` + `<Tab>Data.js` pair — see `Email.html`/`EmailData.js` as the reference example.
- Reuse the shared look (cards, dropdown filters, tables) already defined in `Index.html` rather than introducing new styling per tab.
- **How a tab loads:** the tab's data loads the first time someone clicks into it, in a single fetch. There's a brief spinner on that first open, then it's cached for the rest of the visit. Adding tabs this way doesn't slow the initial page load. (We tried pre-loading the Email tab into the page for a zero-wait open, but it made the *whole* dashboard slower to first appear, so we backed it out — see `CLAUDE.md`.)

## Where things live

| File | What's in it |
|---|---|
| `Code.js` | Page routing (dashboard vs. release notes), the generic Sheet reader. |
| `Index.html` | Shared shell — navigation, shared styling, footer. |
| `EmailData.js` / `Email.html` | The Email tab — today's reference example for how a tab is built. |
| `ReleaseNotes.html` | The "What's New" page linked from the footer. |

## Release notes

Linked from the footer on every page. To add an entry, edit `ReleaseNotes.html` directly — there's no separate data source to update.
