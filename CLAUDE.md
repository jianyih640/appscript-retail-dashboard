# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Google Apps Script project, bound to a Google Sheet, that serves a tabbed HTML dashboard via `doGet()`. It is a **template**: this copy is wired to one specific Sheet/Script pair (see `.clasp.json`'s `scriptId`), and colleagues duplicate the repo to build their own dashboard against their own Sheet. See `README.md` for the duplication/setup steps.

There is no build step, package manager, or test runner — this is plain Apps Script (V8 runtime) pushed directly via `clasp`.

## Commands

- `clasp login` — one-time auth (needs to be run once per machine).
- `clasp push --force` — push local files to the Apps Script project named in `.clasp.json`. Run after every edit; there is no watch mode.
- `clasp open` — open the project in the Apps Script web editor.
- `clasp pull` — pull down changes made directly in the Apps Script web editor (to reconcile if someone edited there).

There are no automated tests. Verification is manual:
- Run `testGetData()` or `printHead(sheetName, n)` (in `EmailData.js` / `Code.js`) from the Apps Script editor's function dropdown, and check **View → Logs**.
- To see the actual dashboard, deploy a web app version (**Deploy → Test deployments** or a new deployment) and open the URL.

## Architecture

### Request flow

`doGet()` in `Code.js` renders `Index.html` as an `HtmlTemplate` (not a plain `HtmlOutput`) — this is what makes the `<?!= include('Name') ?>` templating tag in `Index.html` actually evaluate server-side. `include()` (also in `Code.js`) is the function that tag calls; it inlines another `.html` file's content. Without both pieces, `<?!= ... ?>` is just inert text.

### Tab pattern

`Index.html` is the shell: header, tab bar, shared CSS design system (`.card`, `.filters`/`.filter-select`, `.dtable`, `.view-toggle`, etc.), and `switchTab()` which toggles `.active` on the tab button and the matching `#panel-<name>` div. There's no router or framework — tabs are just divs shown/hidden by class.

Each dashboard tab follows a two-file split:
- **`<Tab>.html`** (e.g. `Email.html`) — the tab's markup + its own `<script>` block, included into `Index.html` via `<?!= include('Email') ?>`.
- **`<Tab>Data.js`** (e.g. `EmailData.js`) — that tab's server-side functions, called from the tab's script via `google.script.run`.

(Named `EmailData.js` rather than `Email.js` because Apps Script requires unique base names across *all* files regardless of extension — `Email.html` already claims "Email".)

Tabs lazy-load: `switchTab()` calls `<tab>Load()` (e.g. `emailLoad()`) if that function exists, only when the tab is first clicked. Each tab's load function guards against re-fetching on repeat clicks with a `window.__<tab>FiltersLoaded`-style flag.

To add a new tab: add a button + `<?!= include(...) ?>` panel in `Index.html`'s tab bar/panel list, create `<Tab>.html` + `<Tab>Data.js`, and wire a `switchTab()` hook for the new tab's load function.

### Sheet access

`getData(sheetName)` in `Code.js` is the one place that reads a sheet: it returns the sheet's rows as an array of objects keyed by the header row, and drops any row that's an exact duplicate of the header row (a stray-header-row bug found in `raw_email`, but the filter is generic since duplicate header rows are a common Sheets export artifact). All tab-specific data functions should go through this rather than calling `SpreadsheetApp` directly.

The script is bound (`SpreadsheetApp.getActiveSpreadsheet()`), not `openById` — this only works correctly because the Apps Script project is attached to the Sheet as a container-bound script.

### Caching

`withCache(cacheKey, ttlSeconds, compute)` in `EmailData.js` wraps `CacheService.getScriptCache()`. Important characteristics carried forward for any new cached function:
- The cache is **shared across every user** of the deployed web app (script-level, not per-user/per-document) — one user's request can warm the cache for everyone else.
- **6 hours (21600s) is the hard max TTL** Apps Script allows; it's already maxed out for the email data because the underlying BigQuery→Sheet export only refreshes once a day.
- **Bump the cache key (e.g. add/increment a `:v2` suffix) whenever a cached function's return shape changes.** Otherwise a stale cached payload in the old shape gets served and silently breaks client code expecting new fields (this happened once with `getEmailFilterOptions()`'s `rolesByDepartment` addition).
- **Cached values are gzip+base64 compressed** (`zip_`/`unzip_`). `CacheService` caps a value at ~100KB per key; as the sheet grew, an uncompressed payload crossed that and `cache.put()` threw `Argument too large: value`, breaking the whole request. Compression (JSON shrinks ~5–10×) buys headroom. Reads try to un-gzip and fall back to recompute on any failure (so old uncompressed entries self-heal), and a failed `put` is swallowed — the computed result is served **uncached** rather than throwing. If a payload is ever too big even compressed, that's the signal to aggregate server-side instead of shipping row-level data to the client.

### Client-side performance pattern

`google.script.run` has real inherent latency (roughly 1–3s per call, from Apps Script's sandboxed iframe bridge) — it is not comparable to a normal fetch. The established pattern (see `Email.html`) to keep filter/view toggles feeling instant:
1. Fetch the needed raw/aggregated data **once** per tab activation.
2. Cache it in a plain JS variable in the page.
3. Do all subsequent filtering/aggregation for dropdown or view-toggle changes in browser JS, with **zero** further `google.script.run` calls.

Follow this for any new interactive tab rather than re-querying the server on every UI change.

**Fire a tab's initial fetches concurrently, and bundle calls that would otherwise re-read the same sheet.** Separate `google.script.run` calls each run as their own *parallel* server execution, so N concurrent calls finish in roughly the time of the slowest one — the Email tab fires filter options, yesterday stats, and the breakdown bundle at once in `emailLoad()`. But calls that all reads the *same* sheet should still be one function: `getEmailBreakdownBundle()` computes daily/weekly/monthly from a single `getEmailData()` read, because the sheet read dominates the cost of each computation — three parallel calls each re-reading the sheet were finishing at visibly different times (daily/weekly/monthly popping in one at a time) for no benefit, since the aggregation itself is cheap. The rule: bundle work that shares a read; run independent reads/computations concurrently. Do NOT bundle *everything* into one server function (that was tried — it serializes unrelated work into one execution and was measurably slower). Also rejected: computing tab data inside `doGet()` and injecting it into the page — it blocks first paint of the whole dashboard on one tab's computation.

### Email tab specifics

`EMAIL_SHEET_NAME = 'raw_email'` in `EmailData.js`. Columns consumed: `email_date`, `email_type`, `email_category`, `email_count`, `department`, `email_sender_role`. The Department and Email Sender Role filters are dependent (`getEmailFilterOptions()` returns `rolesByDepartment` so the role dropdown narrows to the selected department).

The breakdown table (`getEmailBreakdownBundle(periods)`) returns `{ daily, weekly, monthly }` from one sheet read, through shared bucketing/aggregation (`buildDailyBuckets`/`buildWeeklyBuckets`/`buildMonthlyBuckets` + `aggregateEmailBreakdown`, the last taking the sheet rows as a parameter so it's reusable across all three granularities without re-reading). Weeks are Monday–Sunday; both weekly and monthly bucketing **skip a partial current period** — if yesterday isn't the last day of the week/month, that in-progress period is excluded and the most recent *complete* period is used instead. Types/categories in the table are discovered from the data, not hardcoded, so new values in the sheet appear automatically.

**Per-row date keys use plain `Date` getters (`dayKeyOf`/`monthKeyOf`), not `Utilities.formatDate`.** `Utilities.formatDate` costs meaningfully more per call than a native `Date` getter, and at one call per sheet row across thousands of rows that was the dominant cost of the breakdown/stats computations. Apps Script's V8 runtime runs in the project's `appsscript.json` timezone, so `date.getFullYear()`/`getMonth()`/`getDate()` already produce the right values without passing a timezone — no behavior change, just faster. Still use `Utilities.formatDate` for bucket *labels* (a handful of calls, not per-row) and anywhere a real timezone conversion is needed.
