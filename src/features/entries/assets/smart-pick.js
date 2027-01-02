// Smart search and a clear (×) button for party, vendor and transporter pickers on every form.
// A long party list becomes a search box: type any part of the name, A/C code or city, in any order ("nayara jam",
// "2857"); matches starting with what you typed come first. × clears the choice so another can be picked.
// The original <select> or list stays in the form as the value that is saved, and every change is passed on to it.
const PARTY = /party|supplier|vendor|transporter/i;
const norm = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const words = value => norm(value).split(' ').filter(Boolean);
let uid = 0;
// Its look is in workspace.css, which every entry page loads. The site's security policy blocks styles added by script,
// so the rule that lets an open list float (.smart-pick-list.is-floating) must be in that stylesheet too.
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
  // An ID or code typed in full comes first (employee CMPL127 before CMPL1274).
  if (/\d/.test(query) && words(option.extra).includes(norm(query))) return 5;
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
  // data-typed: a name that is in no list may be typed too (the purchase order's transporter). It is offered as the last row.
  const longest = Number(source.dataset.typed) || 0, tidy = () => input.value.trim().replace(/\s+/g, ' ').toUpperCase();
  const typedOption = () => { const name = tidy(); return longest && name.length >= 3 && name.length <= longest && /\p{L}/u.test(name) && !read().some(option => norm(option.label) === norm(name)) ? { value: name, label: name, extra: '', typed: true } : null; };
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
      item.append(option.typed ? Object.assign(document.createElement('b'), { textContent: 'Use “' + option.label + '”' }) : mark(option.label, input.value));
      if (option.typed) item.append(Object.assign(document.createElement('small'), { textContent: 'Not in the list: use the name as typed' }));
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
    const own = query ? typedOption() : null; if (own) shown = [...shown.slice(0, 79), own];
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
    // × gives the focus back at once: typing has started again, so nothing is settled yet.
    if (list.hidden || document.activeElement === input) return;
    // A typed name that matches one choice exactly is taken; anything else goes back to the current choice.
    settle();
  }, 120));
  const settle = () => {
    const typed = norm(input.value), exact = read().find(option => norm(option.label) === typed || norm(option.value) === typed);
    // A name that matches nothing in the list is kept as typed; part of a listed name still asks for a choice.
    const own = !exact && shown.length === 1 && shown[0].typed ? typedOption() : null;
    if (exact || own) pick(exact ?? own); else { close(); sync(); }
  };
  if (longest) {
    // The form checks this box as soon as the next one is pressed, so a typed name is taken before that.
    addEventListener('pointerdown', event => { if (!list.hidden && !wrap.contains(event.target)) settle(); }, true);
    input.addEventListener('keydown', event => { if (event.key === 'Tab' && !list.hidden) settle(); });
  }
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
    choose: value => { if (select.value === value) return;
      if (value && select.dataset.typed && ![...select.options].some(option => option.value === value)) select.append(new Option(value, value));
      select.value = value; select.dispatchEvent(new Event('input', { bubbles: true })); select.dispatchEvent(new Event('change', { bubbles: true })); },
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

// Several choices in one box (report filters): type to search, tick as many as needed, or Select all. Nothing ticked means
// all. The list stays open while ticking; the original <select multiple> keeps the ticks and is what the form sends.
function smartMulti(select) {
  if (select.dataset.smartReady) return;
  select.dataset.smartReady = '1';
  const id = 'smart-multi-' + (++uid), wrap = document.createElement('div'), input = document.createElement('input'), clear = document.createElement('button'), list = document.createElement('ul');
  wrap.className = 'smart-pick smart-multi';
  Object.assign(input, { type: 'text', className: 'smart-pick-input', autocomplete: 'off', spellcheck: false, id: id + '-box', placeholder: select.dataset.smartPlaceholder || 'All · type to search' });
  for (const [name, value] of [['role', 'combobox'], ['aria-expanded', 'false'], ['aria-controls', id], ['aria-autocomplete', 'list']]) input.setAttribute(name, value);
  Object.assign(clear, { type: 'button', className: 'smart-pick-clear', textContent: '×', title: 'Clear the ticks' }); clear.setAttribute('aria-label', 'Clear the ticks');
  Object.assign(list, { className: 'smart-pick-list', id, hidden: true }); list.setAttribute('role', 'listbox'); list.setAttribute('aria-multiselectable', 'true');
  wrap.append(input, clear, list);
  const all = () => [...select.options].filter(option => option.value && !option.disabled), ticked = () => all().filter(option => option.selected);
  const summary = () => { const now = ticked(); return !now.length ? '' : now.length === 1 ? now[0].textContent.trim() : now.length === all().length ? 'All ' + now.length + ' selected' : now.length + ' selected'; };
  let shown = [], active = -1, typed = false;
  const sync = () => { if (list.hidden) { input.value = summary(); typed = false; } clear.hidden = !ticked().length; input.title = ticked().slice(0, 20).map(option => option.textContent.trim()).join(', '); input.setCustomValidity(''); };
  const line = (text, on, index, query, extra) => {
    const item = document.createElement('li'), box = document.createElement('input'); Object.assign(box, { type: 'checkbox', checked: on, tabIndex: -1 });
    item.setAttribute('role', 'option'); item.setAttribute('aria-selected', String(index === active)); item.setAttribute('aria-checked', String(on));
    item.append(box, query === null ? Object.assign(document.createElement('b'), { textContent: text }) : mark(text, query)); if (extra) item.append(Object.assign(document.createElement('small'), { textContent: extra }));
    item.addEventListener('mousedown', event => { event.preventDefault(); active = index; toggle(index); });
    return item;
  };
  const paint = () => {
    const top = list.scrollTop, query = typed ? input.value : '';
    const every = shown.length > 0 && shown.every(option => option.selected);
    list.replaceChildren(...(shown.length ? [line(query.trim() ? 'Select all found' : 'Select all', every, -1, null, String(shown.length))] : []), ...shown.slice(0, 300).map((option, index) => line(option.textContent.trim(), option.selected, index, query)));
    list.firstChild?.classList.add('smart-all');
    if (!shown.length) { const item = document.createElement('li'); item.className = 'smart-pick-none'; item.textContent = 'No match. Check the spelling or try part of the name.'; list.append(item); }
    if (shown.length > 300) { const item = document.createElement('li'); item.className = 'smart-pick-none'; item.textContent = 'Showing 300 of ' + shown.length + '. Type to find the others.'; list.append(item); }
    list.scrollTop = top;
  };
  const tell = () => { select.dispatchEvent(new Event('input', { bubbles: true })); select.dispatchEvent(new Event('change', { bubbles: true })); };
  const toggle = index => {
    if (index < 0) { const every = shown.every(option => option.selected); for (const option of shown) option.selected = !every; }
    else if (shown[index]) shown[index].selected = !shown[index].selected;
    paint(); clear.hidden = !ticked().length; tell();
  };
  const open = () => {
    const query = typed ? input.value : '';
    // Ticked ones come first when the list opens, so they can be seen and unticked.
    shown = all().map(option => ({ option, rank: score({ label: option.textContent.trim(), value: option.value, extra: '' }, query) + (!query && option.selected ? 1 : 0) })).filter(row => row.rank).sort((a, b) => b.rank - a.rank).map(row => row.option);
    active = query ? 0 : -1; list.hidden = false; input.setAttribute('aria-expanded', 'true'); list.scrollTop = 0; paint(); float(list, wrap);
  };
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); sync(); };
  input.addEventListener('focus', () => { input.value = ''; typed = false; open(); });
  input.addEventListener('click', () => { if (list.hidden) { input.value = ''; typed = false; open(); } });
  input.addEventListener('input', () => { typed = true; open(); });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) close(); }, 120));
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (list.hidden) return open(); active = Math.max(-1, Math.min(Math.min(shown.length, 300) - 1, active + (event.key === 'ArrowDown' ? 1 : -1))); paint(); list.children[active + 1]?.scrollIntoView({ block: 'nearest' }); }
    else if (event.key === 'Enter' && !list.hidden && shown.length) { event.preventDefault(); event.stopPropagation(); toggle(active); }
    else if (event.key === 'Escape' && !list.hidden) { event.preventDefault(); close(); }
  });
  clear.addEventListener('mousedown', event => event.preventDefault());
  clear.addEventListener('click', () => { for (const option of all()) option.selected = false; tell(); input.value = ''; typed = false; if (list.hidden) sync(); else open(); });
  const follow = () => { if (!list.hidden) float(list, wrap); };
  addEventListener('scroll', follow, true); addEventListener('resize', follow);
  select.classList.add('smart-pick-source'); select.tabIndex = -1; select.setAttribute('aria-hidden', 'true'); select.inert = true; select.after(wrap);
  const label = select.closest('label'); if (label) label.htmlFor = input.id;
  for (const named of select.id ? document.querySelectorAll('label[for="' + CSS.escape(select.id) + '"]') : []) named.htmlFor = input.id;
  select.focus = () => input.focus(); select.addEventListener('change', sync); sync();
  // A box that follows another (the bowsers of the ticked sites) lists only what belongs there; a tick that no longer
  // belongs is taken off. Nothing ticked in the other box means every choice, or a closed box when it has data-waits.
  const leader = select.dataset.narrowBy ? select.form?.elements.namedItem(select.dataset.narrowBy) : null;
  if (leader?.options) {
    const hint = input.placeholder; let first = true;
    const narrow = () => {
      const places = [...leader.selectedOptions].map(option => option.value).filter(Boolean); let lost = false;
      // A person with one site only, and an older link that names a bowser without its site, do not wait.
      const wait = Boolean(select.dataset.waits) && !places.length && leader.options.length > 1 && !(first && ticked().length); first = false;
      input.disabled = wait; input.placeholder = wait ? select.dataset.waits : hint;
      for (const option of select.options) {
        option.disabled = wait || places.length > 0 && !(option.dataset.at ?? '').split('|').some(place => places.includes(place));
        if (option.disabled && option.selected) { option.selected = false; lost = true; }
      }
      if (wait && !list.hidden) close(); else if (!list.hidden) open(); sync(); if (lost) tell();
    };
    leader.addEventListener('change', narrow); narrow();
  }
  // Every choice ticked is sent as "all", so the address stays short.
  select.form?.addEventListener('submit', event => {
    const now = ticked().length, full = now > 0 && now === all().length;
    if (select.dataset.required === 'true' && !now) { event.preventDefault(); input.setCustomValidity('Choose at least one.'); return input.reportValidity(); }
    if (!full && ticked().reduce((sum, option) => sum + encodeURIComponent(option.value).length + select.name.length + 2, 0) > 6000) { event.preventDefault(); input.setCustomValidity('Too many are ticked one by one. Use Select all, or tick fewer.'); return input.reportValidity(); }
    if (!full) return;
    const sent = select.dataset.all ? Object.assign(document.createElement('input'), { type: 'hidden', name: select.name, value: select.dataset.all }) : null, name = select.name;
    select.removeAttribute('name'); if (sent) select.form.append(sent);
    setTimeout(() => { select.name = name; sent?.remove(); }, 500);
  });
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
    if (select.matches('[data-smart-multi]')) { smartMulti(select); continue; }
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
