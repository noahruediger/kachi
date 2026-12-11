# Kachi

The marketing app for Rehydraid. One HTML page (`index.html`), hosted on GitHub Pages, that reads and writes the **Rehydraid KACHI** Google Sheet through an Apps Script web app.

## What's live and what's still demo

Live from the sheet: creators, creator message log, ad production board (Ads › Progress), ads made in Kachi, product costs, claims, ad-name tags, settings, and the reference tabs from the old sheet (Settings › From the old sheet).

Still demo numbers: Today, Site, Customers, and Meta spend/purchases on ads. They switch to real numbers once the Shopify and Meta syncs are built (see the Building Kachi tab).

## Setup (once)

1. Open the Rehydraid KACHI sheet → **Extensions → Apps Script**.
2. Replace `Code.gs` with `apps-script/Code.gs` from this repo. In Project Settings tick "Show appsscript.json" and paste `apps-script/appsscript.json`.
3. Pick `setup` in the function menu → **Run** → allow access. Open **Execution log** and copy the token.
4. **Deploy → New deployment → Web app.** Execute as: Me. Who has access: Anyone. Copy the URL ending in `/exec`.
5. Open the app → **Settings → Google Sheet connection** → paste the URL and token → Connect. Do this once on each device.

After changing `Code.gs`: Deploy → Manage deployments → edit → Version: New version. The URL stays the same.

## How saving works

Every change goes into the sync queue (top-right pill). The app rewrites that tab's REH rows in the sheet. Columns the app doesn't know about are kept by row id. The script refuses to empty a tab with more than 3 rows by accident.

## Security

- The token lives in Apps Script's Script Properties and in each device's browser storage — never in the sheet or this repo.
- Anyone without the token gets `unauthorised`.
- To rotate it: delete `KACHI_TOKEN` in Project Settings → Script Properties, run `setup` again, reconnect each device.
