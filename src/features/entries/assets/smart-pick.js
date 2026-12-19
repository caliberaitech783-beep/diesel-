// Smart search and a clear (×) button for party, vendor and transporter pickers on every form.
// A long party list becomes a search box: type any part of the name, A/C code or city, in any order ("nayara jam",
// "2857"); matches starting with what you typed come first. × clears the choice so another can be picked.
// The original <select> or list stays in the form as the value that is saved, and every change is passed on to it.
const PARTY = /party|supplier|vendor|transporter/i;
const norm = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const words = value => norm(value).split(' ').filter(Boolean);
let uid = 0;
// Its own look, so the search reads the same on every page, also where workspace.css is not loaded.
if (!document.getElementById('smart-pick-style')) {
  const sheet = Object.assign(document.createElement('style'), { id: 'smart-pick-style' }); document.head.append(sheet);
  for (const rule of [
  '.smart-pick-source { position: absolute !important; width: 1px !important; height: 1px !important; opacity: 0 !important; pointer-events: none !important; overflow: hidden;}',
  '.smart-pick, .smart-pick-inline { position: relative; display: block;}',
  '.smart-pick-input { width: 100%; padding-right: 34px !important;}',
  '.smart-pick-inline > input { width: 100%; padding-right: 34px !important;}',
  '.smart-pick-clear { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 24px; height: 24px; min-height: 0; padding: 0; border: 0; border-radius: 50%;\n  background: var(--surface-2, #eef1f5); color: var(--muted, #6f7c8f); font-size: 16px; line-height: 1; display: grid; place-items: center; cursor: pointer; z-index: 2;}',
  '.smart-pick-clear:hover { background: #fde8e8; color: #c23b3b;}',
  '.smart-pick-clear[hidden] { display: none;}',
  '.smart-pick.is-fixed .smart-pick-input { background: var(--surface-2, #f1f4f9);}',
  '.smart-pick-list { position: absolute; left: 0; right: 0; top: calc(100% + 4px); z-index: 70; max-height: 300px; overflow-y: auto; margin: 0; padding: 4px; list-style: none;\n  background: var(--surface, #fff); border: 1px solid var(--line, #dfe5ee); border-radius: 10px; box-shadow: 0 12px 32px #16233a26;}',
  '.smart-pick-list[hidden] { display: none;}',
  '.smart-pick-list li { padding: 8px 10px; border-radius: 7px; cursor: pointer; font-size: 13.5px; line-height: 1.3;}',
  '.smart-pick-list li small { display: block; font-size: 11.5px; color: var(--muted, #6f7c8f);}',
  '.smart-pick-list li[aria-selected="true"], .smart-pick-list li:hover { background: #eef3fd;}',
  '.smart-pick-list li mark { background: #fff1b8; color: inherit; border-radius: 2px; padding: 0;}',
  '.smart-pick-list .smart-pick-none { color: var(--muted, #6f7c8f); cursor: default; background: none !important;}',
  '.smart-pick-list.is-floating { position: fixed; right: auto; z-index: 1000; min-width: 240px; color: var(--ink, #1d2b3e); }'])
    try { sheet.sheet.insertRule(rule, sheet.sheet.cssRules.length); } catch { /* an older browser */ }
}
// An open list floats over the page, so a table or a card with its own scroll does not cut it off.
function float(list, anchor) {
  const r = anchor.getBoundingClientRect(), below = innerHeight - r.bottom, above = r.top, up = below < 240 && above > below;
  list.classList.add('is-floating');
  Object.assign(list.style, { left: Math.max(8, Math.min(r.left, innerWidth - Math.max(r.width, 240) - 8)) + 'px', width: Math.max(r.width, 240) + 'px',
    top: up ? '' : r.bottom + 4 + 'px', bottom: up ? innerHeight - r.top + 4 + 'px' : '', maxHeight: Math.max(160, Math.min(320, (up ? above : below) - 16)) + 'px' });
}

function score(option, query) {
  const text = norm(option.label + ' ' + option.value + ' ' + option.extra), terms = words(query);
  if (!terms.length) return 1;
  if (!terms.every(term => text.includes(term))) return 0;
  const name = norm(option.label);
  return name.startsWith(norm(query)) ? 4 : terms.every(term => name.split(' ').some(word => word.startsWith(term))) ? 3 : 2;
}

function mark(label, query) {
  const span = document.createElement('span'), terms = words(query);
  if (!terms.length) { span.textContent = label; return span; }
  const pattern = new RegExp('(' + terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'ig');
  let last = 0;
  for (const match of label.matchAll(pattern)) {
    span.append(label.slice(last, match.index));
    const strong = document.createElement('mark'); strong.textContent = match[0]; span.append(strong);
    last = match.index + match[0].length;
  }
  span.append(label.slice(last));
  return span;
}

function build(source, { read, choose, current, fixed }) {
  const id = 'smart-pick-' + (++uid);
  const wrap = document.createElement('div'); wrap.className = 'smart-pick';
  const input = document.createElement('input');
  input.type = 'text'; input.className = 'smart-pick-input'; input.autocomplete = 'off'; input.spellcheck = false;
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded', 'false'); input.setAttribute('aria-controls', id);
  input.placeholder = source.dataset.smartPlaceholder || 'Type a name, code or city';
  if (source.required || source.dataset.required === 'true') input.setAttribute('aria-required', 'true');
  const clear = document.createElement('button'); clear.type = 'button'; clear.className = 'smart-pick-clear'; clear.textContent = '×';
  clear.title = 'Clear and choose another'; clear.setAttribute('aria-label', 'Clear the choice');
  const list = document.createElement('ul'); list.className = 'smart-pick-list'; list.id = id; list.setAttribute('role', 'listbox'); list.hidden = true;
  wrap.append(input, clear, list);
  let shown = [], active = -1;
  const sync = () => {
    const now = current();
    // While someone is typing in the box, only the lock and the × follow; the typed text stays.
    if (!(document.activeElement === input && !list.hidden)) input.value = now?.label ?? '';
    const locked = fixed();
    input.readOnly = locked; clear.hidden = !now || locked; wrap.classList.toggle('is-fixed', locked);
  };
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
  const paint = () => {
    list.replaceChildren();
    shown.slice(0, 80).forEach((option, index) => {
      const item = document.createElement('li'); item.setAttribute('role', 'option'); item.id = id + '-' + index;
      item.setAttribute('aria-selected', String(index === active));
      item.append(mark(option.label, input.value));
      if (option.extra) { const small = document.createElement('small'); small.textContent = option.extra; item.append(small); }
      item.addEventListener('mousedown', event => { event.preventDefault(); pick(option); });
      list.append(item);
    });
    if (!shown.length) { const item = document.createElement('li'); item.className = 'smart-pick-none'; item.textContent = 'No match. Check the spelling or try part of the name.'; list.append(item); }
    if (active >= 0) input.setAttribute('aria-activedescendant', id + '-' + active); else input.removeAttribute('aria-activedescendant');
    list.children[active]?.scrollIntoView({ block: 'nearest' });
  };
  const search = all => {
    const query = input.value === (current()?.label ?? '\u0000') ? '' : input.value;
    shown = read().map(option => ({ option, rank: score(option, query) })).filter(row => row.rank).sort((a, b) => b.rank - a.rank).map(row => row.option);
    active = shown.length ? 0 : -1;
    if (all) active = Math.max(0, shown.findIndex(option => option.value === current()?.value));
    list.hidden = false; input.setAttribute('aria-expanded', 'true'); paint(); float(list, wrap);
  };
  const follow = () => { if (!list.hidden) float(list, wrap); };
  addEventListener('scroll', follow, true); addEventListener('resize', follow);
  const pick = option => { choose(option?.value ?? ''); close(); sync(); };
  input.addEventListener('focus', () => { if (!input.readOnly) { input.select(); search(true); } });
  input.addEventListener('input', () => search(false));
  input.addEventListener('keydown', event => {
    if (input.readOnly) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); if (list.hidden) search(true);
      active = Math.max(0, Math.min(shown.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1))); paint();
    } else if (event.key === 'Enter' && !list.hidden && shown[active]) { event.preventDefault(); pick(shown[active]); }
    else if (event.key === 'Escape' && !list.hidden) { event.preventDefault(); close(); sync(); }
  });
  input.addEventListener('blur', () => setTimeout(() => {
    if (list.hidden) return;
    // A typed name that matches one choice exactly is taken; anything else goes back to the current choice.
    const typed = norm(input.value), exact = read().find(option => norm(option.label) === typed || norm(option.value) === typed);
    if (exact) pick(exact); else { close(); sync(); }
  }, 120));
  clear.addEventListener('click', () => { pick(null); input.focus(); });
  return { wrap, sync };
}

function smartSelect(select) {
  if (select.dataset.smartReady) return;
  select.dataset.smartReady = '1';
  const read = () => [...select.options].filter(option => option.value && !option.hidden && !option.disabled)
    .map(option => ({ value: option.value, label: option.textContent.trim(), extra: option.dataset.extra || option.title || '' }));
  const ui = build(select, {
    read,
    current: () => { const option = select.selectedOptions[0]; return option && option.value ? { value: option.value, label: option.textContent.trim() } : null; },
    choose: value => { if (select.value === value) return; select.value = value; select.dispatchEvent(new Event('input', { bubbles: true })); select.dispatchEvent(new Event('change', { bubbles: true })); },
    fixed: () => select.disabled || select.classList.contains('is-fixed') || select.getAttribute('aria-readonly') === 'true',
  });
  select.classList.add('smart-pick-source'); select.tabIndex = -1; select.setAttribute('aria-hidden', 'true'); select.inert = true;
  select.after(ui.wrap); ui.sync();
  // The field's label and keyboard focus go to the search box, not the hidden list.
  const box = ui.wrap.querySelector('input'); box.id = box.id || 'smart-box-' + uid;
  const label = select.closest('label'); if (label) label.htmlFor = box.id;
  for (const named of select.id ? document.querySelectorAll('label[for="' + CSS.escape(select.id) + '"]') : []) named.htmlFor = box.id;
  select.focus = () => box.focus();
  select.addEventListener('change', ui.sync);
  new MutationObserver(ui.sync).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'disabled', 'aria-readonly'] });
  // Other scripts may set the value without an event; the box catches up when the page is used.
  document.addEventListener('focusin', ui.sync);
}

function smartList(input) {
  if (input.dataset.smartReady) return;
  const source = document.getElementById(input.getAttribute('list') || '');
  if (!source) return;
  input.dataset.smartReady = '1';
  // A typed box with a list keeps what is typed, but its suggestions come up in Diesel's own list (not the browser's,
  // which can show dark or cut off): any part of a name, code or number, in any order, best matches first. × clears it.
  input.removeAttribute('list');
  Object.defineProperty(input, 'list', { configurable: true, get: () => source });
  const clear = document.createElement('button'); clear.type = 'button'; clear.className = 'smart-pick-clear inline'; clear.textContent = '×';
  clear.title = 'Clear and choose another'; clear.setAttribute('aria-label', 'Clear the choice');
  const wrap = document.createElement('div'); wrap.className = 'smart-pick-inline';
  const list = document.createElement('ul'); list.className = 'smart-pick-list'; list.id = 'smart-list-' + (++uid); list.setAttribute('role', 'listbox'); list.hidden = true;
  input.before(wrap); wrap.append(input, clear, list);
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-controls', list.id); input.setAttribute('aria-expanded', 'false'); input.autocomplete = 'off';
  const read = () => [...source.options].filter(option => option.value).map(option => {
    const label = option.label && option.label !== option.value ? option.label : option.textContent.trim() !== option.value ? option.textContent.trim() : '';
    return { value: option.value, label: option.value, extra: label };
  });
  let shown = [], active = -1;
  const paint = () => {
    list.replaceChildren(...shown.slice(0, 80).map((option, index) => {
      const item = document.createElement('li'); item.setAttribute('role', 'option'); item.setAttribute('aria-selected', String(index === active));
      item.append(mark(option.label, input.value));
      if (option.extra) { const small = document.createElement('small'); small.textContent = option.extra; item.append(small); }
      item.addEventListener('mousedown', event => { event.preventDefault(); pick(option); });
      return item;
    }));
    if (!shown.length) { const item = document.createElement('li'); item.className = 'smart-pick-none'; item.textContent = 'No match. Check the spelling or try part of the name.'; list.append(item); }
    list.children[active]?.scrollIntoView?.({ block: 'nearest' });
  };
  const open = all => {
    if (input.readOnly || input.disabled) return;
    const query = all ? '' : input.value;
    shown = read().map(option => ({ option, rank: score(option, query) })).filter(row => row.rank).sort((x, y) => y.rank - x.rank).map(row => row.option);
    active = shown.length ? 0 : -1;
    list.hidden = false; input.setAttribute('aria-expanded', 'true'); paint(); float(list, wrap);
  };
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const pick = option => {
    input.value = option.value; close(); show();
    input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const show = () => { clear.hidden = !input.value || input.readOnly || input.disabled; };
  input.addEventListener('focus', () => open(true));
  input.addEventListener('input', event => { if (event.isTrusted) open(false); show(); });
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', event => {
    if (list.hidden && event.key === 'ArrowDown') { open(true); event.preventDefault(); return; }
    if (list.hidden) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { active = Math.max(0, Math.min(shown.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1))); paint(); event.preventDefault(); }
    else if (event.key === 'Enter' && shown[active]) { pick(shown[active]); event.preventDefault(); }
    else if (event.key === 'Escape') close();
  });
  const follow = () => { if (!list.hidden) float(list, wrap); };
  addEventListener('scroll', follow, true); addEventListener('resize', follow);
  clear.addEventListener('click', () => { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); show(); input.focus(); });
  input.addEventListener('change', show); show();
  document.addEventListener('focusin', show);
}

function upgrade(root = document) {
  for (const select of root.querySelectorAll('select')) {
    if (select.multiple || select.dataset.smartReady || select.closest('.filters, .register-panel, [data-no-smart]')) continue;
    // Parties, and any long list (banks, items, storages, depots…), become a smart search.
    if (select.matches('[data-payment-party], [data-smart]') || (PARTY.test(select.name || '') && select.options.length > 6) || select.options.length > 12) smartSelect(select);
  }
  for (const input of root.querySelectorAll('input[list]')) {
    if (input.closest('.filters, [data-no-smart]')) continue;
    const listed = document.getElementById(input.getAttribute('list') || '')?.options.length ?? 0;
    if (PARTY.test((input.getAttribute('list') || '') + ' ' + (input.name || '') + ' ' + (input.dataset.searchFor || '')) || input.matches('[data-smart]') || listed > 4) smartList(input);
  }
}
upgrade();
new MutationObserver(records => { for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1) upgrade(node); })
  .observe(document.body, { childList: true, subtree: true });
