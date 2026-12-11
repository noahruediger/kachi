// Save to Kachi — background service worker
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'kachi-image', title: 'Save image to Kachi', contexts: ['image'] });
  chrome.contextMenus.create({ id: 'kachi-area', title: 'Save an area to Kachi (drag over the ad)', contexts: ['page', 'video', 'link', 'frame', 'selection'] });
  chrome.contextMenus.create({ id: 'kachi-screen', title: 'Save whole screen to Kachi', contexts: ['page', 'video', 'link', 'frame', 'selection'] });
  chrome.storage.sync.get(['url', 'token'], c => { if (!c.url || !c.token) chrome.runtime.openOptionsPage(); });
});

async function inject(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
}
async function send(tabId, msg) { await inject(tabId); return chrome.tabs.sendMessage(tabId, msg); }

async function blobToDataUrl(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer()); let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return 'data:' + (blob.type || 'image/jpeg') + ';base64,' + btoa(bin);
}
// Downscale + re-encode to JPEG so Drive uploads stay small
async function shrink(blob, rect, dpr) {
  const bmp = await createImageBitmap(blob);
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
  if (rect) { sx = Math.round(rect.x * dpr); sy = Math.round(rect.y * dpr); sw = Math.round(rect.w * dpr); sh = Math.round(rect.h * dpr); }
  sw = Math.max(1, Math.min(sw, bmp.width - sx)); sh = Math.max(1, Math.min(sh, bmp.height - sy));
  const scale = Math.min(1, 1600 / Math.max(sw, sh));
  const c = new OffscreenCanvas(Math.round(sw * scale), Math.round(sh * scale));
  c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return blobToDataUrl(await c.convertToBlob({ type: 'image/jpeg', quality: 0.88 }));
}
async function capture(windowId, rect, dpr) {
  const shot = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  return shrink(await (await fetch(shot)).blob(), rect, dpr || 1);
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    if (info.menuItemId === 'kachi-image') {
      let image = '';
      try { const r = await fetch(info.srcUrl, { credentials: 'include' }); if (r.ok) image = await shrink(await r.blob()); } catch (e) {}
      if (!image) { await send(tab.id, { cmd: 'select', note: "Couldn't grab that image directly — drag over the ad instead." }); return; }
      await send(tab.id, { cmd: 'panel', image, mediaUrl: info.srcUrl });
    } else if (info.menuItemId === 'kachi-area') {
      await send(tab.id, { cmd: 'select' });
    } else if (info.menuItemId === 'kachi-screen') {
      const image = await capture(tab.windowId);
      await send(tab.id, { cmd: 'panel', image });
    }
  } catch (e) { console.warn('Kachi:', e); }
});

chrome.commands.onCommand.addListener(async cmd => {
  if (cmd !== 'select-area') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) send(tab.id, { cmd: 'select' }).catch(() => {});
});

async function post(body) {
  const c = await chrome.storage.sync.get(['url', 'token']);
  if (!c.url || !c.token) return { ok: false, error: 'Open the extension options and add your Kachi web app URL and token.' };
  const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ token: c.token }, body)) });
  const text = await r.text();
  try { return JSON.parse(text); } catch (e) { return { ok: false, error: 'Unexpected reply from Apps Script (HTTP ' + r.status + ')' }; }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.cmd === 'capture') {
      return { image: await capture(sender.tab.windowId, msg.rect, msg.dpr) };
    }
    if (msg.cmd === 'popup') { // from the popup: select | screen
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (msg.what === 'screen') { const image = await capture(tab.windowId); await send(tab.id, { cmd: 'panel', image }); }
      else await send(tab.id, { cmd: 'select' });
      return { ok: true };
    }
    if (msg.cmd === 'adlib') { // from the Ad Library buttons
      const ad = Object.assign({}, msg.ad); let image = '';
      if (ad.image_src) { try { const r = await fetch(ad.image_src, { credentials: 'include' }); if (r.ok) image = await shrink(await r.blob()); } catch (e) {} }
      delete ad.image_src;
      if (msg.mode === 'edit') { await send(sender.tab.id, { cmd: 'panel', image: image || 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', prefill: ad }); return { ok: true }; }
      if (image) { const [meta, b64] = image.split(','); ad.image_base64 = b64; ad.image_type = (meta.match(/data:([^;]+)/) || [0, 'image/jpeg'])[1]; }
      ad.brand = 'REH';
      return post({ action: 'saveSwipe', ad });
    }
    if (msg.cmd === 'save' || msg.cmd === 'ping') {
      return post(msg.cmd === 'ping' ? { action: 'ping' } : { action: 'saveSwipe', ad: msg.ad });
    }
  })().then(reply, e => reply({ ok: false, error: String(e.message || e) }));
  return true;
});
