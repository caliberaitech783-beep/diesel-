(() => {
  const valid = value => /^[0-9a-f]{7,64}$/.test(value);
  const loaded = String(document.currentScript?.dataset.release || '').toLowerCase();
  if (!valid(loaded)) return;
  const checkEvery = 120000;
  let box = null, shown = '', dismissed = '', checking = false;

  const add = (parent, tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    parent.append(node);
    return node;
  };
  const button = (parent, label, className, action) => {
    const node = add(parent, 'button', label, className);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  };
  const hide = () => { box?.remove(); box = null; shown = ''; };
  const draw = asking => {
    box.replaceChildren();
    const words = add(box, 'div', '', 'update-notice-words');
    add(words, 'strong', asking ? 'Reload now?' : 'Update available');
    add(words, 'span', asking ? 'Unsaved entries on this page will be lost.'
      : 'Reload now to get the update, or keep working: it will load the next time you open a page.');
    if (asking) {
      // Loads the same address again; a saved page is never sent twice.
      button(box, 'Yes, reload', 'update-notice-reload', () => location.replace(location.href));
      button(box, 'No, keep working', 'update-notice-later', () => draw(false));
    } else {
      button(box, 'Reload now', 'update-notice-reload', () => draw(true));
      button(box, 'Later', 'update-notice-later', () => { dismissed = shown; hide(); });
    }
  };
  const show = commit => {
    hide();
    shown = commit;
    box = add(document.body, 'div', '', 'update-notice');
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    draw(false);
  };
  const check = async () => {
    if (checking || document.visibilityState === 'hidden') return;
    checking = true;
    try {
      const response = await fetch('/update-notice/release', { cache: 'no-store' });
      if (!response.ok) return;
      const live = String((await response.json()).commit || '').toLowerCase();
      if (!valid(live)) return;
      if (live === loaded) hide();
      else if (live !== dismissed && live !== shown) show(live);
    } catch {
      // The site restarts for about a minute during a release; the next check asks again.
    } finally {
      checking = false;
    }
  };
  setInterval(check, checkEvery);
  window.addEventListener('focus', check);
  window.addEventListener('pageshow', check);
  document.addEventListener('visibilitychange', check);
  check();
})();
