// Save to Kachi — adds a "Save to Kachi" button to every ad card in the Meta Ad Library,
// and saves the ad's details along with its image.
(() => {
  if (window.__kachiAdLib) return;
  window.__kachiAdLib = true;

  const CTAS = ['Learn more', 'Shop now', 'Sign up', 'Order now', 'Get offer', 'Buy now', 'Download', 'Book now', 'Contact us', 'Subscribe',
    'Apply now', 'Watch more', 'Send message', 'See menu', 'Get quote', 'Send WhatsApp message', 'Install now', 'Get directions', 'Call now',
    'Donate now', 'Play game', 'Listen now', 'Request time', 'See more', 'Get showtimes', 'Use app', 'Open link', 'Get started', 'Save'];
  const isCta = s => CTAS.some(c => c.toLowerCase() === String(s).trim().toLowerCase());
  const libCount = el => (el.innerText.match(/Library ID/g) || []).length;

  function cardOf(libEl) {
    let c = libEl;
    while (c.parentElement && c.parentElement !== document.body && libCount(c.parentElement) === 1) c = c.parentElement;
    return c;
  }

  function landing(href) {
    try { const u = new URL(href); if (/l\.facebook\.com$/.test(u.hostname) && u.searchParams.get('u')) return clean(u.searchParams.get('u')); return clean(href); }
    catch (e) { return href; }
  }
  function clean(url) { try { const u = new URL(url); ['fbclid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id'].forEach(k => u.searchParams.delete(k)); return u.toString(); } catch (e) { return url; } }

  function extract(card) {
    const text = card.innerText.replace(/​/g, '');
    const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
    const lib = (text.match(/Library ID:\s*(\d+)/) || [])[1] || '';
    const started = (text.match(/Started running on ([^\n]+?)(?:\s·|\n|$)/) || [])[1] || '';
    const ran = (text.match(/·\s*Total active time\s*([^\n]+)/) || [])[1] || '';
    const status = lines.includes('Active') ? 'Active' : lines.includes('Inactive') ? 'Inactive' : '';
    const versions = /multiple versions/i.test(text);
    const imgs = [...card.querySelectorAll('img')];
    const logo = imgs.find(i => i.alt && i.width <= 80);
    const media = imgs.filter(i => i !== logo && (i.naturalWidth || i.width) > 120);
    const video = card.querySelector('video');
    const pageName = (logo && logo.alt) || lines[lines.indexOf('See ad details') + 1] || '';
    const links = [...card.querySelectorAll('a[href]')].map(a => a.href);
    const pageUrl = links.find(h => /^https:\/\/www\.facebook\.com\/[^/?]+\/?$/.test(h) || /facebook\.com\/(profile\.php|\d+\/?$)/.test(h)) || '';
    const out = links.filter(h => /l\.facebook\.com\/l\.php/.test(h) || !/facebook\.com/.test(h));
    const sIdx = lines.indexOf('Sponsored');
    let body = sIdx >= 0 ? lines.slice(sIdx + 1) : [];
    body = body.filter(l => !/^\d+:\d+ \/ \d+:\d+$/.test(l));
    let cta = '';
    if (body.length && isCta(body[body.length - 1])) cta = body.pop();
    // On link ads the last lines (under the image) are the domain, headline and description
    const domainIdx = body.findIndex(l => /^[A-Z0-9.-]+\.[A-Z]{2,}$/.test(l));
    let headline = '', copy = body.join('\n');
    if (domainIdx >= 0) { headline = body[domainIdx + 1] || ''; copy = body.slice(0, domainIdx).join('\n'); }
    else if (body.length > 1 && (media.length || video)) { headline = body[body.length - 1]; copy = body.slice(0, -1).join('\n'); }
    const format = video ? 'Video' : media.length > 1 ? 'Carousel' : 'Static';
    const days = started ? Math.max(0, Math.round((Date.now() - new Date(started).getTime()) / 864e5)) : '';
    return {
      platform: 'meta_ad_library', library_id: lib, page_name: pageName, ad_copy: copy, headline, cta,
      landing_url: out.length ? landing(out[out.length - 1]) : '', page_url: pageUrl,
      started_running: started, ad_status: status, versions: versions ? 'Multiple versions' : '', media_type: format,
      carousel_count: format === 'Carousel' ? String(media.length) : '', days_running: isNaN(days) ? '' : String(days),
      total_active: ran, source_url: lib ? 'https://www.facebook.com/ads/library/?id=' + lib : location.href,
      image_src: video ? (video.poster || '') : (media[0] ? media[0].currentSrc || media[0].src : ''),
      video_url: video ? (video.currentSrc || video.src || '') : ''
    };
  }

  function addButtons() {
    const libs = [...document.querySelectorAll('span,div')].filter(e => e.childElementCount === 0 && /^Library ID:\s*\d+/.test(e.textContent.trim()));
    libs.forEach(libEl => {
      const card = cardOf(libEl);
      if (card.querySelector('.kachi-save-btn')) return;
      const bar = document.createElement('div');
      bar.className = 'kachi-save-btn';
      bar.style.cssText = 'display:flex;gap:6px;margin:8px 0;font:600 13px system-ui,-apple-system,Segoe UI,sans-serif';
      const b = (label, title, primary) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = label; x.title = title;
        x.style.cssText = `cursor:pointer;border-radius:8px;padding:6px 10px;font:inherit;border:1px solid ${primary ? '#1f6feb' : '#d1d5db'};background:${primary ? '#1f6feb' : '#fff'};color:${primary ? '#fff' : '#111'}`; return x; };
      const quick = b('＋ Save to Kachi', 'Save this ad and all its details to Kachi', true);
      const edit = b('✎ Add notes', 'Save with your own notes and tags', false);
      bar.append(quick, edit);
      // put the buttons just above "See ad details" when we can find it, else at the top of the card
      const details = [...card.querySelectorAll('div,span,a')].find(e => e.childElementCount === 0 && e.textContent.trim() === 'See ad details');
      const anchor = details ? (details.closest('[role="button"]') || details.closest('a') || details.parentElement) : null;
      if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(bar, anchor); else card.prepend(bar);
      const go = (mode, btn) => {
        const ad = extract(card);
        btn.disabled = true; const was = btn.textContent; btn.textContent = mode === 'quick' ? 'Saving…' : 'Opening…';
        chrome.runtime.sendMessage({ cmd: 'adlib', mode, ad }, r => {
          btn.disabled = false;
          if (mode === 'quick') { btn.textContent = r && r.ok ? (r.duplicate ? 'Already saved ✓' : 'Saved ✓') : 'Failed — retry'; if (!(r && r.ok)) btn.title = (r && r.error) || ''; }
          else btn.textContent = was;
        });
      };
      quick.onclick = e => { e.preventDefault(); e.stopPropagation(); go('quick', quick); };
      edit.onclick = e => { e.preventDefault(); e.stopPropagation(); go('edit', edit); };
    });
  }

  let t;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(addButtons, 400); }).observe(document.body, { childList: true, subtree: true });
  addButtons();
})();
