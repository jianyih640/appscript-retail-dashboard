# CONVENTIONS.md

Plain-language reference for how this dashboard behaves — for anyone reading the numbers, not just people editing code. For engineering architecture, see `CLAUDE.md`.

## Where the data comes from

`raw_email` is a BigQuery Connected Sheet (backed by the `email_agg` BigQuery data). It refreshes on its own schedule, and there's also a manual **Refresh** button on the Email tab that clears the cache and pulls the latest data on demand.

## Why it feels fast (and when it won't)

There are two layers of caching stacked on top of each other:

1. **A shared cache, up to 6 hours old.** The first person to open a tab after the cache expires pays the cost of scanning the sheet; everyone else — across the whole team — gets served that same cached result instantly, for up to 6 hours (the longest Apps Script allows). This is why the dashboard is usually snappy: most visits hit the cache, not the sheet.
2. **A per-visit cache in your browser.** Once a tab's data has loaded, your browser holds onto it for the rest of that visit. Switching filters or the Daily/Weekly/Monthly view doesn't ask the server for anything — it's just re-slicing data you already have. That's why toggling feels instant.

On top of that, the **Email tab is pre-loaded with the page itself** — its data is baked into the page before you even click the tab, so opening it is instant with no spinner at all. (The catch: because it's baked in at page-open, it won't pick up a mid-session data change until you hit **Refresh** or reload the page.)

**What this means in practice:**
- Right after someone edits the underlying Sheet data, the dashboard can lag behind for up to 6 hours — unless someone clicks **Refresh**, which forces a real BigQuery pull and clears the cache immediately.
- The very first page load of the day (or after a cache reset) will always feel a bit slower than every load after it — that's expected, not a bug.
- **Rule for anyone extending this:** a filter or view toggle should never trigger a new server request. Load the data once (or bake it into the page), then filter/aggregate it in the browser.

## Date & period rules

- A "week" is **Monday through Sunday**.
- The Weekly and Monthly views only ever show **complete** periods. If this week or month isn't over yet, it's left out entirely rather than shown with an artificially low number — so if a period seems to be "missing," that's why.
- Categories under Inbound/Outbound (New, Reply From Customer, Follow Up Email, etc.) are ordered to match the original Sheet report, not by volume. Any brand-new category still shows up — just sorted by volume, after the known ones.

## Adding a new tab (Case, Voice Call, Messaging Session, …)

- Each tab is a `<Tab>.html` + `<Tab>Data.js` pair — see `Email.html`/`EmailData.js` as the reference example.
- Reuse the shared look (cards, dropdown filters, tables) already defined in `Index.html` rather than introducing new styling per tab.
- **How fast should a new tab open?** There are two speeds, and it's a deliberate choice per tab:
  - **On click (default).** The tab's data loads the first time someone clicks into it. There's a brief spinner on that first open, then it's cached for the rest of the visit. Adding tabs this way doesn't slow the initial page load. Use this for most tabs.
  - **Instant (baked into the page).** Like the Email tab — the data is loaded with the page so there's no spinner at all. The cost is that it makes *every* page load do that tab's work, even for people who never open it. Reserve this for the one tab people open most (the landing tab). Don't do it for every tab, or the whole dashboard gets slower to first open.

## Where things live

| File | What's in it |
|---|---|
| `Code.js` | Page routing (dashboard vs. release notes), the generic Sheet reader. |
| `Index.html` | Shared shell — navigation, shared styling, footer. |
| `EmailData.js` / `Email.html` | The Email tab — today's reference example for how a tab is built. |
| `ReleaseNotes.html` | The "What's New" page linked from the footer. |

## Release notes

Linked from the footer on every page. To add an entry, edit `ReleaseNotes.html` directly — there's no separate data source to update.
