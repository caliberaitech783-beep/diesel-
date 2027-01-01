// What every Diesel page shares: the search box (Ctrl + K), the date and clock, the bell, recent records,
// printing, and the helpers on registers and entry forms. Everything remembered is kept on this device only.
const read = key => { try { return JSON.parse(localStorage.getItem(key)) ?? []; } catch { return []; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Nothing is remembered on this device. */ } };
const forget = key => { try { localStorage.removeItem(key); } catch { /* Nothing was remembered. */ } };
const make = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };

// ---- Search: pages, entries and masters from the list on the page; saved entries fetched as you type.
function setupSearch(dialog, opener) {
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const input = dialog.querySelector('#global-search-input'), empty = dialog.querySelector('#global-search-empty');
  const items = [...dialog.querySelectorAll('#global-search-results li')];
  const records = make('ul', { id: 'global-search-records' });
  dialog.querySelector('#global-search-results').after(records);
  const filter = () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let first = null;
    for (const item of items) {
      item.hidden = globalThis.dieselSmart ? !globalThis.dieselSmart.match(item.textContent, input.value) : !words.every(word => item.textContent.toLowerCase().includes(word));
      item.classList.remove('is-first');
      if (!item.hidden && !first) first = item;
    }
    if (first && words.length) first.classList.add('is-first');
    empty.hidden = Boolean(first) || records.childElementCount > 0;
    return words.length ? first : null;
  };
  // Saved records come grouped by module, each group under its name, best match first within it.
  const show = list => {
    const groups = new Map();
    for (const found of list) { if (!groups.has(found.name)) groups.set(found.name, []); groups.get(found.name).push(found); }
    records.replaceChildren(...[...groups].flatMap(([name, rows]) => [make('li', { className: 'search-group', textContent: name + ' · ' + rows.length }),
      ...rows.map(found => make('li', {}, make('a', { href: found.href }, make('b', { textContent: found.number }), make('small', { textContent: found.detail }))))]));
    active = -1; filter();
  };
  // Arrow keys move through every result shown (pages, masters and saved records); Enter opens the one marked.
  let active = -1;
  const visible = () => [...dialog.querySelectorAll('#global-search-results li:not([hidden]) a, #global-search-records a')];
  const mark = step => {
    const links = visible(); if (!links.length) return;
    active = (active + step + links.length) % links.length;
    links.forEach((link, index) => link.classList.toggle('is-active', index === active));
    links[active].scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); mark(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); mark(-1); }
    else if (event.key === 'Enter' && active >= 0) { const link = visible()[active]; if (link) { event.preventDefault(); location.assign(link.href); } }
  });
  const open = () => { if (!dialog.open) { input.value = ''; show([]); dialog.showModal(); input.focus(); } };
  if (opener) { opener.hidden = false; opener.addEventListener('click', open); }
  // The search button on the top bar opens the same box.
  for (const button of document.querySelectorAll('[data-open-search]')) button.addEventListener('click', open);
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); open(); }
  });
  let timer = 0, asked = '';
  input.addEventListener('input', () => {
    filter();
    clearTimeout(timer);
    const query = input.value.trim();
    if (query.length < 2) { asked = ''; show([]); return; }
    timer = setTimeout(async () => {
      asked = query;
      try {
        const response = await fetch('/entries/search.json?q=' + encodeURIComponent(query), { headers: { Accept: 'application/json' } });
        if (response.ok && asked === query) show(await response.json());
      } catch { /* Pages and masters still match without the network. */ }
    }, 220);
  });
  // Enter opens the first page that matches, or else the first saved entry.
  dialog.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    const target = filter()?.querySelector('a') ?? records.querySelector('a');
    if (target) location.assign(target.href);
  });
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
}
function setupClock(clock) {
  if (!clock) return;
  const date = clock.querySelector('#today-date'), time = clock.querySelector('#today-time');
  const tick = () => {
    const now = new Date();
    date.textContent = String(now.getDate()).padStart(2, '0') + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + now.getFullYear();
    time.textContent = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase();
  };
  tick();
  clock.hidden = false;
  setInterval(tick, 30000);
}
if (document.querySelector('#global-search')) {
  setupSearch(document.querySelector('#global-search'), document.querySelector('#global-search-open'));
  setupClock(document.querySelector('#today-clock'));
} else if (document.querySelector('#masters-sidebar')) {
  // A master page borrows the search box and the clock from the entry pages.
  fetch('/entries/shell-parts.html').then(response => response.ok ? response.text() : '').then(html => {
    const parts = new DOMParser().parseFromString(html, 'text/html').querySelector('#shell-parts')?.content;
    if (!parts) return;
    const opener = parts.querySelector('#global-search-open'), clock = parts.querySelector('#today-clock'), dialog = parts.querySelector('#global-search');
    document.querySelector('#masters-sidebar .sidebar-tools')?.append(opener);
    const account = document.querySelector('.masthead .account'), bell = parts.querySelector('#pending-bell'), helpOpen = parts.querySelector('#help-open'), help = parts.querySelector('#page-help');
    account?.prepend(helpOpen, bell, clock);
    document.body.append(dialog, help);
    setupSearch(dialog, opener);
    setupClock(clock);
    setupBell(bell);
    setupHelp(help, helpOpen);
  }).catch(() => {});
}

// ---- Bell: how much is waiting for this person.
// A notification pop-up: when an approval waiting for this person, or an entry returned to them, is new, a blinking
// card says so with Open and Dismiss, and the bell flashes. Once the card has been shown (or the bell or My approvals
// opened), those items count as seen for this person, so only something new shows the card again.
function notify(bell, waiting) {
  // Remembered per person signed in, so it holds across pages, sites and roles.
  const key = 'diesel-seen-notices:' + (waiting.who || document.body.dataset.actor || ''), give = waiting.keys?.give ?? [], back = waiting.keys?.back ?? [];
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(key) ?? '[]'); if (!Array.isArray(seen)) seen = []; } catch { seen = []; }
  const remember = () => { try { localStorage.setItem(key, JSON.stringify([...new Set([...seen, ...give, ...back])].slice(-500))); } catch { /* storage unavailable */ } };
  // Opening My approvals or the returned entries counts as seeing them all.
  const givePath = waiting.payments ? '/entries/payment-advice/waiting' : '/entries/approvals';
  if (location.pathname === givePath || new URLSearchParams(location.search).get('status') === 'Returned') { remember(); return; }
  bell.addEventListener('click', remember, { once: true });
  const known = new Set(seen), freshGive = give.filter(tag => !known.has(tag)).length, freshBack = back.filter(tag => !known.has(tag)).length;
  if (!freshGive && !freshBack) { bell.classList.remove('ringing'); return; }
  bell.classList.add('ringing');
  let card = document.querySelector('#notice-pop');
  if (!card) {
    card = make('div', { id: 'notice-pop', className: 'notice-pop' }); card.setAttribute('role', 'alert');
    document.body.append(card);
  }
  const parts = [freshGive ? freshGive + ' new ' + (freshGive === 1 ? 'approval is' : 'approvals are') + ' waiting for you' : '', freshBack ? freshBack + (freshBack === 1 ? ' entry was' : ' entries were') + ' returned to you' : ''].filter(Boolean);
  const open = make('a', { className: 'primary', href: freshGive ? givePath : '/entries?status=Returned', textContent: 'Open' });
  const dismiss = make('button', { type: 'button', className: 'secondary', textContent: 'Dismiss' });
  card.replaceChildren(make('strong', { textContent: 'New notification' }), make('p', { textContent: parts.join(' · ') + '.' }), make('div', { className: 'notice-pop-buttons' }, dismiss, open));
  card.hidden = false;
  // Shown once is seen: the card stays on this page until Open or Dismiss, but does not come back for the same items.
  remember();
  const done = () => { card.hidden = true; bell.classList.remove('ringing'); remember(); };
  dismiss.addEventListener('click', done); open.addEventListener('click', remember);
}
// An indent of this person that nobody has approved yet: said every 30 minutes until it is decided. The card stays over
// every page until OK is pressed, and the next 30 minutes are counted from there.
function remindIndents(waiting) {
  const key = 'diesel-indent-reminder:' + (waiting.who || ''), list = waiting.indents ?? [];
  let card = document.querySelector('#indent-reminder'), last = 0;
  try { last = Number(localStorage.getItem(key)) || 0; } catch { /* shown again on the next page */ }
  if (!list.length || Date.now() - last < 30 * 60_000) { card?.remove(); return; }
  if (!card) { card = make('div', { id: 'indent-reminder', className: 'indent-reminder' }); card.setAttribute('role', 'alertdialog'); card.setAttribute('aria-label', 'Indent not approved yet'); document.body.append(card); }
  const shown = list.slice(0, 5), more = list.length - shown.length;
  const numbers = shown.flatMap((row, index) => [index ? ', ' : '', make('a', { href: '/entries/record/' + encodeURIComponent(row.id), textContent: row.number || 'Indent' })]);
  const text = make('p', {}); text.append(list.length === 1 ? 'Indent ' : 'Indents ', ...numbers, (more > 0 ? ' and ' + more + ' more' : '') + (list.length === 1 ? ' is' : ' are') + ' not approved yet. Please contact the approver' + (waiting.indentApprovers ? ': ' + waiting.indentApprovers : '') + '.');
  const ok = make('button', { type: 'button', className: 'primary', textContent: 'OK' });
  ok.addEventListener('click', () => { try { localStorage.setItem(key, String(Date.now())); } catch { /* as above */ } card.remove(); });
  card.replaceChildren(make('strong', { textContent: 'Indent not approved yet' }), text, ok);
}
function setupBell(bell) {
  if (!bell) return;
  const check = () => fetch('/entries/pending.json', { headers: { Accept: 'application/json' } }).then(response => response.ok ? response.json() : null).then(waiting => {
    if (!waiting) return;
    notify(bell, waiting); remindIndents(waiting);
    bell.hidden = false;
    bell.querySelector('#pending-count').textContent = waiting.total ? String(waiting.total) : '';
    bell.title = waiting.total ? waiting.approvals + ' approvals to give · ' + waiting.returned + ' returned to you' + (waiting.transfers ? ' · ' + waiting.transfers + ' Inter Unit Transfer' + (waiting.transfers === 1 ? '' : 's') + ' waiting for you' : '') : 'Nothing is waiting for you';
    if (waiting.payments) { bell.title = waiting.payments + ' payment advice' + (waiting.payments === 1 ? '' : 's') + ' waiting for you'; bell.href = '/entries/payment-advice/waiting'; }
    if (waiting.fuel) { bell.title += ' · ' + waiting.fuel + ' fuel issue' + (waiting.fuel === 1 ? '' : 's') + ' to post'; if (!waiting.approvals && !waiting.transfers) bell.href = '/entries/fuel-issue/pending'; }
    else if (!waiting.approvals && !waiting.transfers && waiting.returned) bell.href = '/entries?status=Returned';
  }).catch(() => {});
  check(); setInterval(() => { if (!document.hidden) check(); }, 60000);
}
// ---- Help: how to use this page.
function setupHelp(help, opener) {
  if (!help || !opener || typeof help.showModal !== 'function') return;
  opener.hidden = false;
  opener.addEventListener('click', () => help.showModal());
  help.addEventListener('click', event => { if (event.target === help) help.close(); });
}
setupBell(document.querySelector('#pending-bell'));
setupHelp(document.querySelector('#page-help'), document.querySelector('#help-open'));

// ---- Recently opened records, for the Dashboard.
const heading = (document.querySelector('main h1')?.textContent ?? document.title).trim();
if (location.pathname.startsWith('/entries/record/')) {
  const number = document.querySelector('main .bar strong')?.textContent.split(' · ')[0].trim();
  if (number && number !== 'New draft') write('diesel-recent', [{ href: location.pathname, title: number + ' · ' + heading }, ...read('diesel-recent').filter(row => row.href !== location.pathname)].slice(0, 8));
}
const shortcuts = document.querySelector('#dash-shortcuts');
if (shortcuts) {
  const fill = (id, list, none) => shortcuts.querySelector(id).replaceChildren(...(list.length ? list : [{ title: none }]).map(row =>
    row.href?.startsWith('/') ? make('li', {}, make('a', { href: row.href, textContent: row.title })) : make('li', { className: 'none', textContent: row.title })));
  fill('#recent-records', read('diesel-recent'), 'Records you open will show here.');
  shortcuts.hidden = false;
}

// ---- Activity Log: an Excel file made in the browser, or a print, is told to the server.
{
  const tell = what => { try { navigator.sendBeacon('/api/sign-in/activity', new Blob([JSON.stringify({ what, title: document.querySelector('h1')?.textContent.trim() ?? document.title, page: location.pathname + location.search })], { type: 'application/json' })); } catch { /* the page works on */ } };
  addEventListener('beforeprint', () => tell('Printed'));
  document.addEventListener('click', event => { const button = event.target.closest?.('button'); if (button && !button.disabled && /^\W*(download )?excel\b|download excel/i.test(button.textContent.trim())) tell('Downloaded'); }, true);
}

// ---- Print
const print = document.querySelector('#print-page');
if (print) { print.hidden = false; print.addEventListener('click', () => window.print()); }

// ---- Registers: choosing a location or a status applies it at once; the search and the dates apply on Enter or Filter.
for (const filters of document.querySelectorAll('form.filters')) {
  for (const choice of filters.querySelectorAll('select')) choice.addEventListener('change', () => filters.requestSubmit());
}

// ---- Registers: the search, status, location and dates last used on a list are remembered while this browser tab
// stays open, so coming back to the list shows the same records. Clear filters forgets them.
const filterForm = document.querySelector('form.filters');
if (filterForm) {
  const filterKey = 'diesel-filters:' + location.pathname, asked = new URLSearchParams(location.search);
  const used = ['q', 'status', 'location', 'from', 'to'].some(name => asked.get(name));
  try {
    filterForm.querySelector('[data-clear-filters]')?.addEventListener('click', () => sessionStorage.removeItem(filterKey));
    if (used) sessionStorage.setItem(filterKey, location.search);
    else if (location.search) sessionStorage.removeItem(filterKey);
    else if (sessionStorage.getItem(filterKey)) location.replace(location.pathname + sessionStorage.getItem(filterKey));
  } catch { /* Nothing is remembered in this browser. */ }
}

// ---- Registers: tick records to export them, choose the columns shown, and get back to the last filters used.
// A table with its own tick boxes (Payment advice › To pay) keeps them as the only ones.
const register = document.querySelector('.register-table:not([data-own-ticks])');
if (register) {
  const head = register.tHead.rows[0], foot = register.tFoot?.rows[0], body = [...register.tBodies[0].rows];
  const panel = register.closest('section'), tools = make('div', { className: 'register-tools' });
  register.closest('.scroll').before(tools);

  // Tick boxes, and an export of only the ticked records.
  const idOf = row => row.querySelector('a.record-link')?.getAttribute('href').split('/').pop();
  const all = make('input', { type: 'checkbox', title: 'Tick every record listed' });
  all.setAttribute('aria-label', 'Tick every record listed');
  head.prepend(make('th', { className: 'pick' }, all));
  const boxes = body.map(row => {
    const box = make('input', { type: 'checkbox', value: idOf(row) ?? '' });
    box.setAttribute('aria-label', 'Tick this record');
    row.prepend(make('td', { className: 'pick' }, box));
    return box;
  });
  if (foot) foot.cells[0].colSpan += 1;
  const chosen = make('span', { className: 'register-chosen', hidden: true });
  const exports = panel?.querySelectorAll('a.export') ?? [];
  const original = [...exports].map(link => link.getAttribute('href'));
  const refresh = () => {
    const ids = boxes.filter(box => box.checked && box.value).map(box => box.value);
    chosen.hidden = !ids.length;
    chosen.textContent = ids.length + ' ticked · the Export buttons now export only these';
    exports.forEach((link, index) => {
      const url = new URL(original[index], location.origin);
      if (ids.length) url.searchParams.set('ids', ids.join(','));
      link.setAttribute('href', url.pathname + url.search);
    });
    all.checked = ids.length > 0 && ids.length === boxes.length;
  };
  all.addEventListener('change', () => { boxes.forEach(box => { box.checked = all.checked; }); refresh(); });
  boxes.forEach(box => box.addEventListener('change', refresh));

  // Columns: any column after Document can be hidden. The choice is kept for this register.
  const key = 'diesel-columns:' + location.pathname, hiddenNames = new Set(read(key));
  const columns = [...head.cells].map((cell, index) => ({ index, name: cell.textContent.trim(), number: cell.classList.contains('number') })).filter(column => column.index > 2);
  const apply = () => {
    for (const column of columns) {
      const off = hiddenNames.has(column.name);
      head.cells[column.index].hidden = off;
      body.forEach(row => { if (row.cells[column.index]) row.cells[column.index].hidden = off; });
    }
    if (foot) {
      // The total row spans the columns before the figures and after them; keep those spans matching what is shown.
      const firstNumber = columns.find(column => column.number)?.index ?? head.cells.length, lastNumber = columns.findLast(column => column.number)?.index ?? firstNumber;
      const shown = (from, to) => [...head.cells].slice(from, to).filter(cell => !cell.hidden).length;
      foot.cells[0].colSpan = Math.max(1, shown(0, firstNumber));
      [...foot.cells].slice(1, -1).forEach((cell, offset) => { cell.hidden = head.cells[firstNumber + offset]?.hidden ?? false; });
      const tail = foot.cells[foot.cells.length - 1], left = shown(lastNumber + 1, head.cells.length);
      tail.hidden = !left; tail.colSpan = Math.max(1, left);
    }
  };
  const menu = make('details', { className: 'column-menu' }, make('summary', { textContent: 'Columns' }),
    make('div', {}, ...columns.map(column => {
      const box = make('input', { type: 'checkbox', checked: !hiddenNames.has(column.name) });
      box.addEventListener('change', () => { if (box.checked) hiddenNames.delete(column.name); else hiddenNames.add(column.name); write(key, [...hiddenNames]); apply(); });
      return make('label', {}, box, ' ' + column.name);
    })));
  tools.append(menu, chosen);
  apply();

}

// ---- Entry forms.
const entryForm = document.querySelector('#entry-form');
if (entryForm) {
  const visible = field => !field.disabled && !field.readOnly && field.offsetParent !== null;
  const typed = () => [...entryForm.querySelectorAll('input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]), select, textarea')]
    .filter(field => field.name && field.form === entryForm && visible(field));
  const fresh = entryForm.dataset.rev === '0';
  // Put values into the fields that are on screen, and let the form's own calculations react.
  const fillIn = values => {
    let filled = 0;
    for (const field of typed()) {
      const value = values[field.name];
      if (value === undefined || value === null || String(value) === field.value) continue;
      if (field.tagName === 'SELECT' && ![...field.options].some(option => option.value === String(value))) continue;
      field.value = String(value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
      filled += 1;
    }
    return filled;
  };
  if (fresh) {
    // A new entry opens ready to type in its first empty field.
    if (!document.querySelector(':focus:not(body)')) (entryForm.dataset.type === 'E2'
      ? [...entryForm.querySelectorAll('input:not([type=hidden]), select')].find(field => visible(field) && !field.value)
      : typed().find(field => !field.value && field.tagName !== 'SELECT'))?.focus({ preventScroll: true });

    const note = make('div', { className: 'form-helper', hidden: true });
    entryForm.before(note);
    const say = (text, ...buttons) => { note.replaceChildren(make('span', { textContent: text }), ...buttons); note.hidden = false; };
    const button = (label, action) => { const node = make('button', { type: 'button', textContent: label }); node.addEventListener('click', action); return node; };

    const draftKey = 'diesel-autosave:' + entryForm.dataset.type + ':' + entryForm.dataset.site;
    const snapshot = () => Object.fromEntries(typed().filter(field => field.value).map(field => [field.name, field.value]));
    // Row tables (purchase order footer rows, goods receipt materials and storage) keep their values in unnamed
    // cells, so they are kept row by row: every table of the form, each row's cells in order.
    const rowTables = () => [...entryForm.querySelectorAll('table')].filter(table => table.querySelector('tbody input:not([type=hidden]), tbody select'));
    const cellsOf = row => [...row.querySelectorAll('input:not([type=hidden]):not([type=file]), select')];
    const rowSnapshot = () => rowTables().map(table => {
      const rows = [...table.querySelectorAll('tbody tr')].map(row => cellsOf(row).map(cell => cell.value));
      while (rows.length && rows.at(-1).every(value => !value)) rows.pop();
      return rows;
    });
    const fillRows = saved => rowTables().forEach((table, place) => {
      const wanted = saved?.[place] ?? [];
      // A table that adds rows on request gets as many as were typed; one that keeps spare rows hidden shows them.
      const add = entryForm.querySelector('[data-add-row="' + (table.dataset.grnRows ?? '') + '"]');
      for (let guard = 0; add && table.querySelectorAll('tbody tr').length < wanted.length && guard < 50; guard += 1) add.click();
      [...table.querySelectorAll('tbody tr')].forEach((row, index) => {
        const values = wanted[index];
        if (!values?.some(Boolean)) return;
        row.hidden = false;
        cellsOf(row).forEach((cell, at) => {
          if (values[at] === undefined || values[at] === cell.value) return;
          if (cell.tagName === 'SELECT' && ![...cell.options].some(option => option.value === values[at])) return;
          cell.value = values[at];
          cell.dispatchEvent(new Event('input', { bubbles: true }));
          cell.dispatchEvent(new Event('change', { bubbles: true }));
        });
      });
    });
    // What is typed is kept in this browser as it is typed, so a dropped network, a closed tab or a crash loses nothing.
    // A new entry still starts blank: anything kept is offered back, to restore or discard; saving clears it.
    let kept = null;
    try { kept = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch { kept = null; }
    if (kept && Date.now() - (kept.at ?? 0) < 7 * 864e5 && (Object.keys(kept.fields ?? {}).length || kept.rows?.some(rows => rows.length))) {
      const when = new Date(kept.at).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      say('You have unsaved typing in this form from ' + when + '.',
        button('Restore it', () => { fillIn(kept.fields ?? {}); fillRows(kept.rows); setTimeout(() => fillIn(kept.fields ?? {}), 400); note.hidden = true; }),
        button('Discard', () => { forget(draftKey); note.hidden = true; }));
    } else forget(draftKey);
    let timer = 0, start = null;
    // Only what was typed counts: the values the blank form opens with (today's date, the site…) are not kept.
    setTimeout(() => { start = { fields: snapshot(), rows: JSON.stringify(rowSnapshot()) }; }, 1500);
    const changed = () => {
      const now = snapshot(), fields = Object.fromEntries(Object.entries(now).filter(([name, value]) => start?.fields?.[name] !== value));
      const rows = rowSnapshot(), rowsChanged = start && JSON.stringify(rows) !== start.rows;
      return Object.keys(fields).length || rowsChanged ? { at: Date.now(), fields: now, rows } : null;
    };
    const store = () => {
      if (entryForm.dataset.saved || !start) return;
      const copy = changed();
      try { if (copy) localStorage.setItem(draftKey, JSON.stringify(copy)); else forget(draftKey); } catch { /* Storage full or off. */ }
    };
    const keep = () => { clearTimeout(timer); timer = setTimeout(store, 500); };
    // Fields can sit outside the form element (form="…"), so typing is caught on the whole page.
    const mine = event => event.target?.form === entryForm || entryForm.contains(event.target);
    document.addEventListener('input', event => { if (mine(event)) keep(); }, true); document.addEventListener('change', event => { if (mine(event)) keep(); }, true);
    addEventListener('pagehide', () => { clearTimeout(timer); store(); });
  }
}

if (entryForm) {
  const fields = () => [...entryForm.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(field => field.name && field.offsetParent !== null);
  // A label's own words: a label often wraps its field, so the field and its options are taken out first.
  const labelOf = field => {
    const label = field.labels?.[0]?.cloneNode(true);
    label?.querySelectorAll('input, select, textarea, datalist, small, output').forEach(node => node.remove());
    return (label?.textContent ?? field.getAttribute('aria-label') ?? '').replace(/[*:]/g, ' ').replace(/\s+/g, ' ').trim();
  };

  // ---- A save that fails is shown beside the field it is about, whenever the message names that field.
  const message = document.querySelector('#entry-message');
  const clearMarks = () => { entryForm.querySelectorAll('.field-error').forEach(node => node.remove()); entryForm.querySelectorAll('[aria-invalid="true"]').forEach(field => field.removeAttribute('aria-invalid')); };
  if (message) new MutationObserver(() => {
    clearMarks();
    if (message.dataset.error !== 'true') return;
    const text = message.textContent.replace(/^Not saved:\s*/, ''), lower = text.toLowerCase();
    // The field whose label is named in the message; the longest label wins, so "Delivery date" beats "Date".
    // The field the message is about: every word of its label appears in the message. The longest label wins,
    // so "Delivery date" beats "Date". "No." and "Number" are ignored, as messages often leave them out.
    const words = label => label.toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z0-9]+/).filter(word => word.length > 1 && !['no', 'number', 'the'].includes(word));
    const named = fields().map(field => ({ field, words: words(labelOf(field)) }))
      .filter(found => found.words.length && found.words.every(word => lower.includes(word)))
      .toSorted((a, b) => b.words.join(' ').length - a.words.join(' ').length)[0]?.field;
    if (!named) return;
    named.setAttribute('aria-invalid', 'true');
    named.after(make('small', { className: 'field-error', textContent: text }));
    named.focus({ preventScroll: true });
    named.scrollIntoView({ block: 'center' });
  }).observe(message, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['data-error'] });
  entryForm.addEventListener('input', event => { if (event.target.getAttribute?.('aria-invalid') === 'true') { event.target.removeAttribute('aria-invalid'); event.target.parentElement?.querySelector('.field-error')?.remove(); } });

  // ---- Save and new.
  if (entryForm.dataset.rev === '0') {
    const again = make('input', { type: 'checkbox', id: 'save-and-new', checked: read('diesel-save-and-new')[0] === true });
    again.addEventListener('change', () => write('diesel-save-and-new', [again.checked]));
    const actions = entryForm.querySelector('button[value]')?.closest('.actions') ?? entryForm;
    actions.append(make('label', { className: 'save-and-new' }, again, ' After saving, start another new entry'));
    const saved = new URLSearchParams(location.search).get('saved');
    if (/^[0-9a-f-]{36}$/i.test(saved ?? '')) {
      const note = make('div', { className: 'form-helper saved-note' }, make('span', { textContent: 'Saved. ' }), make('a', { href: '/entries/record/' + saved, textContent: 'Open the entry you just saved' }));
      entryForm.before(note);
    }
  }
}

// ---- Master Data: filter the master cards as you type.
const cardFilter = document.querySelector('#master-card-filter');
if (cardFilter) {
  const cards = [...document.querySelectorAll('#master-cards .master-card')], none = document.querySelector('#master-cards-none');
  cardFilter.hidden = false;
  cardFilter.addEventListener('input', () => {
    const words = cardFilter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const card of cards) { const text = (card.textContent + ' ' + (card.dataset.fields ?? '')).toLowerCase(); card.hidden = !words.every(word => text.includes(word)); if (!card.hidden) shown += 1; }
    none.hidden = shown > 0;
  });
}

// ---- Data overview: narrow the findings by group, site and words; open or close every check at once.
const checkTools = document.querySelector('#check-tools');
if (checkTools) {
  const cards = [...document.querySelectorAll('#check-list > .check-card')], none = document.querySelector('#check-none');
  const words = checkTools.querySelector('#check-filter'), site = checkTools.querySelector('#check-site'), expand = checkTools.querySelector('#check-expand');
  const groupButtons = [...checkTools.querySelectorAll('.check-groups button')];
  let group = '';
  checkTools.hidden = false;
  const apply = () => {
    const wanted = words.value.trim().toLowerCase().split(/\s+/).filter(Boolean), place = site?.value ?? '', narrowing = wanted.length > 0 || Boolean(place);
    let shown = 0;
    for (const card of cards) {
      let matches = 0;
      for (const item of card.querySelectorAll(':scope > .check-items > li')) {
        item.hidden = (place && item.dataset.site !== place) || (globalThis.dieselSmart ? !globalThis.dieselSmart.match(item.textContent, words.value) : !wanted.every(word => item.textContent.toLowerCase().includes(word)));
        if (!item.hidden) matches += 1;
      }
      card.hidden = (group && card.dataset.group !== group) || !matches;
      // While narrowing, a check that still has matches opens, so they are in view.
      if (narrowing && !card.hidden) card.open = true;
      if (!card.hidden) shown += 1;
    }
    none.hidden = shown > 0;
  };
  words.addEventListener('input', apply);
  site?.addEventListener('change', apply);
  for (const button of groupButtons) button.addEventListener('click', () => {
    group = button.dataset.group;
    groupButtons.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
    apply();
  });
  expand.addEventListener('click', () => {
    const open = expand.getAttribute('aria-pressed') !== 'true';
    cards.forEach(card => { card.open = open; });
    expand.setAttribute('aria-pressed', String(open));
    expand.textContent = open ? 'Close all' : 'Open all';
  });
  // A site in "By site" narrows the findings to it; choosing it again shows every site.
  for (const pick of document.querySelectorAll('[data-site-pick]')) pick.addEventListener('click', () => {
    if (!site) return;
    const again = site.value === pick.dataset.sitePick;
    site.value = again ? '' : pick.dataset.sitePick;
    document.querySelectorAll('[data-site-pick]').forEach(other => other.setAttribute('aria-pressed', String(!again && other === pick)));
    apply(); checkTools.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  // A summary tile that points at a check opens it.
  const openTarget = () => { const target = document.getElementById(location.hash.slice(1)); if (target?.matches('.check-card')) target.open = true; };
  addEventListener('hashchange', openTarget);
  openTarget();
}

// ---- Diesel Workspace: filter the entry cards as you type; a category with no match is hidden.
const workspaceFilter = document.querySelector('#workspace-filter');
if (workspaceFilter) {
  const groups = [...document.querySelectorAll('.ws-group')], none = document.querySelector('#workspace-none');
  workspaceFilter.hidden = false;
  workspaceFilter.addEventListener('input', () => {
    const words = workspaceFilter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const group of groups) {
      let inGroup = 0;
      for (const card of group.querySelectorAll('.ws-card')) { card.hidden = !words.every(word => card.dataset.name.includes(word)); if (!card.hidden) inGroup += 1; }
      group.hidden = !inGroup;
      shown += inGroup;
    }
    none.hidden = shown > 0;
  });
}

// ---- Entry forms: a quantity, rate or amount is never negative, and the entry date stays inside its allowed days.
if (entryForm) {
  const numeric = field => field instanceof HTMLInputElement && field.type === 'number';
  for (const field of entryForm.querySelectorAll('input[type=number]')) if (!field.min && field.name !== 'temperature') field.min = '0';
  // A quantity, rate or amount can be typed with up to 7 decimals (a landed rate such as 113.5525217); more are cut.
  for (const field of entryForm.querySelectorAll('input[type=number]')) if (field.step && field.step !== 'any' && Number(field.step) < 1) field.step = 'any';
  entryForm.addEventListener('input', event => {
    const field = event.target;
    if (!numeric(field)) return;
    const [whole, decimals] = String(field.value).split('.');
    if (decimals?.length > 7) field.value = whole + '.' + decimals.slice(0, 7);
  });
  // The minus key does nothing in a number box, and a pasted negative value is cleared.
  entryForm.addEventListener('keydown', event => { if (numeric(event.target) && event.target.name !== 'temperature' && (event.key === '-' || event.key === 'Subtract')) event.preventDefault(); });
  entryForm.addEventListener('input', event => {
    const field = event.target;
    if (numeric(field) && field.name !== 'temperature' && Number(field.value) < 0) { field.value = ''; field.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  // A date typed by hand outside the allowed days is pulled back to the nearest allowed day when the box is left,
  // not while it is being typed: typing 05-12-2026 passes through other days on the way.
  const day = entryForm.querySelector('input[name=day]');
  day?.addEventListener('blur', () => {
    if (!day.value) return;
    const allowed = day.min && day.value < day.min ? day.min : day.max && day.value > day.max ? day.max : '';
    if (!allowed) return;
    day.value = allowed;
    day.dispatchEvent(new Event('input', { bubbles: true }));
    const note = day.parentElement.querySelector('.field-error') ?? day.parentElement.appendChild(make('small', { className: 'field-error' }));
    note.textContent = 'The date must be between ' + day.min.split('-').reverse().join('-') + ' and ' + day.max.split('-').reverse().join('-') + '.';
  });
}

// ---- Saving asks first: "Are you sure?" with Yes and No, on every final save (Save, Submit, Pass, Post) in every
// module. Saving a draft does not ask. No, Esc or clicking outside leaves the entry as it is.
{
  let box;
  const ask = text => new Promise(answer => {
    if (!box) {
      box = make('dialog', { id: 'save-confirm', className: 'save-confirm' });
      box.setAttribute('aria-labelledby', 'save-confirm-title');
      const title = make('h2', { id: 'save-confirm-title', textContent: 'Are you sure?' }), line = make('p', { className: 'save-confirm-text' });
      const no = make('button', { type: 'button', className: 'secondary', textContent: 'No' }), yes = make('button', { type: 'button', className: 'primary', textContent: 'Yes, save' });
      box.append(title, line, make('div', { className: 'save-confirm-buttons' }, no, yes));
      document.body.append(box);
      no.addEventListener('click', () => box.close('no')); yes.addEventListener('click', () => box.close('yes'));
      box.addEventListener('click', event => { if (event.target === box) box.close('no'); });
    }
    box.querySelector('.save-confirm-text').textContent = text;
    box.returnValue = '';
    box.addEventListener('close', () => answer(box.returnValue === 'yes'), { once: true });
    box.showModal(); box.querySelector('.primary').focus();
  });
  globalThis.confirmSave = ask;
  const finalSave = label => /save|submit|pass|post/i.test(label) && !/draft/i.test(label);
  document.addEventListener('submit', event => {
    const form = event.target, button = event.submitter;
    if (form.id !== 'entry-form') return;
    const label = (button?.textContent || button?.value || '').trim();
    if (form.dataset.saveConfirmed === '1') { delete form.dataset.saveConfirmed; return; }
    if (!finalSave(label)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const what = document.querySelector('main h1')?.textContent.trim() || 'this entry';
    ask(label.replace(/^[✓✔]\s*/, '') + ' — ' + what + '?').then(yes => {
      if (!yes) return;
      form.dataset.saveConfirmed = '1';
      if (button) form.requestSubmit(button); else form.requestSubmit();
    });
  }, true);
}

// ---- Export: choosing Export Excel, CSV or PDF on a register first opens a window listing the columns, all ticked.
// Untick what is not wanted and press Download; the file holds only the ticked columns, in the register's order.
{
  let box;
  const open = async link => {
    const url = new URL(link.href, location.href), format = url.pathname.split('.').pop();
    if (!box) {
      box = make('dialog', { id: 'export-columns', className: 'export-columns' });
      box.innerHTML = '<form method="dialog"><h2>Export</h2><p class="export-count"></p><div class="export-tools"><button type="button" data-all>Tick all</button><button type="button" data-none>Untick all</button></div>'
        + '<fieldset class="export-list"><legend>Columns</legend><div data-list></div></fieldset><div class="export-formats" role="radiogroup" aria-label="File type">'
        + ['xlsx|Excel', 'pdf|PDF'].map(pair => { const [value, label] = pair.split('|'); return `<label><input type="radio" name="export-format" value="${value}">${label}</label>`; }).join('')
        + '</div><fieldset class="export-page" data-pdf-page><legend>PDF page</legend><div class="export-formats" role="radiogroup" aria-label="Page size">'
        + '<label><input type="radio" name="export-size" value="a3">A3</label><label><input type="radio" name="export-size" value="a4">A4</label></div>'
        + '<div class="export-formats" role="radiogroup" aria-label="Orientation"><label><input type="radio" name="export-orient" value="landscape">Landscape</label><label><input type="radio" name="export-orient" value="portrait">Portrait</label></div></fieldset>'
        + '<p class="export-error" role="alert" hidden></p><div class="save-confirm-buttons"><button type="button" class="secondary" data-cancel>Cancel</button><button type="button" class="primary" data-go>Download</button></div></form>';
      document.body.append(box);
      box.querySelector('[data-cancel]').addEventListener('click', () => box.close());
      box.querySelector('[data-all]').addEventListener('click', () => box.querySelectorAll('[data-list] input').forEach(input => { input.checked = true; }));
      box.querySelector('[data-none]').addEventListener('click', () => box.querySelectorAll('[data-list] input').forEach(input => { input.checked = false; }));
      box.addEventListener('click', event => { if (event.target === box) box.close(); });
      // The PDF page choice shows for PDF only; each person's last size and orientation are remembered (A3 landscape at first).
      const page = () => { box.querySelector('[data-pdf-page]').hidden = box.querySelector('input[name="export-format"]:checked')?.value !== 'pdf'; };
      box.querySelectorAll('input[name="export-format"]').forEach(input => input.addEventListener('change', page));
      box.addEventListener('pdfpage', page);
    }
    let remembered = {};
    try { remembered = JSON.parse(localStorage.getItem('diesel-pdf-page') || '{}'); } catch { remembered = {}; }
    box.querySelector(`input[name="export-size"][value="${remembered.size === 'a4' ? 'a4' : 'a3'}"]`).checked = true;
    box.querySelector(`input[name="export-orient"][value="${remembered.orient === 'portrait' ? 'portrait' : 'landscape'}"]`).checked = true;
    const list = box.querySelector('[data-list]'), error = box.querySelector('.export-error');
    error.hidden = true; list.replaceChildren(make('p', { textContent: 'Loading the columns…' }));
    box.querySelector(`input[value="${format}"]`).checked = true;
    box.dispatchEvent(new Event('pdfpage'));
    box.showModal();
    const columnsUrl = new URL(url); columnsUrl.pathname = '/entries/export-columns.json';
    try {
      const response = await fetch(columnsUrl, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw Error('The columns could not be loaded. Close this window and press Export again.');
      const { columns, count } = await response.json();
      box.querySelector('.export-count').textContent = count + ' record' + (count === 1 ? '' : 's') + ' · tick the columns to include.';
      list.replaceChildren(...columns.map(name => make('label', {}, make('input', { type: 'checkbox', value: name, checked: true }), name)));
    } catch (problem) { list.replaceChildren(); error.textContent = problem.message; error.hidden = false; }
    box.querySelector('[data-go]').onclick = () => {
      const ticked = [...list.querySelectorAll('input:checked')].map(input => input.value);
      if (!ticked.length) { error.textContent = 'Tick at least one column to export.'; error.hidden = false; return; }
      const chosen = box.querySelector('input[name="export-format"]:checked')?.value ?? format;
      const target = new URL(url); target.pathname = target.pathname.replace(/\.(xlsx|csv|pdf)$/, '.' + chosen);
      const all = list.querySelectorAll('input').length;
      if (ticked.length < all) target.searchParams.set('cols', ticked.join('|')); else target.searchParams.delete('cols');
      if (chosen === 'pdf') {
        const size = box.querySelector('input[name="export-size"]:checked')?.value ?? 'a3', orient = box.querySelector('input[name="export-orient"]:checked')?.value ?? 'landscape';
        target.searchParams.set('size', size); target.searchParams.set('orient', orient);
        try { localStorage.setItem('diesel-pdf-page', JSON.stringify({ size, orient })); } catch { /* remembered for this visit only */ }
      }
      box.close(); location.assign(target);
    };
  };
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a.export[href*="/entries/export."]');
    if (!link || event.ctrlKey || event.metaKey) return;
    event.preventDefault(); open(link);
  });
}

// ---- Alt + A on a saved record or a module's list opens a new blank form (owner, 01-01-2027). Ctrl + A stays Select all.
{
  let changed = false;
  document.querySelector('main form[data-rev]')?.addEventListener('input', () => { changed = true; });
  const starter = () => {
    const button = document.querySelector('[data-new-entry]');
    if (button || !location.pathname.startsWith('/entries/type/')) return button;
    const links = document.querySelectorAll('main [title^="Start a new "]');
    return links.length === 1 ? links[0] : null;
  };
  document.addEventListener('keydown', event => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat || event.code !== 'KeyA' || event.defaultPrevented) return;
    if (document.querySelector('dialog[open]')) return;
    const start = starter();
    if (!start) return;
    event.preventDefault();
    if (changed && !confirm('This entry has changes that are not saved. Open a new entry anyway?')) return;
    start.click();
  });
}

// ---- History always sits at the very bottom of the page, after every other section, wherever it is drawn.
{
  const sink = () => {
    for (const history of document.querySelectorAll('.record-history, .page-history')) {
      const main = history.closest('main') ?? history.parentElement;
      if (main && main.lastElementChild !== history) main.append(history);
    }
  };
  sink();
  window.addEventListener('load', sink);
}

// Every pop-up window can be dragged by its title bar, so the page behind it can be seen. It opens centred again.
(() => {
  const handleOf = dialog => {
    const title = dialog.getAttribute('aria-labelledby') && document.getElementById(dialog.getAttribute('aria-labelledby'));
    return dialog.querySelector(':scope > header, :scope > .head, :scope > .qv-head, :scope > [data-drag-handle]') || title?.closest('header, .head') || title || null;
  };
  const skip = target => target.closest('button, a, input, select, textarea, label, [contenteditable], [data-no-drag]');
  const ready = dialog => {
    if (dialog.dataset.draggable || dialog.id === 'global-search') return;
    const handle = handleOf(dialog);
    if (!handle) return;
    dialog.dataset.draggable = 'true'; handle.classList.add('drag-handle'); handle.title ||= 'Drag to move';
    // Styles set through the element (the page's security policy allows no inline style sheet).
    Object.assign(handle.style, { cursor: 'move', userSelect: 'none', touchAction: 'none' });
    let x = 0, y = 0;
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || skip(event.target)) return;
      const start = { px: event.clientX, py: event.clientY, x, y }, box = dialog.getBoundingClientRect();
      const move = moved => {
        // Keep at least the title bar on the screen.
        const dx = Math.min(Math.max(moved.clientX - start.px, 40 - box.right), innerWidth - 40 - box.left);
        const dy = Math.min(Math.max(moved.clientY - start.py, -box.top), innerHeight - 40 - box.top);
        x = start.x + dx; y = start.y + dy; dialog.style.translate = x + 'px ' + y + 'px';
      };
      const stop = () => { handle.releasePointerCapture?.(event.pointerId); handle.removeEventListener('pointermove', move); handle.classList.remove('dragging'); };
      handle.setPointerCapture?.(event.pointerId); handle.classList.add('dragging');
      handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', stop, { once: true }); handle.addEventListener('pointercancel', stop, { once: true });
      event.preventDefault();
    });
    dialog.addEventListener('close', () => { x = 0; y = 0; dialog.style.translate = ''; });
  };
  const scan = root => { if (root.matches?.('dialog')) ready(root); root.querySelectorAll?.('dialog').forEach(ready); };
  scan(document);
  new MutationObserver(changes => { for (const change of changes) for (const node of change.addedNodes) if (node.nodeType === 1) scan(node); })
    .observe(document.documentElement, { childList: true, subtree: true });
})();
