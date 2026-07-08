# appscript-dashboard-template

A starter template for building a tabbed dashboard on top of a Google Sheet, using Google Apps Script (`clasp`-managed) to serve the UI as a web app.

This repo is meant to be **duplicated** — each team/project gets its own copy, pointed at its own Google Sheet and its own Apps Script project. This copy is wired to a specific Sheet + Script pair; follow the steps below to make your own.

## What's in here

| File | Purpose |
|---|---|
| `Code.js` | Core plumbing: `doGet()` serves `Index.html`, `include()` powers `<?!= include(...) ?>`, `getData(sheetName)` is the generic sheet reader. |
| `Index.html` | Dashboard shell — header, tab bar, shared CSS (cards, filters, tables), tab-switching logic. |
| `Email.html` / `EmailData.js` | Example tab (Email volume dashboard) — copy this pair's structure when adding a new tab. |
| `appsscript.json` | Apps Script manifest (timezone, web app access settings). |
| `.clasp.json` | Points this local repo at a specific Apps Script project (`scriptId`). **This is the file you must change when duplicating.** |

See `CLAUDE.md` for a deeper architecture walkthrough (caching strategy, tab pattern, client-side performance conventions) if you're extending this with AI assistance.

## Is Apps Script the right fit? (read before you build on this)

This template is good for **internal, low-traffic dashboards where "a few seconds to load" is acceptable** and the people maintaining it aren't full-time engineers. It is not, and can't be made into, a fast consumer-grade web app. Two platform limits set a hard ceiling that no amount of caching or code optimization in this repo can remove:

- **`google.script.run` costs ~1–3 seconds per call**, fixed, regardless of how little work the call does. It's a sandboxed iframe message-passing bridge, not a normal HTTP request — there's no way to make it behave like `fetch()`.
- **`SpreadsheetApp` reads a Google Sheet cell-by-cell through the Sheets backend.** It's fine for hundreds to low thousands of rows; it does not scale like a real, indexed database.

On top of that, every page load re-renders `Index.html` server-side (`doGet()`) — there's no CDN-cached static bundle the way a React/Next.js app would have.

**Rule of thumb:**
- **Stay on Apps Script** if: the dashboard is for a small internal audience, the data fits comfortably in a Sheet (thousands, not millions, of rows), a few seconds of load time is fine, and you want zero hosting cost/infra to maintain — anyone with Sheet access can duplicate and run this without provisioning anything.
- **Move to a real backend (e.g. Cloud Run + a proper database, with a React/static frontend) instead of extending this further** if: you need sub-second loads, the data has grown past what a Sheet/`SpreadsheetApp` can serve quickly, you need real-time/streaming updates, the audience is large enough that Apps Script's shared script-cache and per-request execution limits start to bite, or you're duplicating so much custom logic into `Code.js`/`*Data.js` files that it's effectively becoming a real application anyway.

That's a rewrite, not a migration — different serving model, different data store, no more `google.script.run`/`HtmlService` — so only take it on if the speed/scale problem is a genuine business cost, not just an occasional annoyance.

## Prerequisites

- [Node.js](https://nodejs.org/) (any recent LTS)
- [`clasp`](https://github.com/google/clasp) installed globally:
  ```
  npm install -g @google/clasp
  ```
- Logged into `clasp` with a Google account that has access to your target Sheet:
  ```
  clasp login
  ```

## Making this template your own

### 1. Copy the repo

Duplicate this repository into your own repo (use GitHub's "Use this template" button if available, or clone and re-point the remote):

```
git clone <this-repo-url> my-dashboard
cd my-dashboard
rm -rf .git
git init
git remote add origin <your-new-repo-url>
```

### 2. Create your own Google Sheet + bound Apps Script project

1. Open (or create) the Google Sheet that has your data.
2. In the Sheet, go to **Extensions → Apps Script**. This creates a new Apps Script project *bound* to that Sheet.
3. In the Apps Script editor, click the gear icon (**Project Settings**) and copy the **Script ID**.

### 3. Point this repo at your new Script

Open `.clasp.json` and replace `scriptId` with the Script ID you just copied:

```json
{
  "scriptId": "PASTE_YOUR_SCRIPT_ID_HERE",
  ...
}
```

### 4. Push your code

```
clasp push --force
```

This uploads all the `.js`/`.html`/`.json` files to your new Apps Script project, overwriting the boilerplate `Code.gs`/blank files it started with.

### 5. Point the code at your data

- Update the sheet/tab name(s) referenced in the data files (e.g. `EMAIL_SHEET_NAME` in `EmailData.js`) to match your actual sheet tab names and column headers.
- Update the tab bar and panels in `Index.html` to match the sections your dashboard needs.
- Update the dashboard title in `Index.html` and `doGet()`'s `setTitle(...)` in `Code.js`.

### 6. Deploy and test

In the Apps Script editor (`clasp open`): **Deploy → Test deployments** (or **New deployment** for a stable URL) → **Web app**, then open the given URL to see your dashboard live.

## Day-to-day workflow

1. Edit files locally.
2. `clasp push --force` to sync.
3. Reload the deployed web app URL (or re-run a test deployment) to see changes.
4. Commit and push to your own repo as usual.
