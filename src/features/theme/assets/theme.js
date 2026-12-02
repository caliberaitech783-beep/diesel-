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

// One Back button on every page: it returns to the screen the person came from, with its filters and place kept.
// A page that has none in its own bar gets one at the start of its heading. Opened directly, it goes to the page's list.
// A box too narrow for what it holds shows the whole of it on hover.
(() => {
  document.addEventListener('DOMContentLoaded', () => {
    let back = document.querySelector('#go-back');
    if (!back && location.pathname !== '/') {
      const heading = document.querySelector('main .workspace-heading, main .editor-heading, main .item-form-header');
      if (heading) {
        back = Object.assign(document.createElement('button'), { type: 'button', id: 'go-back', textContent: '← Back', title: 'Back to the screen you came from' });
        heading.prepend(back);
      }
    }
    back?.addEventListener('click', () => {
      let within = false;
      try { within = Boolean(document.referrer) && new URL(document.referrer).origin === location.origin; } catch { /* no usable referrer */ }
      if (within && history.length > 1) history.back(); else location.href = back.dataset.fallback || '/';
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
