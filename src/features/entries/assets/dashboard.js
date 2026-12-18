// Diesel Dashboard: the period and site apply as soon as they are changed, as in the prototype; Show stays for keyboards.
{
  const form = document.querySelector('[data-dash-filter]');
  if (form) {
    form.classList.add('live');
    for (const box of form.querySelectorAll('input[type=date], select')) box.addEventListener('change', () => {
      const from = form.elements.from.value, to = form.elements.to.value;
      if (from && to && from <= to) form.requestSubmit();
    });
  }
}

// Chart hover, as the prototype's charts: a guide line follows the pointer to the nearest date, the point on the line is
// marked, and a box shows the date and every series' figure. Works with a mouse, a pen or a finger.
{
  for (const chart of document.querySelectorAll('svg.chart[data-tip]')) {
    let tips = [];
    try { tips = JSON.parse(chart.dataset.tip); } catch { continue; }
    if (!tips.length) continue;
    const card = chart.closest('.dash-card'), cursor = chart.querySelector('.chart-cursor'), focus = chart.querySelector('.chart-focus');
    const box = document.createElement('div');
    box.className = 'chart-tip'; box.hidden = true; box.setAttribute('role', 'status');
    card.append(box);
    const show = event => {
      const matrix = chart.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const tip = tips.reduce((best, item) => Math.abs(item.x - point.x) < Math.abs(best.x - point.x) ? item : best, tips[0]);
      cursor.setAttribute('x1', tip.x); cursor.setAttribute('x2', tip.x); cursor.removeAttribute('hidden');
      if (tip.y !== null) { focus.setAttribute('cx', tip.x); focus.setAttribute('cy', tip.y); focus.classList.toggle('accent', tip.v.some(([, , kind]) => kind === 'accent')); focus.removeAttribute('hidden'); }
      else focus.setAttribute('hidden', '');
      box.replaceChildren(Object.assign(document.createElement('b'), { textContent: tip.l }), ...tip.v.map(([name, value, kind]) => {
        const row = document.createElement('span');
        row.className = kind;
        row.append(Object.assign(document.createElement('i'), { textContent: name }), Object.assign(document.createElement('strong'), { textContent: value }));
        return row;
      }));
      box.hidden = false;
      // Place the box beside the guide line, inside the card, flipping to the left near the right edge.
      const at = new DOMPoint(tip.x, Number(chart.dataset.top) || 12).matrixTransform(matrix);
      const frame = card.getBoundingClientRect(), width = box.offsetWidth;
      let left = at.x - frame.left + 14;
      if (left + width > frame.width - 8) left = at.x - frame.left - width - 14;
      box.style.left = Math.max(8, left) + 'px';
      box.style.top = (at.y - frame.top + 6) + 'px';
    };
    // Chart shapes are SVG, which has no hidden property: the attribute is set and removed instead.
    const hide = () => { box.hidden = true; cursor.setAttribute('hidden', ''); focus.setAttribute('hidden', ''); };
    chart.addEventListener('pointermove', show);
    chart.addEventListener('pointerdown', show);
    chart.addEventListener('pointerleave', hide);
  }
}

// The Money, Litres and Charts choices are remembered for this person on this device: a Dashboard opened without them
// opens with the last ones chosen.
{
  const url = new URL(location.href), keys = ['money', 'lit', 'group'];
  try {
    const stored = JSON.parse(localStorage.getItem('diesel-dashboard-units') || '{}');
    if (keys.some(key => url.searchParams.has(key))) {
      localStorage.setItem('diesel-dashboard-units', JSON.stringify(Object.fromEntries(keys.map(key => [key, url.searchParams.get(key) ?? '']))));
    } else if (keys.some(key => stored[key]) && document.querySelector('.dash-units')) {
      for (const key of keys) if (stored[key]) url.searchParams.set(key, stored[key]);
      location.replace(url);
    }
    // Choosing KL or automatic money clears what was remembered for it.
    for (const link of document.querySelectorAll('.dash-units a')) link.addEventListener('click', () => {
      const next = new URL(link.href, location.href);
      localStorage.setItem('diesel-dashboard-units', JSON.stringify(Object.fromEntries(keys.map(key => [key, next.searchParams.get(key) ?? '']))));
    });
  } catch { /* Storage is not available: the choice holds for this visit. */ }
}

// Download a chart's figures as an Excel file: the date and each series, from the chart's hover data.
{
  for (const chart of document.querySelectorAll('svg.chart[data-tip]')) {
    const card = chart.closest('.dash-card'), header = card?.querySelector('header');
    if (!header) continue;
    let tips = [];
    try { tips = JSON.parse(chart.dataset.tip); } catch { continue; }
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'chart-download'; button.textContent = '⇩ Download';
    button.addEventListener('click', () => {
      const names = [...new Set(tips.flatMap(tip => tip.v.map(([name]) => name)))];
      const cell = value => '<td>' + String(value ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]) + '</td>';
      const lines = [['Date', ...names], ...tips.map(tip => [tip.l, ...names.map(name => tip.v.find(([series]) => series === name)?.[1] ?? '')])];
      const blob = new Blob(['<html><head><meta charset="utf-8"></head><body><table>' + lines.map(line => '<tr>' + line.map(cell).join('') + '</tr>').join('') + '</table></body></html>'], { type: 'application/vnd.ms-excel' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = (header.querySelector('h2')?.textContent || 'chart').trim().replace(/[^\w ]+/g, '').replace(/\s+/g, ' ') + '.xls';
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    header.prepend(button);
  }
}

// Customise: each card and panel can be moved with arrows or removed, per person and per tab, kept in this browser.
{
  const button = document.querySelector('[data-dash-customise]'), bar = document.querySelector('[data-dash-custom-bar]');
  const tab = document.querySelector('[data-dash-filter] input[name=tab]')?.value || 'overview';
  const key = 'diesel-dash-layout:' + (document.body.dataset.actor || 'me') + ':' + tab;
  const groups = () => [...document.querySelectorAll('.kpi-grid, .dash-grid')];
  const items = group => [...group.querySelectorAll(':scope > [data-dash-item]')];
  const read = () => { try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch { return {}; } };
  const write = layout => { try { localStorage.setItem(key, JSON.stringify(layout)); } catch { /* private browsing */ } };
  let layout = read(); layout.order ??= {}; layout.hidden ??= [];
  const nameOf = item => item.dataset.dashItem;
  function apply() {
    for (const group of groups()) {
      const order = layout.order[group.className.split(' ')[0]] ?? [];
      const sorted = items(group).sort((a, b) => { const ia = order.indexOf(nameOf(a)), ib = order.indexOf(nameOf(b)); return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib); });
      sorted.forEach(item => { group.append(item); item.hidden = layout.hidden.includes(nameOf(item)) && !button.classList.contains('on'); item.classList.toggle('dash-removed', layout.hidden.includes(nameOf(item))); });
    }
    hiddenList();
  }
  function save() {
    for (const group of groups()) layout.order[group.className.split(' ')[0]] = items(group).map(nameOf);
    write(layout); apply();
  }
  function hiddenList() {
    const box = document.querySelector('[data-dash-hidden]'); if (!box) return;
    box.replaceChildren(...layout.hidden.map(name => { const b = document.createElement('button'); b.type = 'button'; b.className = 'dash-restore'; b.textContent = '+ ' + name; b.title = 'Bring this card back';
      b.addEventListener('click', () => { layout.hidden = layout.hidden.filter(other => other !== name); save(); }); return b; }));
    box.hidden = !layout.hidden.length;
  }
  const columns = group => getComputedStyle(group).gridTemplateColumns.split(' ').length || 1;
  function move(item, step) {
    const group = item.parentElement, list = items(group), at = list.indexOf(item), to = at + step;
    if (to < 0 || to >= list.length) return;
    if (step > 0) list[to].after(item); else list[to].before(item);
    save(); item.focus?.();
  }
  function tools(item) {
    if (item.querySelector(':scope > .dash-tools')) return;
    const box = document.createElement('span'); box.className = 'dash-tools';
    const make = (mark, title, act) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = mark; b.title = title; b.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); act(); }); return b; };
    const group = item.parentElement;
    box.append(make('◀', 'Move left', () => move(item, -1)), make('▲', 'Move up', () => move(item, -columns(group))), make('▼', 'Move down', () => move(item, columns(group))), make('▶', 'Move right', () => move(item, 1)),
      make('✕', 'Remove from this page', () => { if (!layout.hidden.includes(nameOf(item))) layout.hidden.push(nameOf(item)); save(); }));
    item.prepend(box);
  }
  function customise(on) {
    button.classList.toggle('on', on); button.setAttribute('aria-pressed', String(on)); bar.hidden = !on; document.body.classList.toggle('dash-customising', on);
    for (const group of groups()) for (const item of items(group)) { if (on) tools(item); else item.querySelector(':scope > .dash-tools')?.remove(); }
    apply();
  }
  if (button && bar) {
    button.addEventListener('click', () => customise(!button.classList.contains('on')));
    document.querySelector('[data-dash-done]').addEventListener('click', () => customise(false));
    document.querySelector('[data-dash-reset]').addEventListener('click', () => { layout = { order: {}, hidden: [] }; write(layout); location.reload(); });
    // A removed card's link must not open while customising.
    document.addEventListener('click', event => { if (event.target.closest('a.kpi.dash-removed')) event.preventDefault(); }, true);
    apply();
  }
}
