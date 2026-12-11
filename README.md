# Kachi

The marketing app for Rehydraid. One HTML page (`index.html`), hosted on GitHub Pages, that reads and writes the **Rehydraid KACHI** Google Sheet through an Apps Script web app.

## What's live and what's still demo

Live from the sheet: creators, creator message log, ad production board (Ads › Progress), ads made in Kachi, product costs, claims, ad-name tags, settings, and the reference tabs from the old sheet (Settings › From the old sheet).

Live from Shopify once connected (below): Today (sales, orders, estimated product cost) and Site (weekly conversion funnel by country, device and QLD). Still demo: Customers, and Meta spend/purchases (needs the Meta sync).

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

## Connect Shopify

Shopify no longer gives admin-created API tokens. Kachi uses a Dev Dashboard app with the client credentials grant.

1. Go to https://dev.shopify.com/dashboard → **Create app** → name it "Kachi". The app must be in the **same Shopify organization as the Rehydraid store** (the store owner's org).
2. Set Admin API scopes `read_reports, read_products` and release the version. In the app's **Settings → Protected customer data access**, select Level 1 plus all four Level 2 fields (name, email, phone, address) — ShopifyQL reports won't run without them.
3. **Install** the app on the Rehydraid store.
4. Copy the **Client ID** and **Client secret** from the app's Settings.
5. In Apps Script → Project Settings → Script Properties, add:
   - `SHOPIFY_SHOP` = `rehydraid.myshopify.com` (the myshopify domain)
   - `SHOPIFY_CLIENT_ID` = the Client ID
   - `SHOPIFY_CLIENT_SECRET` = the Client secret
6. Pick `setupShopify` → **Run** → allow the new permissions (external requests + triggers). It syncs once and adds a daily 2am sync.
7. Redeploy: Deploy → Manage deployments → edit → New version. Kachi › Settings then shows Shopify as connected, with a **Sync now** button.

Product cost is an estimate: units sold × landed cost from the products tab, matched by product name and pack size.

## Save to Kachi (Chrome extension)

Saves ads from Instagram, Facebook, the Meta Ad Library, TikTok, LinkedIn, Pinterest, YouTube, X or any website into the `competitor_ads` tab, with the image in the "Kachi Ad Images" Drive folder. They show in Kachi › Ads › Competitors.

Install: download the `extension` folder → Chrome → `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → pick the folder. The settings page opens: paste the same web app URL and token you use in Kachi.

Use it:
- Right-click an ad image → **Save image to Kachi**.
- Toolbar button → **Select area** (or Alt+Shift+S) and drag over the ad — best for videos, carousels and Stories.
- Toolbar button → **Whole screen**.
- Select the ad's text first to fill in the ad copy automatically.
