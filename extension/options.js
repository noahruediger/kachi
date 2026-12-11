const $ = id => document.getElementById(id);
chrome.storage.sync.get(['url', 'token'], c => { $('url').value = c.url || ''; $('token').value = c.token || ''; });
$('save').onclick = () => {
  const url = $('url').value.trim(), token = $('token').value.trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) { $('m').textContent = 'The URL should end in /exec'; return; }
  chrome.storage.sync.set({ url, token }, () => {
    $('m').textContent = 'Testing…';
    chrome.runtime.sendMessage({ cmd: 'ping' }, r => { $('m').textContent = r && r.ok ? 'Connected ✓' : 'Failed: ' + ((r && r.error) || 'no reply'); });
  });
};
