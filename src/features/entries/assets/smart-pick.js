// Smart search and a clear (×) button for party, vendor and transporter pickers on every form.
// A long party list becomes a search box: type any part of the name, A/C code or city, in any order ("nayara jam",
// "2857"); matches starting with what you typed come first. × clears the choice so another can be picked.
// The original <select> or list stays in the form as the value that is saved, and every change is passed on to it.
const PARTY = /party|supplier|vendor|transporter/i;
const norm = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const words = value => norm(value).split(' ').filter(Boolean);
let uid = 0;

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
    list.hidden = false; input.setAttribute('aria-expanded', 'true'); paint();
  };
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
  const list = document.getElementById(input.getAttribute('list') || '');
  if (!list) return;
  input.dataset.smartReady = '1';
  // A typed box with a list keeps its own search; it gains the × to clear it.
  const clear = document.createElement('button'); clear.type = 'button'; clear.className = 'smart-pick-clear inline'; clear.textContent = '×';
  clear.title = 'Clear and choose another'; clear.setAttribute('aria-label', 'Clear the choice');
  const wrap = document.createElement('div'); wrap.className = 'smart-pick-inline';
  input.before(wrap); wrap.append(input, clear);
  const show = () => { clear.hidden = !input.value || input.readOnly || input.disabled; };
  clear.addEventListener('click', () => { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); show(); input.focus(); });
  input.addEventListener('input', show); input.addEventListener('change', show); show();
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
