(() => {
  const key = 'diesel-theme';
  const root = document.documentElement;
  // Dashboard and Workspace reopen their menu; entry pages start collapsed.
  // Apply the page default before styles load, even when storage is blocked.
  if (root.dataset.menuDefault) root.dataset.menu = root.dataset.menuDefault;
  try {
    if (localStorage.getItem(key) === 'dark') root.dataset.theme = 'dark';
    if (!root.dataset.menuDefault && localStorage.getItem('diesel-menu') === 'hidden') root.dataset.menu = 'hidden';
  } catch {
    // The switch still works when the browser blocks storage.
  }

  // The Refresh button in the top bar of every page loads the page again with the latest data (also Alt + R).
  // Its tooltip says when the page was last loaded. If something was typed in a form and not saved, it asks first,
  // in a small box under the button, so a slip of the hand does not clear the entry.
  const loadedAt = new Date();
  const clock = date => date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase();
  let unsaved = false;
  const typedIn = target => target?.closest?.('form') && !target.closest('form.filters, [role=search], .filters, .register-panel, [data-no-unsaved]');
  for (const kind of ['input', 'change']) document.addEventListener(kind, event => { if (event.isTrusted && typedIn(event.target)) unsaved = true; }, true);
  document.addEventListener('submit', () => { unsaved = false; }, true);
  const closeAsk = () => document.querySelector('.page-refresh-ask')?.remove();
  const reload = button => {
    closeAsk();
    if (button) { button.classList.add('is-loading'); button.disabled = true; const label = button.querySelector('.page-refresh-label'); if (label) label.textContent = 'Refreshing…'; }
    location.reload();
  };
  const refresh = button => {
    if (!button || button.disabled) return;
    if (!unsaved) return reload(button);
    if (document.querySelector('.page-refresh-ask')) return;
    const ask = document.createElement('div'); ask.className = 'page-refresh-ask'; ask.setAttribute('role', 'alertdialog'); ask.setAttribute('aria-label', 'Refresh with unsaved changes');
    const title = document.createElement('strong'); title.textContent = 'Refresh this page?';
    const text = document.createElement('p'); text.textContent = 'What you typed on this page is not saved yet. Refreshing clears it from the screen.';
    const actions = document.createElement('div'); actions.className = 'page-refresh-ask-actions';
    const keep = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Keep editing' }); keep.className = 'page-refresh-keep';
    const go = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Refresh anyway' }); go.className = 'page-refresh-go';
    keep.addEventListener('click', () => { closeAsk(); button.focus(); });
    go.addEventListener('click', () => reload(button));
    actions.append(keep, go); ask.append(title, text, actions);
    (button.closest('.page-refresh-wrap') ?? button.parentElement).append(ask);
    keep.focus();
  };
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-page-refresh]');
    if (button) return refresh(button);
    if (!event.target.closest?.('.page-refresh-ask')) closeAsk();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') return closeAsk();
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.code === 'KeyR') { event.preventDefault(); refresh(document.querySelector('[data-page-refresh]')); }
  });
  document.addEventListener('DOMContentLoaded', () => {
    const button = document.querySelector('[data-page-refresh]');
    if (button) button.title = 'Refresh this page · last loaded ' + clock(loadedAt) + ' · Alt + R';
  });

  document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.querySelector('.theme-toggle');
    if (!toggle) return;

    const syncToggle = () => {
      const dark = root.dataset.theme === 'dark';
      toggle.setAttribute('aria-checked', String(dark));
      toggle.title = dark ? 'Switch to day theme' : 'Switch to night theme';
    };
    syncToggle();
    toggle.hidden = false;
    toggle.addEventListener('click', () => {
      const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      root.dataset.theme = theme;
      syncToggle();
      try {
        localStorage.setItem(key, theme);
      } catch {
        // Keep the current page usable without storage.
      }
    });
  });
})();

// One Back button on every page: it returns to the previous different page the person was on, with its filters kept.
// A page that has none in its own bar gets one at the start of its heading. Opened directly, it goes up one step of the page path.
// A box too narrow for what it holds shows the whole of it on hover.
(() => {
  document.addEventListener('DOMContentLoaded', () => {
    // Master Data pages get the same top line as the Workspace: Back, then Home › Master Data › the master › the record.
    const params = new URLSearchParams(location.search), slug = params.get('master') ?? '';
    const masterPage = /^\/(master-data|pulse-masters|master-insights)\b/.test(location.pathname) || ((location.pathname === '/' || location.pathname === '/records') && slug)
      || /^\/(masters|sites\/[^/]+)\/(records|master-data)/.test(location.pathname);
    const main = document.querySelector('main#workspace');
    if (masterPage && main && !document.querySelector('.context-bar')) {
      const titled = slug ? slug.replace(/-/g, ' ').replace(/\b\w/g, char => char.toUpperCase()) : '';
      const heading = document.querySelector('#workspace-title')?.textContent.trim() ?? '';
      const record = (location.pathname === '/' || location.pathname === '/records') && (params.get('id') || params.get('new') || location.pathname === '/records') ? (params.get('id') ? heading : 'New record') : '';
      // The master's own name, as its records page showed it.
      let named = titled;
      try { if (slug && !record && heading) sessionStorage.setItem('master-name:' + slug, heading); named = (slug && sessionStorage.getItem('master-name:' + slug)) || titled; } catch { /* storage unavailable */ }
      const steps = [['Home', '/'], ['Master Data', '/master-data']];
      if (location.pathname.startsWith('/master-insights')) steps.push(['Data overview']);
      else if (location.pathname.startsWith('/pulse-masters')) steps.push([heading || 'Pulse masters']);
      else if (slug) steps.push(record ? [named, '/master-data?master=' + encodeURIComponent(slug)] : [heading || named]);
      if (record) steps.push([record]);
      const bar = document.createElement('div'); bar.className = 'context-bar master-crumb';
      const crumb = document.createElement('div'); crumb.className = 'crumb';
      crumb.append(Object.assign(document.createElement('button'), { type: 'button', id: 'go-back', textContent: '← Back', title: 'Back to the screen you came from' }));
      const path = document.createElement('nav'); path.className = 'crumb-path'; path.setAttribute('aria-label', 'You are here');
      steps.forEach(([label, href], index) => {
        if (index) path.append(Object.assign(document.createElement('i'), { textContent: '›', ariaHidden: 'true' }));
        path.append(href && index < steps.length - 1 ? Object.assign(document.createElement('a'), { href, textContent: label }) : Object.assign(document.createElement('span'), { textContent: label }));
      });
      crumb.append(path); bar.append(crumb); main.prepend(bar);
      document.body.classList.add('has-master-crumb');
    }
    let back = document.querySelector('#go-back');
    if (!back && location.pathname !== '/') {
      const heading = document.querySelector('main .workspace-heading, main .editor-heading, main .item-form-header');
      if (heading) {
        back = Object.assign(document.createElement('button'), { type: 'button', id: 'go-back', textContent: '← Back', title: 'Back to the screen you came from' });
        heading.prepend(back);
      }
    }
    // The pages visited in this tab, one per page: a page opened again with other filters replaces its earlier visit,
    // so Back never steps through filter changes. A new-entry form that was saved is skipped, so Back from the saved
    // record goes to where the person was before the form, not to a blank form.
    // A master, a record and a new record are pages of their own, though they share one path.
    const keyed = new URLSearchParams(location.search), key = ['master', 'id', 'new'].map(name => keyed.get(name) ? name + '=' + keyed.get(name) : '').filter(Boolean).join('&');
    const here = location.pathname + location.search, page = location.pathname + (key ? '?' + key : '');
    let trail = [];
    try { trail = JSON.parse(sessionStorage.getItem('pulse-trail') || '[]'); } catch { trail = []; }
    const going = sessionStorage.getItem('pulse-back');
    sessionStorage.removeItem('pulse-back');
    if (going) { const at = trail.findLastIndex(step => step.page === page); trail = at >= 0 ? trail.slice(0, at) : trail; }
    else {
      const last = trail.at(-1);
      if (last && last.page === page) trail.pop();
      else if (last && last.page.startsWith('/entries/new/') && page.startsWith('/entries/record/')) trail.pop();
    }
    trail.push({ page, url: here });
    try { sessionStorage.setItem('pulse-trail', JSON.stringify(trail.slice(-30))); } catch { /* storage unavailable: Back uses its fallback */ }
    back?.addEventListener('click', () => {
      const previous = trail.slice(0, -1).findLast(step => step.page !== page);
      try { sessionStorage.setItem('pulse-back', '1'); } catch { /* storage unavailable */ }
      location.href = previous ? previous.url : back.dataset.fallback || (masterPage ? (slug && keyed.get('id') || keyed.get('new') ? '/master-data?master=' + encodeURIComponent(slug) : '/master-data') : '/');
    });
  });
  document.addEventListener('mouseover', event => {
    const box = event.target;
    if (box instanceof HTMLSelectElement) box.title = box.selectedOptions[0]?.value ? box.selectedOptions[0].textContent.trim() : '';
    else if (box instanceof HTMLInputElement && ['text', 'search', 'number', ''].includes(box.type) && !box.dataset.ownTitle) {
      if (box.title && box.dataset.shownTitle !== 'true') { box.dataset.ownTitle = 'true'; return; }
      const cut = box.value && box.scrollWidth > box.clientWidth + 1;
      box.title = cut ? box.value : ''; box.dataset.shownTitle = 'true';
    }
  });
})();
