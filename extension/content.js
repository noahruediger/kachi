// Save to Kachi — page script (area picker + save panel). Injected on demand only.
(() => {
  if (window.__kachiSaver) return;
  window.__kachiSaver = true;

  const host = location.hostname.replace(/^www\./, '');
  const PLATFORMS = [
    [/facebook\.com\/ads\/library/, 'meta_ad_library'], [/instagram\.com/, 'instagram'], [/facebook\.com|fb\.com/, 'facebook'],
    [/tiktok\.com/, 'tiktok'], [/linkedin\.com/, 'linkedin'], [/pinterest\./, 'pinterest'], [/youtube\.com|youtu\.be/, 'youtube'],
    [/(^|\.)x\.com|twitter\.com/, 'x'], [/snapchat\.com/, 'snapchat'], [/reddit\.com/, 'reddit']
  ];
  const platform = (PLATFORMS.find(([re]) => re.test(host + location.pathname)) || [0, 'web'])[1];

  function guessBrand() {
    const p = location.pathname.split('/').filter(Boolean);
    if (platform === 'tiktok' && p[0] && p[0].startsWith('@')) return p[0].slice(1);
    if (platform === 'instagram' && p[0] && !['p', 'reel', 'reels', 'stories', 'explore'].includes(p[0])) return p[0];
    if (platform === 'linkedin' && p[0] === 'company' && p[1]) return p[1];
    if (platform === 'web') return host.split('.').slice(-3, -1).join('.').replace(/^com\./, '') || host;
    const og = document.querySelector('meta[property="og:site_name"]');
    return platform === 'meta_ad_library' ? '' : (og && !/instagram|facebook|tiktok|linkedin|pinterest|youtube/i.test(og.content) ? og.content : '');
  }
  function guessLibraryId() {
    const m = location.search.match(/[?&]id=(\d{6,})/); if (m) return m[1];
    const t = document.body.innerText.match(/Library ID:?\s*(\d{6,})/); return t ? t[1] : '';
  }

  // ---------- area picker ----------
  function select(note) {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483646;cursor:crosshair;background:rgba(15,23,42,.25)';
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;border:2px solid #1f6feb;background:rgba(31,111,235,.12);display:none;z-index:2147483647;pointer-events:none';
    const tip = document.createElement('div');
    tip.textContent = (note ? note + ' ' : '') + 'Drag over the ad to save it · Esc to cancel';
    tip.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);background:#111;color:#fff;font:600 13px system-ui;padding:8px 14px;border-radius:999px;z-index:2147483647;pointer-events:none';
    document.documentElement.append(ov, box, tip);
    let sx, sy, rect;
    const done = () => { ov.remove(); box.remove(); tip.remove(); document.removeEventListener('keydown', esc, true); };
    const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); } };
    document.addEventListener('keydown', esc, true);
    ov.addEventListener('mousedown', e => { e.preventDefault(); sx = e.clientX; sy = e.clientY; box.style.display = 'block'; });
    ov.addEventListener('mousemove', e => {
      if (sx == null) return;
      rect = { x: Math.min(sx, e.clientX), y: Math.min(sy, e.clientY), w: Math.abs(e.clientX - sx), h: Math.abs(e.clientY - sy) };
      Object.assign(box.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
    });
    ov.addEventListener('mouseup', () => {
      done();
      if (!rect || rect.w < 20 || rect.h < 20) return;
      // wait for the overlay to disappear from the screen before capturing
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
        chrome.runtime.sendMessage({ cmd: 'capture', rect, dpr: window.devicePixelRatio || 1 }, r => {
          if (r && r.image) panel({ image: r.image }); else alert('Kachi: could not capture the screen.');
        });
      }, 60)));
    });
  }

  // ---------- save panel ----------
  function panel({ image, mediaUrl, prefill }) {
    const pf = prefill || {};
    const old = document.getElementById('kachi-save-root'); if (old) old.remove();
    const root = document.createElement('div'); root.id = 'kachi-save-root';
    root.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647';
    const sh = root.attachShadow({ mode: 'open' });
    const sel = String(window.getSelection() || '').trim().slice(0, 2000);
    const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    sh.innerHTML = `<style>
      *{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
      .p{width:340px;max-height:calc(100vh - 32px);overflow:auto;background:#fff;color:#111;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.25);padding:14px;font-size:13px}
      .h{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}.h b{font-size:15px}.x{border:0;background:none;font-size:20px;cursor:pointer;color:#666}
      img{width:100%;border-radius:10px;border:1px solid #e5e7eb;margin-bottom:10px;max-height:300px;object-fit:contain;background:#f3f4f6}
      label{display:grid;gap:4px;margin-bottom:8px;color:#555;font-size:12px}
      input,select,textarea{width:100%;border:1px solid #d1d5db;border-radius:8px;padding:7px 9px;font-size:13px;color:#111;background:#fff}
      .row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
      .go{width:100%;border:0;border-radius:10px;background:#1f6feb;color:#fff;font-weight:700;padding:10px;font-size:14px;cursor:pointer;margin-top:4px}
      .go:disabled{opacity:.6}.msg{margin-top:8px;font-size:12px}.ok{color:#15803d}.bad{color:#dc2626}
    </style>
    <div class="p"><div class="h"><b>Save to Kachi</b><button class="x" title="Close">×</button></div>
      <img src="${image}" alt="">
      ${pf.library_id ? `<div style="font-size:12px;color:#555;margin:-4px 0 8px">${[pf.ad_status, pf.days_running ? 'running ' + pf.days_running + ' days' : '', pf.cta ? 'CTA: ' + pf.cta : '', pf.versions].filter(Boolean).map(esc).join(' · ')}${pf.headline ? '<br>Headline: ' + esc(pf.headline) : ''}${pf.landing_url ? '<br>Goes to: ' + esc(pf.landing_url.slice(0, 80)) : ''}</div>` : ''}
      <label>Brand (whose ad is it?)<input id="page" value="${esc(pf.page_name || guessBrand())}" placeholder="e.g. Hydralyte"></label>
      <div class="row"><label>Platform<select id="plat">${['meta_ad_library','instagram','facebook','tiktok','linkedin','pinterest','youtube','x','snapchat','reddit','web'].map(p => `<option ${p === (pf.platform || platform) ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
        <label>Format<select id="fmt">${['Static','Video','Carousel','UGC','Story'].map(f => `<option ${f === pf.media_type ? 'selected' : ''}>${f}</option>`).join('')}</select></label></div>
      <label>Ad copy (select text on the page before saving to fill this)<textarea id="copy" rows="3">${esc(pf.ad_copy || sel)}</textarea></label>
      <label>Why it's good / notes<textarea id="notes" rows="2" placeholder="Hook, offer, angle…"></textarea></label>
      <div class="row"><label>Tags<input id="tags" placeholder="hook, kids, offer"></label>
        <label>Started running (if shown)<input id="started" placeholder="e.g. 3 Nov 2026" value="${esc(pf.started_running || '')}"></label></div>
      <label>Meta Ad Library ID (optional)<input id="lib" value="${esc(pf.library_id || guessLibraryId())}"></label>
      <button class="go" id="save">Save to Kachi</button><div class="msg" id="msg"></div></div>`;
    document.documentElement.appendChild(root);
    const $ = id => sh.getElementById(id);
    sh.querySelector('.x').onclick = () => root.remove();
    const keyClose = e => { if (e.key === 'Escape' && document.getElementById('kachi-save-root')) { root.remove(); document.removeEventListener('keydown', keyClose, true); } };
    document.addEventListener('keydown', keyClose, true);
    $('save').onclick = () => {
      $('save').disabled = true; $('msg').className = 'msg'; $('msg').textContent = 'Saving…';
      const [meta, b64] = image.split(',');
      const ad = Object.assign({}, pf, {
        brand: 'REH', platform: $('plat').value, page_name: $('page').value.trim(), media_type: $('fmt').value,
        ad_copy: $('copy').value.trim(), notes: $('notes').value.trim(), tags: $('tags').value.trim(),
        started_running: $('started').value.trim(), library_id: $('lib').value.trim(),
        source_url: pf.source_url || location.href, video_url: pf.video_url || (mediaUrl && /\.(mp4|webm)/i.test(mediaUrl) ? mediaUrl : ''),
        image_base64: b64.length > 100 ? b64 : '', image_type: (meta.match(/data:([^;]+)/) || [0, 'image/jpeg'])[1]
      });
      chrome.runtime.sendMessage({ cmd: 'save', ad }, r => {
        if (r && r.ok) { $('msg').className = 'msg ok'; $('msg').textContent = 'Saved ✓ It’s in Kachi › Ads › Competitors.'; setTimeout(() => root.remove(), 1800); }
        else { $('save').disabled = false; $('msg').className = 'msg bad'; $('msg').textContent = 'Not saved: ' + ((r && r.error) || 'no reply'); }
      });
    };
    $('page').focus();
  }

  chrome.runtime.onMessage.addListener(msg => {
    if (msg.cmd === 'select') select(msg.note);
    if (msg.cmd === 'panel') panel(msg);
  });
})();
