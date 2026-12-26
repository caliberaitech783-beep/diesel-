// Sign-in guard, first in every page (owner, 26 December 2026).
// 1. A link opened in a new tab asks for sign-in again: the tab that signed in keeps a mark, a tab without it ends the
//    sign-in and goes to the login page. A tab Diesel itself opens from a signed-in page carries the mark over.
// 2. After the idle limit without typing, clicking or scrolling in any Diesel tab, the sign-in ends.
(() => {
  const script = document.currentScript, minutes = Number(script?.dataset.idle) || 0, mark = 'diesel-tab';
  const cookies = () => Object.fromEntries(document.cookie.split(';').map(part => { const at = part.indexOf('='); return [part.slice(0, at).trim(), part.slice(at + 1)]; }));
  const name = Object.keys(cookies()).find(key => /^(__Host-)?diesel_tab$/.test(key));
  // No sign-in in this browser: the login pages are left alone.
  if (!name) return;
  const key = cookies()[name], carried = name + '_new';
  let store;
  try { store = window.sessionStorage; store.getItem(mark); } catch { return; }
  const carry = seconds => { document.cookie = carried + '=' + (seconds ? key : '') + '; path=/; samesite=lax; max-age=' + seconds + (location.protocol === 'https:' ? '; secure' : ''); };
  let ending = false;
  async function end(reason) {
    if (ending) return;
    ending = true;
    document.documentElement.hidden = true;
    let done = false;
    try { done = (await fetch('/api/sign-in/end', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }), keepalive: true })).ok; } catch { /* Said below. */ }
    try { store.removeItem(mark); } catch { /* Nothing kept. */ }
    if (done) return location.reload();
    // The sign-in could not be ended just now (no network, say): the page stays closed, with no reload after reload.
    const say = () => { document.body.textContent = 'Diesel could not sign you in again on this tab just now. Check the connection, then reload this page.'; document.documentElement.hidden = false; };
    if (document.body) say(); else addEventListener('DOMContentLoaded', say);
  }
  if (store.getItem(mark) !== key) {
    if (cookies()[carried] === key) { store.setItem(mark, key); carry(0); }
    else return void end('tab');
  }
  // Tabs opened from this page: a link that opens a new tab, a Ctrl, Shift or middle click, and "Open in new tab".
  const own = target => { const link = target?.closest?.('a[href]'); return Boolean(link) && link.origin === location.origin; };
  addEventListener('click', event => { if (own(event.target) && (event.target.closest('a[href]').target === '_blank' || event.ctrlKey || event.metaKey || event.shiftKey)) carry(30); }, true);
  addEventListener('auxclick', event => { if (event.button === 1 && own(event.target)) carry(30); }, true);
  addEventListener('contextmenu', event => { if (own(event.target)) carry(30); }, true);
  const open = window.open;
  window.open = function (...parts) { try { if (new URL(String(parts[0] ?? ''), location.href).origin === location.origin) carry(30); } catch { /* Not a link of Diesel. */ } return open.apply(this, parts); };

  if (!(minutes > 0)) return;
  const limit = minutes * 60_000, shared = 'diesel-last-use';
  let last = Date.now(), told = last, used = false;
  const use = () => {
    last = Date.now(); used = true;
    if (last - told > 5000) { told = last; try { localStorage.setItem(shared, String(last)); } catch { /* This tab alone is counted. */ } }
  };
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) addEventListener(type, use, { capture: true, passive: true });
  setInterval(() => {
    let other = 0;
    try { other = Number(localStorage.getItem(shared)) || 0; } catch { /* As above. */ }
    if (Date.now() - Math.max(last, other) >= limit) return void end('idle');
    if (used) { used = false; fetch('/api/sign-in/active', { method: 'POST', keepalive: true }).catch(() => {}); }
  }, 30_000);
})();
