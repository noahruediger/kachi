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
  'tests', 'event_notes', 'competitor_ads', 'daily_metrics', 'sponsorships'];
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
