// Stock Statement page: tick one or more storage locations and a period to see its opening, stock in, stock out and closing,
// and click the row for the movements behind them. Built from the "Stock · Storage Location Wise" template.
import { stockStatement } from './stock-statement-figures.js';

{
  const root = document.querySelector('#ss');
  if (root) {
    const $ = id => document.getElementById(id);
    let D = { storages: [], movements: [], me: {}, today: '' };
    try { D = JSON.parse($('ss-data').textContent); } catch {}
    const ITEM = { name: 'DIESEL (HSD BS VI)', spec: 'IS 1460 · BS VI', unit: 'LITRE' };
    // Litres show at least 2 decimals (503.55) and any further ones that were entered; rupees always 2.
    const fmt = (v, d = 4) => (+v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: d });
    const plain = v => { const text = String(v); return (text.split('.')[1] ?? '').length > 2 ? text : (+v).toFixed(2); };
    const dmy = s => s ? s.split('-').reverse().join('-') : '—';
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const now = new Date(), genAt = [dmy(now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })), now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase()];
    const label = s => s.code + ' - ' + (s.reg || s.name || s.kind);
    const line = s => s.kind + ' · ' + s.loc;
    const toast = text => { const t = $('ss-toast'); t.textContent = text; t.hidden = false; clearTimeout(t.timer); t.timer = setTimeout(() => { t.hidden = true; }, 3000); };
    // picked: the ticked storage locations, in list order. LAST: one figure set per picked storage.
    let picked = [], view = 'b', LAST = null;

    // Storage Location: tick one or more in the list (type a code to narrow it); "Select all" ticks every one shown.
    const box = $('ss-cb-sto'), inp = $('ss-sto'), list = box.querySelector('.ss-cbl'), help = box.querySelector('.ss-help');
    let shown = [], at = -1;
    const locs = () => [...$('ss-loc').selectedOptions].map(o => o.value), atLoc = s => !locs().length || locs().includes(s.loc);
    // The storage box stays closed until a location is ticked; a person with one location does not wait.
    const hint = inp.placeholder, hold = () => { const wait = !locs().length && $('ss-loc').options.length > 1; inp.disabled = wait; inp.placeholder = wait ? 'Select location first' : hint; return wait; };
    const source = () => D.storages.filter(atLoc);
    const isPicked = s => picked.includes(s);
    const summary = () => picked.length === 0 ? '' : picked.length === 1 ? label(picked[0]) : picked.length + ' storage locations selected';
    const render = () => {
      list.hidden = false; inp.setAttribute('aria-expanded', 'true');
      const every = shown.length > 0 && shown.every(isPicked);
      list.innerHTML = shown.length ? `<label class="ss-cbi ss-all"><input type="checkbox" data-all${every ? ' checked' : ''}><b>Select all${locs().length ? ' at ' + (locs().length === 1 ? esc(locs()[0]) : locs().length + ' locations') : ''}</b><em>${shown.length}</em></label>`
        + shown.map((s, i) => `<label class="ss-cbi${i === at ? ' on' : ''}" role="option" aria-selected="${isPicked(s)}" data-i="${i}"><input type="checkbox" data-i="${i}"${isPicked(s) ? ' checked' : ''}><b>${esc(label(s))}</b><small>${esc(line(s))}</small><em>${esc(s.kind)}</em></label>`).join('')
        : '<div class="ss-cbe">Nothing found</div>';
      list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    };
    const open = () => {
      const t = inp.value === summary() ? '' : inp.value.trim().toUpperCase(), all = source();
      const first = all.filter(s => !t || s.code.toUpperCase().startsWith(t)), rest = all.filter(s => t && !first.includes(s) && (label(s) + ' ' + line(s)).toUpperCase().includes(t));
      shown = [...first, ...rest]; at = shown.length ? 0 : -1; render();
    };
    const close = () => { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.value = summary(); };
    const changed = () => {
      picked = D.storages.filter(isPicked);
      box.classList.toggle('has', picked.length > 0);
      help.innerHTML = picked.length === 1 ? esc(line(picked[0])) : picked.length ? esc([...new Set(picked.map(s => s.loc))].join(', ')) : '&nbsp;';
      draw();
    };
    const toggle = s => { picked = isPicked(s) ? picked.filter(x => x !== s) : [...picked, s]; changed(); render(); };
    const clearAll = () => { picked = []; inp.value = ''; changed(); };
    inp.addEventListener('focus', () => { inp.select(); open(); });
    inp.addEventListener('input', open);
    inp.addEventListener('blur', () => setTimeout(() => { if (!box.contains(document.activeElement)) close(); }, 150));
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) return open(); if (!shown.length) return; at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; render(); }
      else if (e.key === 'Enter' || e.key === ' ') { if (e.key === ' ' && list.hidden) return; e.preventDefault(); e.stopPropagation(); if (!list.hidden && shown[at]) toggle(shown[at]); }
      else if (e.key === 'Escape' || e.key === 'Tab') close();
    });
    // A tick is made in the list without closing it, so several can be chosen in one go.
    list.addEventListener('mousedown', e => { if (e.target.closest('.ss-cbi')) e.preventDefault(); });
    list.addEventListener('click', e => {
      const it = e.target.closest('.ss-cbi'); if (!it) return; e.preventDefault();
      if (it.classList.contains('ss-all')) { const every = shown.every(isPicked); picked = every ? picked.filter(s => !shown.includes(s)) : [...new Set([...picked, ...shown])]; changed(); render(); }
      else toggle(shown[+it.dataset.i]);
      inp.focus();
    });
    box.querySelector('.ss-x').addEventListener('click', () => { clearAll(); inp.focus(); });

    const order = ['ss-loc', 'ss-from', 'ss-to', 'ss-sto'];
    for (const id of order.slice(0, 3)) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $(order[order.indexOf(id) + 1]).focus(); } });
    // A new Location keeps only the ticked storages that are at it.
    $('ss-loc').addEventListener('change', () => { picked = hold() ? [] : picked.filter(atLoc); inp.value = summary(); changed(); });
    hold();
    for (const id of ['ss-from', 'ss-to']) $(id).addEventListener('change', draw);
    $('ss-view').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return; view = b.dataset.v;
      for (const x of $('ss-view').querySelectorAll('button')) x.classList.toggle('on', x === b);
      root.classList.toggle('vq', view === 'q'); root.classList.toggle('vv', view === 'v');
    });

    const from = () => $('ss-from').value, to = () => $('ss-to').value;
    const ready = () => Boolean(from() && to() && picked.length && from() <= to());
    const why = () => {
      if (from() && to() && from() > to()) return 'From Date must be on or before To Date';
      const need = [];
      if (!from() || !to()) need.push('enter From and To date');
      if (!picked.length) need.push(inp.disabled ? 'select a location, then its storage locations' : 'select one or more storage locations');
      return need.join(' and ').replace(/^./, c => c.toUpperCase()) + ' to view stock';
    };
    const cells = r => `<td class="n sep q">${fmt(r.opening.qty)}</td><td class="n q">${fmt(r.stockIn.qty)}</td><td class="n q">${fmt(r.stockOut.qty)}</td><td class="n q cl">${fmt(r.closing.qty)}${r.low ? '<span class="ss-chip">Low</span>' : ''}</td>`
      + `<td class="n sep v">${fmt(r.opening.value, 2)}</td><td class="n v">${fmt(r.stockIn.value, 2)}</td><td class="n v">${fmt(r.stockOut.value, 2)}</td><td class="n v cl">${fmt(r.closing.value, 2)}</td>`;
    const add = (a, b) => ({ qty: Math.round((a.qty + b.qty) * 10000) / 10000, value: Math.round((a.value + b.value) * 100) / 100 });
    const zero = { qty: 0, value: 0 };
    // The sum of every picked storage's figures.
    const total = () => LAST.reduce((t, { r }) => ({ opening: add(t.opening, r.opening), stockIn: add(t.stockIn, r.stockIn), stockOut: add(t.stockOut, r.stockOut), closing: add(t.closing, r.closing),
      lines: t.lines + r.lines.length, low: t.low || r.low }), { opening: zero, stockIn: zero, stockOut: zero, closing: zero, lines: 0, low: false });

    function draw() {
      const R = ready();
      LAST = R ? picked.map(s => ({ s, r: stockStatement(D.movements, s, from(), to()) })) : null;
      const T = R ? total() : null, one = R && LAST.length === 1;
      $('ss-rows').innerHTML = !R ? `<tr class="ss-empty"><td colspan="11">${esc(why())}</td></tr>`
        : LAST.map(({ s, r }, i) => `<tr class="r${r.low ? ' low' : ''}" tabindex="0" data-i="${i}"><td><span class="it">${ITEM.name}</span><span class="sp">${ITEM.spec}</span></td><td><span class="it">${esc(label(s))}</span><span class="sp">${esc(line(s))}</span></td><td>${ITEM.unit}</td>${cells(r)}</tr>`).join('');
      $('ss-foot').innerHTML = R ? `<tr><td colspan="3">Total · ${LAST.length} line${LAST.length === 1 ? '' : 's'}</td>${cells({ ...T, low: false })}</tr>` : '';
      $('ss-strip').hidden = !R;
      $('ss-st-head').querySelector('h2').textContent = !R ? 'Stock' : one ? label(LAST[0].s) : LAST.length + ' storage locations';
      $('ss-st-sub').textContent = R ? `${one ? line(LAST[0].s) : [...new Set(picked.map(s => s.loc))].join(', ')} · ${dmy(from())} to ${dmy(to())}` : '';
      if (R) $('ss-strip').innerHTML = `<div><span>Opening Stock</span><b>${fmt(T.opening.qty)} <small>L</small></b></div><div><span>Stock In</span><b>${fmt(T.stockIn.qty)} <small>L</small></b></div>`
        + `<div><span>Stock Out</span><b>${fmt(T.stockOut.qty)} <small>L</small></b></div><div><span>Closing Stock</span><b class="${T.closing.qty < 0 ? 'neg' : ''}">${fmt(T.closing.qty)} <small>L</small></b></div>`
        + `<div><span>Closing Value</span><b>Rs. ${fmt(T.closing.value, 2)}</b>${one && LAST[0].r.low ? `<small class="ss-lowtext">Below minimum ${fmt(LAST[0].s.min)} L</small>` : T.low ? '<small class="ss-lowtext">A storage is below its minimum</small>' : ''}</div>`;
      $('ss-fnote').innerHTML = R ? `<b>${esc(one ? LAST[0].s.code : LAST.length + ' storages')}</b> · ${dmy(from())} to ${dmy(to())} · ${ITEM.name} · ${T.lines} movement${T.lines === 1 ? '' : 's'}` : 'Enter dates and select one or more storage locations';
      $('ss-docs').innerHTML = `<div class="${R ? '' : 'pend'}"><span>Stock As On</span><b>${R ? dmy(to()) : '—'}</b><small>${R ? 'From ' + dmy(from()) : '&nbsp;'}</small></div>`
        + `<div><span>Generated On</span><b>${genAt[0]}</b><small>${genAt[1]}</small></div>`
        + `<div><span>Generated By</span><b>${esc(D.me.name || '—')}</b><small>${D.me.role ? esc(D.me.role) : '&nbsp;'}</small></div>`;
    }

    // The movements of a row: newest first, with the balance after each and the opening balance at the foot.
    const openRow = i => {
      const hit = LAST?.[i]; if (!hit) return;
      const { s, r } = hit;
      $('ss-m-title').textContent = ITEM.name + ' · ' + label(s);
      $('ss-m-sub').textContent = `${line(s)} · ${dmy(from())} to ${dmy(to())}${s.min ? ' · minimum level ' + fmt(s.min) + ' L' : ''}`;
      $('ss-m-strip').innerHTML = `<div><span>Opening</span><b>${fmt(r.opening.qty)} <small>L</small></b></div><div><span>Stock In</span><b>${fmt(r.stockIn.qty)}</b></div><div><span>Stock Out</span><b>${fmt(r.stockOut.qty)}</b></div><div><span>Closing</span><b class="${r.low ? 'neg' : ''}">${fmt(r.closing.qty)} <small>L</small></b></div>`;
      const rows = [...r.lines].reverse().map(x => `<tr><td>${dmy(x.date)}</td><td><span class="ss-tt ${x.qty > 0 ? 'in' : 'out'}">${esc(x.type)}</span></td><td>${esc(x.doc)}</td><td>${esc(x.party)}</td><td class="n">${x.qty > 0 ? fmt(x.qty) : ''}</td><td class="n">${x.qty < 0 ? fmt(-x.qty) : ''}</td><td class="n"><b>${fmt(x.balance)}</b></td><td class="n">${fmt(Math.abs(x.value), 2)}</td></tr>`).join('');
      $('ss-m-rows').innerHTML = rows + `<tr><td>${dmy(from())}</td><td colspan="5" class="ss-muted">Opening balance${r.broughtIn.map(x => ` · inventory opening of ${dmy(x.date)}: ${fmt(x.qty)} L`).join('')}</td><td class="n"><b>${fmt(r.opening.qty)}</b></td><td class="n">${fmt(r.opening.value, 2)}</td></tr>`
        + (r.lines.length ? '' : '<tr class="ss-empty"><td colspan="8">No transactions in this period</td></tr>');
      $('ss-modal').hidden = false; $('ss-m-close').focus();
    };
    $('ss-rows').addEventListener('click', e => { const tr = e.target.closest('tr.r'); if (tr) openRow(+tr.dataset.i); });
    $('ss-rows').addEventListener('keydown', e => { const tr = e.target.closest('tr.r'); if (e.key === 'Enter' && tr) openRow(+tr.dataset.i); });
    const shut = () => { $('ss-modal').hidden = true; };
    $('ss-m-close').addEventListener('click', shut);
    $('ss-modal').addEventListener('click', e => { if (e.target.id === 'ss-modal') shut(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') shut(); });

    // Excel holds the shown columns: a line per picked storage and the total, then the movements of each storage.
    $('ss-xls').addEventListener('click', () => {
      if (!LAST) { toast('Enter dates and select one or more storage locations first'); return; }
      const q = view !== 'v', v = view !== 'q', cell = s => '<td>' + String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]) + '</td>';
      const head = ['Item', 'Specification', 'Storage Location', 'Location', 'Unit', ...(q ? ['Opening Qty', 'Stock In Qty', 'Stock Out Qty', 'Closing Qty'] : []), ...(v ? ['Opening Value', 'Stock In Value', 'Stock Out Value', 'Closing Value'] : []), 'Below Minimum'];
      const figures = r => [...(q ? [r.opening.qty, r.stockIn.qty, r.stockOut.qty, r.closing.qty].map(plain) : []), ...(v ? [r.opening.value, r.stockIn.value, r.stockOut.value, r.closing.value].map(x => x.toFixed(2)) : [])];
      const stock = LAST.map(({ s, r }) => [ITEM.name, ITEM.spec, label(s), s.loc, ITEM.unit, ...figures(r), r.low ? 'Yes' : '']);
      const T = total(), sum = ['Total', '', LAST.length + ' storage location' + (LAST.length === 1 ? '' : 's'), '', ITEM.unit, ...figures(T), ''];
      const moves = [['Storage Location', 'Date', 'Type', 'Document No.', 'Party / Vehicle', 'In', 'Out', 'Balance', 'Value (Rs.)'],
        ...LAST.flatMap(({ s, r }) => r.lines.map(x => [label(s), dmy(x.date), x.type, x.doc, x.party, x.qty > 0 ? plain(x.qty) : '', x.qty < 0 ? plain(-x.qty) : '', plain(x.balance), Math.abs(x.value).toFixed(2)]))];
      const text = '<html><head><meta charset="utf-8"></head><body><table>' + [head, ...stock, ...(LAST.length > 1 ? [sum] : []), [], ...moves].map(row => '<tr>' + row.map(cell).join('') + '</tr>').join('') + '</table></body></html>';
      const a = document.createElement('a'), name = LAST.length === 1 ? LAST[0].s.code : LAST.length + '_storages';
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/vnd.ms-excel' }));
      a.download = `Stock_Statement_${name}_${to()}.xls`; a.click(); toast('Exported the stock statement of ' + (LAST.length === 1 ? LAST[0].s.code : LAST.length + ' storage locations'));
    });
    $('ss-print').addEventListener('click', () => window.print());
    $('ss-reset').addEventListener('click', () => { for (const o of $('ss-loc').options) o.selected = false; $('ss-loc').dispatchEvent(new Event('change')); $('ss-from').value = ''; $('ss-to').value = ''; clearAll(); });

    draw();
  }
}
