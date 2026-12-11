const go = what => chrome.runtime.sendMessage({ cmd: 'popup', what }, () => window.close());
document.getElementById('area').onclick = () => go('select');
document.getElementById('screen').onclick = () => go('screen');
document.getElementById('opt').onclick = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
chrome.runtime.sendMessage({ cmd: 'ping' }, r => {
  document.getElementById('st').textContent = r && r.ok ? '● Connected to your Rehydraid KACHI sheet' : '○ Not connected — open Settings';
});
