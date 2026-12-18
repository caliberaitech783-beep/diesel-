// Stock Statement page: pick a storage location and a period to see its opening, stock in, stock out and closing,
// and click the row for the movements behind them. Built from the "Stock · Storage Location Wise" template.
import { stockStatement } from './stock-statement-figures.js';

{
  const root = document.querySelector('#ss');
  if (root) {
    const $ = id => document.getElementById(id);
    let D = { storages: [], movements: [], me: {}, today: '' };
    try { D = JSON.parse($('ss-data').textContent); } catch {}
    const ITEM = { name: 'DIESEL (HSD BS VI)', spec: 'IS 1460 · BS VI', unit: 'LITRE' };
    const fmt = (v, d = 0) => (+v).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
    const dmy = s => s ? s.split('-').reverse().join('-') : '—';
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const now = new Date(), genAt = [dmy(now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })), now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase()];
    const label = s => s.code + ' - ' + (s.reg || s.name || s.kind);
    const line = s => s.kind + ' · ' + s.loc;
    const toast = text => { const t = $('ss-toast'); t.textContent = text; t.hidden = false; clearTimeout(t.timer); t.timer = setTimeout(() => { t.hidden = true; }, 3000); };
    let chosen = null, view = 'b', LAST = null;

    // Storage Location: type a code or pick from the list of the chosen location's storages.
    const box = $('ss-cb-sto'), inp = $('ss-sto'), list = box.querySelector('.ss-cbl'), help = box.querySelector('.ss-help');
    let shown = [], at = -1;
    const source = () => D.storages.filter(s => !$('ss-loc').value || s.loc === $('ss-loc').value);
    const render = () => {
      list.hidden = false; inp.setAttribute('aria-expanded', 'true');
      list.innerHTML = shown.length ? shown.map((s, i) => `<div class="ss-cbi${i === at ? ' on' : ''}" role="option" data-i="${i}"><b>${esc(label(s))}</b><small>${esc(line(s))}</small><em>${esc(s.kind)}</em></div>`).join('') : '<div class="ss-cbe">Nothing found</div>';
      list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    };
    const open = () => {
      const t = chosen ? '' : inp.value.trim().toUpperCase(), all = source();
      const first = all.filter(s => !t || s.code.toUpperCase().startsWith(t)), rest = all.filter(s => t && !first.includes(s) && (label(s) + ' ' + line(s)).toUpperCase().includes(t));
      shown = [...first, ...rest]; at = shown.length ? Math.max(0, shown.indexOf(chosen)) : -1; render();
    };
    const close = () => { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); };
    const pick = s => { chosen = s || null; inp.value = s ? label(s) : ''; close(); box.classList.toggle('has', !!s); help.innerHTML = s ? esc(line(s)) : '&nbsp;'; draw(); };
    inp.addEventListener('focus', () => { inp.select(); open(); });
    inp.addEventListener('input', () => { if (chosen) { chosen = null; box.classList.remove('has'); help.innerHTML = '&nbsp;'; draw(); } open(); });
    inp.addEventListener('blur', () => setTimeout(() => {
      close();
      if (!chosen && inp.value.trim()) { const t = inp.value.trim().toUpperCase(), m = source().find(s => s.code.toUpperCase() === t || label(s).toUpperCase() === t); if (m) pick(m); else inp.value = ''; }
    }, 120));
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) return open(); if (!shown.length) return; at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; render(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!list.hidden && shown[at]) pick(shown[at]); else if (!inp.value.trim()) pick(null); inp.blur(); }
      else if (e.key === 'Escape') close();
    });
    list.addEventListener('mousedown', e => { const it = e.target.closest('.ss-cbi'); if (!it) return; e.preventDefault(); pick(shown[+it.dataset.i]); });
    box.querySelector('.ss-x').addEventListener('click', () => { pick(null); inp.focus(); });

    const order = ['ss-loc', 'ss-from', 'ss-to', 'ss-sto'];
    for (const id of order.slice(0, 3)) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $(order[order.indexOf(id) + 1]).focus(); } });
    $('ss-loc').addEventListener('change', () => { if (chosen && $('ss-loc').value && chosen.loc !== $('ss-loc').value) pick(null); else draw(); });
    for (const id of ['ss-from', 'ss-to']) $(id).addEventListener('change', draw);
    $('ss-view').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return; view = b.dataset.v;
      for (const x of $('ss-view').querySelectorAll('button')) x.classList.toggle('on', x === b);
      root.classList.toggle('vq', view === 'q'); root.classList.toggle('vv', view === 'v');
    });

    const from = () => $('ss-from').value, to = () => $('ss-to').value;
    const ready = () => Boolean(from() && to() && chosen && from() <= to());
    const why = () => {
      if (from() && to() && from() > to()) return 'From Date must be on or before To Date';
      const need = [];
      if (!from() || !to()) need.push('enter From and To date');
      if (!chosen) need.push('select a storage location');
      return need.join(' and ').replace(/^./, c => c.toUpperCase()) + ' to view stock';
    };
    const cells = r => `<td class="n sep q">${fmt(r.opening.qty)}</td><td class="n q">${fmt(r.stockIn.qty)}</td><td class="n q">${fmt(r.stockOut.qty)}</td><td class="n q cl">${fmt(r.closing.qty)}${r.low ? '<span class="ss-chip">Low</span>' : ''}</td>`
      + `<td class="n sep v">${fmt(r.opening.value, 2)}</td><td class="n v">${fmt(r.stockIn.value, 2)}</td><td class="n v">${fmt(r.stockOut.value, 2)}</td><td class="n v cl">${fmt(r.closing.value, 2)}</td>`;

    function draw() {
      const R = ready();
      LAST = R ? stockStatement(D.movements, chosen, from(), to()) : null;
      $('ss-rows').innerHTML = !R ? `<tr class="ss-empty"><td colspan="11">${esc(why())}</td></tr>`
        : `<tr class="r${LAST.low ? ' low' : ''}" tabindex="0"><td><span class="it">${ITEM.name}</span><span class="sp">${ITEM.spec}</span></td><td><span class="it">${esc(label(chosen))}</span><span class="sp">${esc(line(chosen))}</span></td><td>${ITEM.unit}</td>${cells(LAST)}</tr>`;
      $('ss-foot').innerHTML = R ? `<tr><td colspan="3">Total · 1 line</td>${cells({ ...LAST, low: false })}</tr>` : '';
      $('ss-strip').hidden = !R;
      $('ss-st-head').querySelector('h2').textContent = R ? label(chosen) : 'Stock';
      $('ss-st-sub').textContent = R ? `${line(chosen)} · ${dmy(from())} to ${dmy(to())}` : '';
      if (R) $('ss-strip').innerHTML = `<div><span>Opening Stock</span><b>${fmt(LAST.opening.qty)} <small>L</small></b></div><div><span>Stock In</span><b>${fmt(LAST.stockIn.qty)} <small>L</small></b></div>`
        + `<div><span>Stock Out</span><b>${fmt(LAST.stockOut.qty)} <small>L</small></b></div><div><span>Closing Stock</span><b class="${LAST.closing.qty < 0 ? 'neg' : ''}">${fmt(LAST.closing.qty)} <small>L</small></b></div>`
        + `<div><span>Closing Value</span><b>Rs. ${fmt(LAST.closing.value, 2)}</b>${LAST.low ? `<small class="ss-lowtext">Below minimum ${fmt(chosen.min)} L</small>` : ''}</div>`;
      $('ss-fnote').innerHTML = R ? `<b>${esc(chosen.code)}</b> · ${dmy(from())} to ${dmy(to())} · ${ITEM.name} · ${LAST.lines.length} movement${LAST.lines.length === 1 ? '' : 's'}` : 'Enter dates and select a storage location';
      $('ss-docs').innerHTML = `<div class="${R ? '' : 'pend'}"><span>Stock As On</span><b>${R ? dmy(to()) : '—'}</b><small>${R ? 'From ' + dmy(from()) : '&nbsp;'}</small></div>`
        + `<div><span>Generated On</span><b>${genAt[0]}</b><small>${genAt[1]}</small></div>`
        + `<div><span>Generated By</span><b>${esc(D.me.name || '—')}</b><small>${D.me.role ? esc(D.me.role) : '&nbsp;'}</small></div>`;
    }

    // The movements of the row: newest first, with the balance after each and the opening balance at the foot.
    const openRow = () => {
      if (!LAST) return;
      $('ss-m-title').textContent = ITEM.name + ' · ' + label(chosen);
      $('ss-m-sub').textContent = `${line(chosen)} · ${dmy(from())} to ${dmy(to())}${chosen.min ? ' · minimum level ' + fmt(chosen.min) + ' L' : ''}`;
      $('ss-m-strip').innerHTML = `<div><span>Opening</span><b>${fmt(LAST.opening.qty)} <small>L</small></b></div><div><span>Stock In</span><b>${fmt(LAST.stockIn.qty)}</b></div><div><span>Stock Out</span><b>${fmt(LAST.stockOut.qty)}</b></div><div><span>Closing</span><b class="${LAST.low ? 'neg' : ''}">${fmt(LAST.closing.qty)} <small>L</small></b></div>`;
      const rows = [...LAST.lines].reverse().map(x => `<tr><td>${dmy(x.date)}</td><td><span class="ss-tt ${x.qty > 0 ? 'in' : 'out'}">${esc(x.type)}</span></td><td>${esc(x.doc)}</td><td>${esc(x.party)}</td><td class="n">${x.qty > 0 ? fmt(x.qty) : ''}</td><td class="n">${x.qty < 0 ? fmt(-x.qty) : ''}</td><td class="n"><b>${fmt(x.balance)}</b></td><td class="n">${fmt(Math.abs(x.value), 2)}</td></tr>`).join('');
      $('ss-m-rows').innerHTML = rows + `<tr><td>${dmy(from())}</td><td colspan="5" class="ss-muted">Opening balance</td><td class="n"><b>${fmt(LAST.opening.qty)}</b></td><td class="n">${fmt(LAST.opening.value, 2)}</td></tr>`
        + (LAST.lines.length ? '' : '<tr class="ss-empty"><td colspan="8">No transactions in this period</td></tr>');
      $('ss-modal').hidden = false; $('ss-m-close').focus();
    };
    $('ss-rows').addEventListener('click', e => { if (e.target.closest('tr.r')) openRow(); });
    $('ss-rows').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest('tr.r')) openRow(); });
    const shut = () => { $('ss-modal').hidden = true; };
    $('ss-m-close').addEventListener('click', shut);
    $('ss-modal').addEventListener('click', e => { if (e.target.id === 'ss-modal') shut(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') shut(); });

    // Excel holds the shown columns; the movements follow under the stock line.
    $('ss-xls').addEventListener('click', () => {
      if (!LAST) { toast('Enter dates and select a storage location first'); return; }
      const q = view !== 'v', v = view !== 'q', cell = s => '<td>' + String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]) + '</td>';
      const head = ['Item', 'Specification', 'Storage Location', 'Location', 'Unit', ...(q ? ['Opening Qty', 'Stock In Qty', 'Stock Out Qty', 'Closing Qty'] : []), ...(v ? ['Opening Value', 'Stock In Value', 'Stock Out Value', 'Closing Value'] : []), 'Below Minimum'];
      const stock = [ITEM.name, ITEM.spec, label(chosen), chosen.loc, ITEM.unit, ...(q ? [LAST.opening.qty, LAST.stockIn.qty, LAST.stockOut.qty, LAST.closing.qty] : []),
        ...(v ? [LAST.opening.value, LAST.stockIn.value, LAST.stockOut.value, LAST.closing.value].map(x => x.toFixed(2)) : []), LAST.low ? 'Yes' : ''];
      const moves = [['Date', 'Type', 'Document No.', 'Party / Vehicle', 'In', 'Out', 'Balance', 'Value (Rs.)'],
        ...LAST.lines.map(x => [dmy(x.date), x.type, x.doc, x.party, x.qty > 0 ? x.qty : '', x.qty < 0 ? -x.qty : '', x.balance, Math.abs(x.value).toFixed(2)])];
      const text = '<html><head><meta charset="utf-8"></head><body><table>' + [head, stock, [], ...moves].map(row => '<tr>' + row.map(cell).join('') + '</tr>').join('') + '</table></body></html>';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/vnd.ms-excel' }));
      a.download = `Stock_Statement_${chosen.code}_${to()}.xls`; a.click(); toast('Exported the stock statement of ' + chosen.code);
    });
    $('ss-print').addEventListener('click', () => window.print());
    $('ss-reset').addEventListener('click', () => { $('ss-loc').value = ''; $('ss-from').value = ''; $('ss-to').value = ''; pick(null); $('ss-loc').focus(); });

    draw(); $('ss-loc').focus();
  }
}
