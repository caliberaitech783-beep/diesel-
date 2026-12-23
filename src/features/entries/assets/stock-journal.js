// Live behaviour for the Stock Journal form: Increase / Decrease tabs, the amount, and the storage rows that must add up
// to the Diesel Qty. An Increase is valued at the typed rate; a Decrease at each storage's own stock rate.
const root = document.querySelector('[data-sj]');
if (root && root.dataset.editable === 'true') {
  const form = root.closest('form');
  const stores = JSON.parse(root.dataset.stores || '{}');
  const $ = s => root.querySelector(s);
  const loc = $('[data-sj-loc]'), qty = $('[data-sj-qty]'), rate = $('[data-sj-rate]'), adj = root.querySelector('input[name="adjustment"]');
  const hidden = root.querySelector('input[name="allocations"]'), body = $('[data-sj-rows]'), foot = $('[data-sj-foot]');
  const num = v => { const n = Number(String(v ?? '').replace(/,/g, '').trim()); return String(v ?? '').trim() === '' || !Number.isFinite(n) ? 0 : n; };
  const fmt = (v, d = 2) => (+v || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
  const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let rows = JSON.parse(hidden.value || '[]').map(row => ({ storage: row.storage, litres: String(row.litres ?? '') }));
  const inc = () => adj.value === 'Increase';
  const here = () => stores[loc.value] ?? [];
  const store = code => here().find(s => s.code === code);
  // A Decrease takes the storage's oldest lots first, as the server does, so its rate is that of those lots.
  const fifo = (code, litres) => { let left = litres, value = 0, got = 0; for (const [q, r] of store(code)?.lots ?? []) { const t = Math.min(q, Math.max(left, 0)); value += t * r; got += t; left -= t; } return got ? value / got : (store(code)?.lots?.[0]?.[1] ?? 0); };
  const rowRate = row => inc() ? num(rate.value) : fifo(row.storage, num(row.litres));

  function draw() {
    if (!rows.length) rows.push({ storage: '', litres: '' });
    body.innerHTML = rows.map((row, i) => {
      const used = rows.filter(other => other !== row).map(other => other.storage);
      const options = here().filter(s => !used.includes(s.code) && (inc() || s.qty > 0 || s.code === row.storage))
        .map(s => `<option value="${esc(s.code)}"${s.code === row.storage ? ' selected' : ''}>${esc(s.name)} · ${fmt(s.qty, 3)} L</option>`).join('');
      return `<tr data-i="${i}"><td class="sn">${i + 1}</td>
        <td><select data-sj-store aria-label="Storage location"><option value="">${loc.value ? 'Select storage location' : 'Select location first'}</option>${options}</select></td>
        <td><input data-sj-row-qty type="number" step="0.001" min="0" placeholder="0.000" value="${esc(row.litres)}" aria-label="Quantity"></td>
        <td class="n" data-c="rate"></td><td class="n" data-c="amt"></td>
        <td class="del"><button type="button" data-sj-del title="Remove">×</button></td></tr>`;
    }).join('');
    calc();
  }
  function calc() {
    const q = num(qty.value);
    let tq = 0, ta = 0;
    body.querySelectorAll('tr').forEach(tr => {
      const row = rows[+tr.dataset.i], r = row.storage ? rowRate(row) : 0, l = num(row.litres), a = r2(l * r);
      tr.querySelector('[data-c="rate"]').textContent = row.storage ? fmt(r) : '—';
      tr.querySelector('[data-c="amt"]').textContent = row.storage && l ? fmt(a) : '—';
      const s = store(row.storage), over = !inc() && s && l > s.qty + 0.0005;
      tr.classList.toggle('bad-row', !!over);
      tr.querySelector('[data-sj-row-qty]').setCustomValidity(over ? 'Only ' + fmt(s.qty, 3) + ' L in stock' : '');
      if (row.storage) { tq += l; ta += a; }
    });
    tq = r3(tq); ta = r2(ta);
    if (!inc()) rate.value = tq ? (ta / tq).toFixed(2) : '';
    $('[data-sj-amt]').textContent = fmt(inc() ? r2(q * num(rate.value)) : ta);
    foot.innerHTML = `<tr><td colspan="2">Total</td><td class="n">${fmt(tq, 3)}</td><td></td><td class="n">${fmt(ta)}</td><td></td></tr>`;
    const left = r3(q - tq), note = $('[data-sj-left]');
    note.textContent = q ? (Math.abs(left) < 0.0005 ? 'Storage qty matches the Diesel Qty' : 'Balance to allocate: ' + fmt(left, 3) + ' L') : '';
    note.className = q && Math.abs(left) >= 0.0005 ? 'sj-left bad' : 'sj-left';
    hidden.value = JSON.stringify(rows.filter(row => row.storage && num(row.litres) > 0).map(row => ({ storage: row.storage, litres: num(row.litres) })));
  }
  function setAdj(value) {
    if (value === adj.value) return;
    adj.value = value;
    root.querySelectorAll('[data-sj-adj]').forEach(b => b.classList.toggle('on', b.dataset.sjAdj === value));
    rate.disabled = value !== 'Increase'; rate.required = value === 'Increase'; rate.value = '';
    $('[data-sj-rate-req]').hidden = value !== 'Increase';
    $('[data-sj-rate-help]').textContent = value === 'Increase' ? '' : 'From storage stock';
    $('[data-sj-chg]').textContent = value === 'Increase' ? 'Increase (L)' : 'Decrease (L)';
    rows = [];
    draw();
  }
  root.querySelectorAll('[data-sj-adj]').forEach(b => b.addEventListener('click', () => setAdj(b.dataset.sjAdj)));
  loc.addEventListener('change', () => { rows = []; draw(); });
  qty.addEventListener('input', () => {
    // One storage row takes the whole quantity.
    if (rows.length === 1 && rows[0].storage) { rows[0].litres = qty.value; body.querySelector('[data-sj-row-qty]').value = qty.value; }
    calc();
  });
  rate.addEventListener('input', calc);
  body.addEventListener('change', e => {
    const tr = e.target.closest('tr'); if (!tr || !e.target.matches('[data-sj-store]')) return;
    const row = rows[+tr.dataset.i]; row.storage = e.target.value;
    if (row.storage && !num(row.litres)) {
      let rest = r3(num(qty.value) - rows.filter(other => other !== row).reduce((s, other) => s + num(other.litres), 0));
      if (!inc()) rest = Math.min(rest, store(row.storage)?.qty ?? 0);
      if (rest > 0) row.litres = String(rest);
    }
    draw();
  });
  body.addEventListener('input', e => { const tr = e.target.closest('tr'); if (!tr || !e.target.matches('[data-sj-row-qty]')) return; rows[+tr.dataset.i].litres = e.target.value; calc(); });
  body.addEventListener('click', e => { const b = e.target.closest('[data-sj-del]'); if (!b) return; rows.splice(+b.closest('tr').dataset.i, 1); draw(); });
  $('[data-sj-add]').addEventListener('click', () => { rows.push({ storage: '', litres: '' }); draw(); body.querySelector('tr:last-child select')?.focus(); });
  // On Post, the storage rows must add up to the Diesel Qty.
  form?.addEventListener('submit', e => {
    calc();
    const action = e.submitter?.value;
    if (action === 'Save draft') return;
    const total = JSON.parse(hidden.value).reduce((s, row) => s + row.litres, 0);
    if (!JSON.parse(hidden.value).length || Math.abs(r3(total) - num(qty.value)) >= 0.0005) {
      e.preventDefault(); e.stopImmediatePropagation();
      const note = $('[data-sj-left]'); note.textContent = 'Storage qty must equal the Diesel Qty of ' + fmt(num(qty.value), 3) + ' L'; note.className = 'sj-left bad';
      body.querySelector('select')?.focus();
    }
  }, true);
  draw();
}

// Attachments: chosen files are listed before saving; a saved file can be removed or downloaded from its link.
{
  const box = document.querySelector('[data-sj-files]'), input = box?.querySelector('input[type=file][name=attachments]'), list = box?.querySelector('[data-sj-file-list]');
  if (box && input && list) {
    const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    const draw = () => {
      const saved = JSON.parse(input.dataset.saved || '[]');
      list.innerHTML = saved.map(file => `<li data-file="${esc(file.id)}"><a href="/entries/file/${esc(file.id)}" download>${esc(file.name)}</a><button type="button" class="sj-file-x" data-sj-file-remove title="Remove this file">Remove</button></li>`).join('')
        + [...input.files].map(file => `<li class="sj-file-new"><span>${esc(file.name)}</span><small>to upload on save</small></li>`).join('');
      list.querySelectorAll('.sj-file-new').forEach((item, index) => { if (globalThis.dieselAttachments) item.append(globalThis.dieselAttachments.see(input.files[index], input.files[index].name)); });
    };
    input.addEventListener('change', draw);
    list.addEventListener('click', event => {
      const item = event.target.closest('[data-sj-file-remove]')?.closest('li');
      if (!item) return;
      input.dataset.saved = JSON.stringify(JSON.parse(input.dataset.saved || '[]').filter(file => file.id !== item.dataset.file));
      draw();
    });
  }
}
