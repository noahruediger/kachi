/**
 * Kachi API (Google Sheet version)
 * Paste into Extensions > Apps Script on the "Rehydraid KACHI" sheet.
 * Setup: run setup() once, then Deploy > New deployment > Web app
 *   Execute as: Me   |   Who has access: Anyone
 * The secret token lives in Script Properties, never in the sheet.
 */

const IMAGE_FOLDER_NAME = 'Kachi Ad Images';
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function setup() {
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('KACHI_TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('KACHI_TOKEN', token);
  }
  getImageFolder_();
  Logger.log('Your Kachi token (paste into Kachi > Settings > Connect, and the Chrome extension): ' + token);
}

function doGet() {
  return json_({ ok: true, app: 'kachi', message: 'Kachi API is running. Use POST.' });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'bad_json' });
  }
  const token = PropertiesService.getScriptProperties().getProperty('KACHI_TOKEN');
  if (!token || body.token !== token) return json_({ ok: false, error: 'unauthorised' });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    switch (body.action) {
      case 'ping': return json_({ ok: true });
      case 'saveCompetitorAd': return json_(saveCompetitorAd_(body.ad || {}));
      case 'saveCreative': return json_(saveCreative_(body.creative || {}));
      case 'load': return json_(load_(body.brand || 'REH'));
      case 'saveSwipe': return json_(saveSwipe_(body.ad || {}));
      case 'syncShopify': return json_(syncShopify());
      case 'shopifyStatus': return json_(shopifyStatus_());
      case 'replaceBrandRows': return json_(replaceBrandRows_(body.tab, body.brand || 'REH', body.rows || [], !!body.allowEmpty));
      default: return json_({ ok: false, error: 'unknown_action' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function saveCompetitorAd_(ad) {
  const brand = String(ad.brand || '').toUpperCase();
  if (brand !== 'REH' && brand !== 'SOR') return { ok: false, error: 'brand must be REH or SOR' };
  const libraryId = String(ad.library_id || '').replace(/\D/g, '');
  if (!libraryId) return { ok: false, error: 'missing library_id' };

  const sheet = SpreadsheetApp.getActive().getSheetByName('competitor_ads');
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const col = name => headers.indexOf(name);

  // Skip duplicates (same brand + library id)
  const last = sheet.getLastRow();
  if (last > 1) {
    const rows = sheet.getRange(2, 1, last - 1, headers.length).getValues();
    const dup = rows.find(r => String(r[col('library_id')]) === libraryId && r[col('brand')] === brand);
    if (dup) return { ok: true, duplicate: true, id: dup[col('id')] };
  }

  let imageUrl = '';
  if (ad.image_base64) {
    const bytes = Utilities.base64Decode(ad.image_base64);
    if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, error: 'image too large' };
    const type = /^image\/(png|jpeg|webp|gif)$/.test(ad.image_type) ? ad.image_type : 'image/jpeg';
    const ext = type.split('/')[1].replace('jpeg', 'jpg');
    const blob = Utilities.newBlob(bytes, type, brand + '_' + libraryId + '.' + ext);
    const file = getImageFolder_().createFile(blob);
    imageUrl = 'https://drive.google.com/uc?export=view&id=' + file.getId();
  }

  const id = 'ca_' + Utilities.getUuid().slice(0, 8);
  const now = Utilities.formatDate(new Date(), 'Australia/Brisbane', "yyyy-MM-dd'T'HH:mm:ss");
  const clean = v => String(v == null ? '' : v).slice(0, 5000).replace(/^[=+\-@]/, "'$&");
  const values = {
    id: id,
    brand: brand,
    library_id: "'" + libraryId,
    page_name: clean(ad.page_name),
    ad_copy: clean(ad.ad_copy),
    media_type: clean(ad.media_type),
    image_url: imageUrl,
    video_url: clean(ad.video_url),
    started_running: clean(ad.started_running),
    ad_library_url: 'https://www.facebook.com/ads/library/?id=' + libraryId,
    saved_at: now,
    tags: clean(ad.tags),
    notes: clean(ad.notes)
  };
  sheet.appendRow(headers.map(h => values[h] !== undefined ? values[h] : ''));
  return { ok: true, id: id, image_url: imageUrl };
}

/**
 * Saves an ad made in Kachi's Ad maker: PNG -> Drive "Kachi Ad Creatives/<BRAND>",
 * plus a row in the ads tab with status "Not tested". The Meta sync later matches
 * the row by name and fills in spend/purchases.
 */
function saveCreative_(cr) {
  const brand = String(cr.brand || '').toUpperCase();
  if (brand !== 'REH' && brand !== 'SOR') return { ok: false, error: 'brand must be REH or SOR' };
  const name = String(cr.name || '').trim();
  if (!/^(REH|SOR)_(TOF|MOF|BOF)_[A-Z0-9]+_[A-Z0-9]+_[A-Z0-9]+_[A-Z]+_\d{6}_[A-Z0-9]+_V\d+$/.test(name)) return { ok: false, error: 'name does not follow the convention' };
  if (!cr.image_base64) return { ok: false, error: 'missing image' };
  const bytes = Utilities.base64Decode(cr.image_base64);
  if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, error: 'image too large' };
  const size = /^\d{3,4}x\d{3,4}$/.test(cr.size || '') ? '_' + cr.size : '';
  const file = getCreativeFolder_(brand).createFile(Utilities.newBlob(bytes, 'image/png', name + size + '.png'));

  const sheet = SpreadsheetApp.getActive().getSheetByName('ads');
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const p = name.split('_');
  const now = Utilities.formatDate(new Date(), 'Australia/Brisbane', "yyyy-MM-dd'T'HH:mm:ss");
  const values = {
    id: 'ad_' + Utilities.getUuid().slice(0, 8), brand: brand, name: name,
    funnel_stage: p[1], product: p[2], angle: p[3], persona: p[4], format: p[5],
    creator: p[7], version: p[8].slice(1), status: 'Not tested',
    source: String(cr.source || 'Claude ad maker').slice(0, 100),
    creative_url: file.getUrl(), made_at: now
  };
  sheet.appendRow(headers.map(h => values[h] !== undefined ? values[h] : ''));
  return { ok: true, id: values.id, creative_url: values.creative_url };
}

function getCreativeFolder_(brand) {
  const props = PropertiesService.getScriptProperties();
  const key = 'CREATIVE_FOLDER_' + brand;
  const saved = props.getProperty(key);
  if (saved) { try { return DriveApp.getFolderById(saved); } catch (e) {} }
  let parentId = props.getProperty('CREATIVE_ROOT_ID'), parent;
  try { parent = parentId && DriveApp.getFolderById(parentId); } catch (e) {}
  if (!parent) { parent = homeFolder_().createFolder('Kachi Ad Creatives'); props.setProperty('CREATIVE_ROOT_ID', parent.getId()); }
  const folder = parent.createFolder(brand === 'REH' ? 'Rehydraid' : 'Sorted');
  props.setProperty(key, folder.getId());
  return folder;
}

function getImageFolder_() {
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty('IMAGE_FOLDER_ID');
  if (saved) {
    try { return DriveApp.getFolderById(saved); } catch (e) {}
  }
  const folder = homeFolder_().createFolder(IMAGE_FOLDER_NAME);
  props.setProperty('IMAGE_FOLDER_ID', folder.getId());
  return folder;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- App data: load + save ---------- */

// Tabs the app reads. The grey tabs moved from the old sheet are read-only for the app.
const READ_TABS = ['settings', 'products', 'ads', 'creators', 'creator_log', 'ad_jobs', 'tags', 'claims',
  'tests', 'event_notes', 'competitor_ads', 'daily_metrics', 'sponsorships', 'site_weekly'];
const REF_TABS = ['competitor_research', 'event_ideas', 'ad_ideas', 'web_mentions'];
// Tabs the app may rewrite (only the rows for one brand).
const WRITE_TABS = ['settings', 'products', 'ads', 'creators', 'creator_log', 'ad_jobs', 'tags', 'claims', 'tests', 'event_notes', 'sponsorships'];

function homeFolder_() {
  const parents = DriveApp.getFileById(SpreadsheetApp.getActive().getId()).getParents();
  return parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
}

function readTab_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh || sh.getLastRow() < 1) return { headers: [], rows: [] };
  const vals = sh.getDataRange().getDisplayValues();
  const headers = vals.shift().map(String);
  const rows = vals.filter(r => r.some(v => v !== '')).map(r => {
    const o = {}; headers.forEach((h, i) => { if (h) o[h] = r[i]; }); return o;
  });
  return { headers: headers, rows: rows };
}

function load_(brand) {
  const out = {}, heads = {};
  READ_TABS.forEach(t => {
    const d = readTab_(t); heads[t] = d.headers.filter(String);
    out[t] = d.rows.filter(r => !('brand' in r) || r.brand === brand || r.brand === 'ALL');
  });
  const ref = {};
  REF_TABS.forEach(t => { const d = readTab_(t); ref[t] = { headers: d.headers, rows: d.rows }; });
  return { ok: true, brand: brand, tabs: out, headers: heads, ref: ref, sheet_url: SpreadsheetApp.getActive().getUrl(),
    loaded_at: Utilities.formatDate(new Date(), 'Australia/Brisbane', "yyyy-MM-dd'T'HH:mm:ss") };
}

// Replaces every row of `brand` in `tab` with `rows`. Other brands' rows and
// columns the app doesn't know about are kept. Refuses to wipe a tab by accident.
function replaceBrandRows_(tab, brand, rows, allowEmpty) {
  if (WRITE_TABS.indexOf(tab) < 0) return { ok: false, error: 'tab not writable: ' + tab };
  if (!/^[A-Z]{3}$/.test(brand)) return { ok: false, error: 'bad brand' };
  if (!Array.isArray(rows) || rows.length > 5000) return { ok: false, error: 'bad rows' };
  const sh = SpreadsheetApp.getActive().getSheetByName(tab);
  if (!sh) return { ok: false, error: 'missing tab ' + tab };
  const lastCol = sh.getLastColumn();
  const all = sh.getDataRange().getValues();
  const headers = all.shift().map(String);
  const bi = headers.indexOf('brand'), ii = headers.indexOf('id');
  const mine = all.filter(r => r[bi] === brand);
  if (!rows.length && mine.length > 3 && !allowEmpty) return { ok: false, error: 'refusing to clear ' + tab };
  // Keep values in columns the app didn't send (e.g. meta numbers) by matching on id.
  const oldById = {};
  if (ii >= 0) mine.forEach(r => { oldById[r[ii]] = r; });
  const clean = v => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number' || typeof v === 'boolean') return v;
    return String(v).slice(0, 20000).replace(/^[=+\-@]/, "'$&");
  };
  const fresh = rows.map(o => {
    const old = ii >= 0 ? oldById[o.id] : null;
    return headers.map((h, i) => (h in o) ? clean(o[h]) : (h === 'brand' ? brand : (old ? old[i] : '')));
  });
  const keep = all.filter(r => r[bi] !== brand && r.some(v => v !== ''));
  const out = keep.concat(fresh);
  if (all.length) sh.getRange(2, 1, all.length, lastCol).clearContent();
  if (out.length) sh.getRange(2, 1, out.length, headers.length).setNumberFormat('@').setValues(out);
  logSync_(brand, 'app:' + tab, fresh.length, 'ok', '');
  return { ok: true, tab: tab, rows: fresh.length };
}

function logSync_(brand, source, rows, status, error) {
  const sh = SpreadsheetApp.getActive().getSheetByName('sync_log');
  if (!sh) return;
  const now = Utilities.formatDate(new Date(), 'Australia/Brisbane', "yyyy-MM-dd'T'HH:mm:ss");
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const v = { id: 'sl_' + Utilities.getUuid().slice(0, 8), brand: brand, source: source, started_at: now, finished_at: now, rows: rows, status: status, error: error };
  sh.appendRow(headers.map(h => v[h] !== undefined ? v[h] : ''));
}

/* ---------- Swipe file: save an ad from any site (Chrome extension) ---------- */
function saveSwipe_(ad) {
  const brand = String(ad.brand || 'REH').toUpperCase();
  if (!/^[A-Z]{3}$/.test(brand)) return { ok: false, error: 'bad brand' };
  const sheet = SpreadsheetApp.getActive().getSheetByName('competitor_ads');
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const clean = v => String(v == null ? '' : v).slice(0, 5000).replace(/^[=+\-@]/, "'$&");
  const libraryId = String(ad.library_id || '').replace(/\D/g, '');
  if (libraryId && sheet.getLastRow() > 1) { // same Ad Library ad already saved?
    const li = headers.indexOf('library_id'), bi = headers.indexOf('brand'), ii = headers.indexOf('id');
    const dup = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues().find(r => String(r[li]).replace(/\D/g, '') === libraryId && r[bi] === brand);
    if (dup) return { ok: true, duplicate: true, id: dup[ii] };
  }
  let imageUrl = '';
  if (ad.image_base64) {
    const bytes = Utilities.base64Decode(ad.image_base64);
    if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, error: 'image too large' };
    const type = /^image\/(png|jpeg|webp|gif)$/.test(ad.image_type) ? ad.image_type : 'image/jpeg';
    const name = [brand, String(ad.platform || 'web'), String(ad.page_name || 'ad').replace(/[^\w-]+/g, '-').slice(0, 40),
      Utilities.formatDate(new Date(), 'Australia/Brisbane', 'yyMMdd-HHmmss')].join('_') + '.' + type.split('/')[1].replace('jpeg', 'jpg');
    const file = getImageFolder_().createFile(Utilities.newBlob(bytes, type, name));
    imageUrl = 'https://drive.google.com/file/d/' + file.getId() + '/view';
  }
  const now = Utilities.formatDate(new Date(), 'Australia/Brisbane', "yyyy-MM-dd'T'HH:mm:ss");
  const v = {
    id: 'ca_' + Utilities.getUuid().slice(0, 8), brand: brand, library_id: libraryId ? "'" + libraryId : '',
    page_name: clean(ad.page_name), brand_name: clean(ad.page_name), ad_copy: clean(ad.ad_copy), media_type: clean(ad.media_type),
    image_url: imageUrl, video_url: clean(ad.video_url), started_running: clean(ad.started_running),
    ad_library_url: libraryId ? 'https://www.facebook.com/ads/library/?id=' + libraryId : '',
    saved_at: now, tags: clean(ad.tags), notes: clean(ad.notes), platform: clean(ad.platform), source_url: clean(ad.source_url)
  };
  ['headline', 'cta', 'landing_url', 'page_url', 'ad_status', 'versions', 'carousel_count', 'days_running', 'total_active'].forEach(k => { v[k] = clean(ad[k]); });
  sheet.appendRow(headers.map(h => v[h] !== undefined ? v[h] : ''));
  return { ok: true, id: v.id, image_url: imageUrl };
}

/* ---------- Shopify sync (Dev Dashboard app, client credentials grant) ----------
   Script Properties (Project Settings > Script Properties), typed in by you, never in the sheet:
     SHOPIFY_SHOP           e.g. rehydraid.myshopify.com
     SHOPIFY_CLIENT_ID      from the Dev Dashboard app
     SHOPIFY_CLIENT_SECRET  from the Dev Dashboard app
   App scopes needed: read_reports (ShopifyQL), read_orders, read_products.
   Run setupShopify() once: it tests the connection, syncs, and adds a 2am daily trigger. */
const SHOPIFY_API = '2026-10';

function shopifyToken_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('SHOPIFY_TOKEN'); if (hit) return hit;
  const p = PropertiesService.getScriptProperties();
  const t_ = k => String(p.getProperty(k) || '').trim(); const shop = t_('SHOPIFY_SHOP'), id = t_('SHOPIFY_CLIENT_ID'), secret = t_('SHOPIFY_CLIENT_SECRET');
  if (id === secret) throw new Error('SHOPIFY_CLIENT_SECRET is the same as the Client ID — paste the Client secret instead');
  if (!shop || !id || !secret) throw new Error('Shopify not set up: add SHOPIFY_SHOP, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in Script Properties');
  const r = UrlFetchApp.fetch('https://' + shop + '/admin/oauth/access_token', {
    method: 'post', payload: { grant_type: 'client_credentials', client_id: id, client_secret: secret }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('Shopify token request failed (' + r.getResponseCode() + '): ' + r.getContentText().slice(0, 200));
  const j = JSON.parse(r.getContentText());
  const ttl = Math.max(300, Math.min(21600, (Number(j.expires_in) || 86399) - 600));
  cache.put('SHOPIFY_TOKEN', j.access_token, ttl);
  return j.access_token;
}

function shopifyQL_(q) {
  const shop = PropertiesService.getScriptProperties().getProperty('SHOPIFY_SHOP');
  const r = UrlFetchApp.fetch('https://' + shop + '/admin/api/' + SHOPIFY_API + '/graphql.json', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'X-Shopify-Access-Token': shopifyToken_() },
    payload: JSON.stringify({ query: 'query($q:String!){ shopifyqlQuery(query:$q){ tableData{ rows } parseErrors } }', variables: { q: q } })
  });
  const j = JSON.parse(r.getContentText());
  if (j.errors) throw new Error('Shopify: ' + JSON.stringify(j.errors).slice(0, 300));
  const d = j.data.shopifyqlQuery;
  if (d.parseErrors && d.parseErrors.length) throw new Error('ShopifyQL: ' + JSON.stringify(d.parseErrors).slice(0, 300));
  return d.tableData.rows || [];
}

// Estimated landed cost of one Shopify line item, from the products tab.
function unitCost_(title, variant, costs) {
  const t = (title + ' ' + variant).toLowerCase();
  const c = k => { const row = costs.find(r => r.name.toLowerCase().indexOf(k) >= 0); return row ? Number(row.cost) || 0 : 0; };
  let each, count = 1;
  const m = String(variant).match(/(\d+)\s*x/i) || String(title).match(/x\s*(\d+)\b/i);
  if (m) count = Number(m[1]);
  if (/variety/.test(t)) return c('variety') || 3 * c('40 pack');
  if (/tablet/.test(t)) each = /10 pack|10-tab|tube/.test(t) ? c('10-tab') : c('40 pack');
  else if (/jelly/.test(t)) each = c('jelly');
  else if (/slush/.test(t)) each = c('slush');
  else if (/1l|1 litre/.test(t)) each = c('1l');
  else if (/250ml|pouch/.test(t)) each = c('250ml');
  else return 0;
  return each * count;
}

function syncShopify() {
  const started = new Date();
  try {
    const now = Utilities.formatDate(new Date(), 'Australia/Brisbane', "yyyy-MM-dd'T'HH:mm:ss");
    const costs = readTab_('products').rows.filter(r => r.brand === 'REH').map(r => ({ name: r.name, cost: r.landed_cost }));
    // 1) daily sales + estimated product cost + sessions, last 120 days
    const sales = shopifyQL_('FROM sales SHOW orders, net_sales, shipping_charges GROUP BY day SINCE -120d UNTIL today');
    const lines = shopifyQL_('FROM sales SHOW net_items_sold GROUP BY day, product_title, product_variant_title SINCE -120d UNTIL today');
    const sess = shopifyQL_('FROM sessions SHOW sessions GROUP BY day SINCE -120d UNTIL today');
    const cog = {}, ses = {};
    lines.forEach(r => { if (!r.product_title) return; cog[r.day] = (cog[r.day] || 0) + Number(r.net_items_sold || 0) * unitCost_(r.product_title, r.product_variant_title || '', costs); });
    sess.forEach(r => { ses[r.day] = Number(r.sessions || 0); });
    const daily = sales.map(r => ({ id: 'dm_REH_' + r.day + '_shopify', brand: 'REH', date: r.day, channel: 'shopify',
      orders: Number(r.orders || 0), revenue: Number(r.net_sales || 0), product_cost: Math.round((cog[r.day] || 0) * 100) / 100,
      shipping: Number(r.shipping_charges || 0), fees: '', ad_spend: '', sessions: ses[r.day] || 0, synced_at: now }));
    writeRows_('daily_metrics', daily, r => r.brand === 'REH' && r.channel === 'shopify');
    // 2) weekly site funnel by country + device, with QLD share and AOV, last 52 weeks
    const fun = shopifyQL_('FROM sessions SHOW sessions, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout GROUP BY week, session_country, session_device_type SINCE -52w UNTIL today');
    const reg = shopifyQL_("FROM sessions SHOW sessions GROUP BY week, session_region WHERE session_country = 'Australia' SINCE -52w UNTIL today");
    const wk = shopifyQL_('FROM sales SHOW orders, net_sales GROUP BY week SINCE -52w UNTIL today');
    const qld = {}, au = {}, aov = {};
    reg.forEach(r => { au[r.week] = (au[r.week] || 0) + Number(r.sessions || 0); if (r.session_region === 'Queensland') qld[r.week] = Number(r.sessions || 0); });
    wk.forEach(r => { aov[r.week] = Number(r.orders) ? Number(r.net_sales) / Number(r.orders) : 0; });
    const agg = {};
    fun.forEach(r => {
      const c = r.session_country === 'Australia' ? 'AU' : 'intl', d = r.session_device_type === 'desktop' ? 'desktop' : 'mobile', k = r.week + '|' + c + '|' + d;
      const a = agg[k] = agg[k] || { week: r.week, country: c, device: d, sessions: 0, atc_sessions: 0, checkout_sessions: 0, orders: 0 };
      a.sessions += Number(r.sessions || 0); a.atc_sessions += Number(r.sessions_with_cart_additions || 0);
      a.checkout_sessions += Number(r.sessions_that_reached_checkout || 0); a.orders += Number(r.sessions_that_completed_checkout || 0);
    });
    const weekly = Object.keys(agg).map(k => { const a = agg[k]; return Object.assign(a, { id: 'sw_REH_' + k.replace(/\|/g, '_'), brand: 'REH',
      revenue: Math.round(a.orders * (aov[a.week] || 0) * 100) / 100, qld_share: a.country === 'AU' && au[a.week] ? Math.round((qld[a.week] || 0) / au[a.week] * 1000) / 1000 : 0, synced_at: now }); });
    writeRows_('site_weekly', weekly, r => r.brand === 'REH');
    logSync_('REH', 'shopify', daily.length + weekly.length, 'ok', '');
    PropertiesService.getScriptProperties().setProperty('SHOPIFY_LAST_SYNC', now);
    return { ok: true, days: daily.length, weeks: weekly.length, synced_at: now };
  } catch (e) {
    logSync_('REH', 'shopify', 0, 'error', String(e.message || e));
    return { ok: false, error: String(e.message || e) };
  }
}

function shopifyStatus_() {
  const p = PropertiesService.getScriptProperties();
  return { ok: true, configured: !!(p.getProperty('SHOPIFY_SHOP') && p.getProperty('SHOPIFY_CLIENT_ID') && p.getProperty('SHOPIFY_CLIENT_SECRET')),
    shop: p.getProperty('SHOPIFY_SHOP') || '', last_sync: p.getProperty('SHOPIFY_LAST_SYNC') || '' };
}

// Replace the rows matching `match` with `rows` (by header name). Keeps everything else.
function writeRows_(tab, rows, match) {
  const sh = SpreadsheetApp.getActive().getSheetByName(tab);
  const all = sh.getDataRange().getValues(); const headers = all.shift().map(String);
  const keep = all.filter(r => r.some(v => v !== '') && !match(Object.fromEntries(headers.map((h, i) => [h, r[i]]))));
  const out = keep.concat(rows.map(o => headers.map(h => o[h] === undefined ? '' : o[h])));
  if (all.length) sh.getRange(2, 1, all.length, headers.length).clearContent();
  if (out.length) sh.getRange(2, 1, out.length, headers.length).setNumberFormat('@').setValues(out.map(r => r.map(v => v instanceof Date ? Utilities.formatDate(v, 'Australia/Brisbane', 'yyyy-MM-dd') : String(v))));
}

function setupShopify() {
  CacheService.getScriptCache().remove('SHOPIFY_TOKEN'); // always start with a fresh token
  const res = syncShopify();
  Logger.log(JSON.stringify(res));
  if (!res.ok) return;
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'syncShopify').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncShopify').timeBased().atHour(2).everyDays(1).inTimezone('Australia/Brisbane').create();
  Logger.log('Daily 2am Shopify sync added.');
}

// Checks the Shopify Script Properties without printing them.
function shopifyCheck() {
  const p = PropertiesService.getScriptProperties();
  ['SHOPIFY_SHOP', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET'].forEach(k => { const v = p.getProperty(k); Logger.log(k + ': ' + (v == null ? 'MISSING' : 'length ' + v.length)); });
  Logger.log(String(p.getProperty('SHOPIFY_CLIENT_ID')).trim() === String(p.getProperty('SHOPIFY_CLIENT_SECRET')).trim() ? 'The secret is the same as the Client ID' : 'Secret differs from Client ID');
}
