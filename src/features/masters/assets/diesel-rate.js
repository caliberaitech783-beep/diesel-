import { rateSheet, discountTypes } from './diesel-rate-formula.mjs';

const control = key => document.querySelector('[data-field-key="' + key + '"]');
const hintOf = input => input && document.getElementById(input.id + '-hint');
const inputs = { basic: control('basic-rate'), discount: control('rate-discount'), excise: control('excise-duty'), additionalExcise: control('additional-excise'),
  specialExcise: control('special-excise'), aid: control('aid'), cstRate: control('cst-percent'), discountType: control('rate-discount-type'), postSaleDiscount: control('post-sale-discount'),
  freight: control('transport-rate') };
const basis = document.querySelector('[name="Price basis (EXMI / Delivered)"]');
const from = document.querySelector('[name="Effective from"]'), to = document.querySelector('[name="Effective to"]');
const outputs = { cst: control('cst'), landed: control('worked-out-rate'), gross: control('landed-cost'), net: control('net-landed-cost') };
const landedNote = hintOf(outputs.landed), landedInstruction = landedNote?.textContent ?? '';
const cstNote = hintOf(outputs.cst), cstInstruction = cstNote?.textContent ?? '';
const breakup = document.getElementById('rm-breakup');
const f4 = n => (Number(n) || 0).toFixed(4);
const f5 = n => (Number(n) || 0).toFixed(5);
const num = input => parseFloat(input?.value) || 0;
const say = (input, text, bad = false) => { const note = hintOf(input); if (note) { note.textContent = text || ' '; note.classList.toggle('rm-bad', bad); } };
if (inputs.cstRate) inputs.cstRate.placeholder = 'e.g. 14.9';

// Landed Rate and the landed costs follow the boxes above them as they are typed.
function showRates() {
  const type = inputs.discountType?.value ?? '', delivered = basis?.value === 'Delivered';
  if (inputs.freight && basis) {
    // A Delivered price includes freight, so its box is closed and emptied.
    if (delivered && !inputs.freight.disabled) inputs.freight.value = '';
    if (!inputs.freight.closest('fieldset:disabled')) inputs.freight.disabled = delivered || basis.disabled;
    say(inputs.freight, delivered ? 'Not applicable for Delivered basis.' : '');
  }
  if (basis) say(basis, basis.value === 'EXMI' ? 'Ex-depot price; freight added separately.' : delivered ? 'Delivered at site; freight included in rate.' : '');
  if (inputs.postSaleDiscount && inputs.discountType && !inputs.discountType.disabled) {
    // The discount amount opens once its type is chosen.
    const typed = inputs.postSaleDiscount.value.trim() !== '';
    inputs.postSaleDiscount.disabled = !type && !typed;
    say(inputs.postSaleDiscount, !type && typed ? 'Select discount type to apply.' : '', !type && typed);
  }
  if (inputs.discountType) say(inputs.discountType, type === 'Post sale' ? 'Discount received after sale (credit note from supplier).' : type === 'Delivered' ? 'Discount given on the invoice at delivery.' : '');
  const values = Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input?.value]));
  values.basis = basis?.value;
  const result = rateSheet(values);
  for (const [name, output] of Object.entries(outputs)) if (output) output.value = result ? (name === 'cst' ? f4 : f5)(result[name]) : '';
  if (landedNote) landedNote.textContent = result && !breakup ? `₹${f5(result.landed)} per litre` : landedInstruction;
  const duties = num(inputs.basic) + num(inputs.excise) + num(inputs.additionalExcise) + num(inputs.specialExcise) + num(inputs.aid);
  if (cstNote) cstNote.textContent = result && inputs.cstRate?.value ? `${num(inputs.cstRate)}% of ₹ ${f4(duties)} = ₹ ${f4(duties * num(inputs.cstRate) / 100)} → rounded ₹ ${f4(result.cst)}` : cstInstruction;
  if (breakup) {
    const disc = num(inputs.postSaleDiscount), freight = delivered ? 0 : num(inputs.freight);
    breakup.innerHTML = result ? [['Basic', num(inputs.basic)], ['− Disc. on basic', num(inputs.discount)], ['+ Excise', num(inputs.excise)], ['+ Addl. Excise', num(inputs.additionalExcise)],
      ['+ SAED', num(inputs.specialExcise)], ['+ AID', num(inputs.aid)], ['+ VAT ' + num(inputs.cstRate) + '%', result.cst], ['= Landed', result.landed],
      ['− VAT (not in landed cost)', result.cst], ['− Discount' + (type ? ' (' + type + ')' : ''), disc], ['= Gross Landed', result.gross], ['+ Freight', freight], ['= Net Landed', result.net]]
      .map(([label, value]) => `<span>${label}: <b>${/Landed/.test(label) ? f5(value) : f4(value)}</b></span>`).join('<span class="rm-pipe">|</span>')
      : `<span class="field-hint">${inputs.basic?.value ? 'Check the figures: a rate cannot be negative and the landed cost must stay above 0.' : 'Enter Basic rate to see the cost break-up.'}</span>`;
  }
}
// Effective to must be on or after Effective from.
function checkDates() {
  if (!from || !to) return;
  const ok = !to.value || !from.value || to.value >= from.value;
  to.setCustomValidity(ok ? '' : 'Effective to must be on or after Effective from.');
  say(to, ok ? 'Blank = valid until next rate.' : 'Effective to must be on or after Effective from.', !ok);
}
for (const input of [...Object.values(inputs), basis].filter(Boolean)) {
  input.addEventListener('input', showRates);
  input.addEventListener('change', showRates);
}
for (const input of [from, to].filter(Boolean)) input.addEventListener('change', checkDates);
window.addEventListener('pageshow', () => { showRates(); checkDates(); });
showRates(); checkDates();

// Depot: the chosen supplier's depots from the Depot Master. With depots on file one of them must be chosen;
// a supplier with none there can have its depot typed.
const supplier = control('rate-supplier'), depot = control('rate-depot'), depotMap = document.querySelector('[data-depot-map]');
let showDepots = () => {};
if (supplier && depot && depotMap && depot.list) {
  const rows = JSON.parse(depotMap.value || '[]'), same = (first, second) => first.trim().toLowerCase() === second.trim().toLowerCase();
  const saved = depot.value;
  showDepots = () => {
    const mine = [...new Set(rows.filter(row => same(row.supplier, supplier.value)).map(row => row.depot))];
    depot.list.replaceChildren(...mine.map(name => new Option(name, name)));
    const typed = depot.value.trim(), match = mine.find(name => same(name, typed));
    // The master's own spelling is kept, whatever case was typed.
    if (match && match !== depot.value) { depot.value = match; depot.dispatchEvent(new Event('input', { bubbles: true })); }
    depot.placeholder = !supplier.value.trim() ? 'Choose the supplier first' : mine.length ? 'Select depot' : 'No depot in the Depot Master; type it';
    // A depot saved before this rule stays until it is changed.
    depot.setCustomValidity(mine.length && typed && !match && typed !== saved ? 'Choose one of this supplier’s depots from the Depot Master: ' + mine.join(', ') + '.' : '');
  };
  for (const type of ['input', 'change']) { supplier.addEventListener(type, showDepots); depot.addEventListener(type, showDepots); }
  showDepots();
}

/* ===== The rate register and the footer buttons ===== */
const page = document.querySelector('[data-rate-master]');
if (page) {
  const register = JSON.parse(document.getElementById('rm-register').textContent);
  const body = document.getElementById('rm-body'), text = document.getElementById('rm-ftext'), state = document.getElementById('rm-fstatus');
  const home = document.querySelector('#record-form')?.dataset.recordHome ?? location.pathname + location.search;
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const dmy = d => d ? d.split('-').reverse().join('-') : '';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const v = (row, key) => row.values?.[key] ?? '';
  const status = row => { const t = today(); if (v(row, 'Effective from') > t) return 'Future'; if (v(row, 'Effective to') && v(row, 'Effective to') < t) return 'Expired'; return 'Active'; };
  const link = id => { const url = new URL(home, location.origin); url.searchParams.set('id', id); return url.pathname + url.search; };
  const vatOf = (row, name) => v(row, 'VAT ' + name) !== '' ? v(row, 'VAT ' + name) : v(row, 'CST ' + name);
const cst = row => vatOf(row, '(%)') !== '' ? vatOf(row, '(%)') : vatOf(row, '(₹/Ltr)') !== '' ? '14.9' : '';
  function render() {
    const q = (text.value || '').toLowerCase(), wanted = state.value;
    const line = row => [v(row, 'Supplier'), v(row, 'Depot'), v(row, 'Location'), row.code].join(' ');
    const list = register.filter(row => (!q || (globalThis.dieselSmart ? globalThis.dieselSmart.match(line(row), q) : line(row).toLowerCase().includes(q))) && (!wanted || status(row) === wanted))
      .sort((a, b) => v(b, 'Effective from').localeCompare(v(a, 'Effective from')));
    document.getElementById('rm-count').textContent = `${list.length} of ${register.length} rate(s)`;
    body.innerHTML = list.length ? list.map(row => { const s = status(row); return `<tr>
      <td><b>${esc(row.code)}</b></td><td>${esc(v(row, 'Location') || '-')}</td><td>${esc(v(row, 'Supplier'))}</td><td>${esc(v(row, 'Depot'))}</td><td>${esc(v(row, 'Price basis (EXMI / Delivered)'))}</td>
      <td>${dmy(v(row, 'Effective from'))}</td><td>${v(row, 'Effective to') ? dmy(v(row, 'Effective to')) : 'Open'}</td>
      ${['Basic rate (₹/Ltr)', 'Discount (₹/Ltr) on Basic price', 'Excise duty (₹/Ltr)', 'Additional Excise duty (₹/Ltr)', 'Special Additional Excise duty (₹/Ltr)', 'AID (₹/Ltr)'].map(key => `<td class="n">${f4(v(row, key))}</td>`).join('')}
      <td class="n">${esc(cst(row))}</td><td class="n">${f4(vatOf(row, '(₹/Ltr)'))}</td><td class="n"><b>${f5(v(row, 'Landed Rate (₹/Ltr)'))}</b></td>
      <td class="n">${f4(v(row, 'Discount amount (₹/Ltr)'))}</td><td class="n">${f4(v(row, 'Freight rate (₹/Ltr)'))}</td><td class="n"><b>${f5(v(row, 'Net landed cost (₹/Ltr)'))}</b></td>
      <td><span class="rm-tag ${s === 'Active' ? 'a' : s === 'Future' ? 'f' : 'x'}">${s}</span></td>
      <td class="rm-links"><a class="rm-lnk" href="${esc(link(row.id))}">Edit</a><button type="button" class="rm-lnk" data-copy="${esc(row.id)}">Copy</button><a class="rm-lnk d" href="${esc(link(row.id))}&amp;delete=1">Delete</a></td></tr>`; }).join('')
      : `<tr><td colspan="21" class="rm-empty">${register.length ? 'No rates match this search' : 'No rates saved yet'}</td></tr>`;
  }
  text.addEventListener('input', render); state.addEventListener('change', render); render();
  // A new rate starts effective from today, as on the template.
  if (from && !from.value && !document.getElementById('record-form')?.dataset.record) { from.value = today(); checkDates(); }

  const msg = document.querySelector('.rm-msg');
  const note = (words, kind = 'w') => { if (!msg) return; msg.textContent = words; msg.dataset.kind = kind; delete msg.dataset.error; delete msg.dataset.saved; msg.scrollIntoView({ block: 'center' }); };
  // Copy a rate into this form: the same supplier, depot and figures, effective from today. Saving makes it a new rate.
  function copy(row) {
    const form = document.getElementById('record-form');
    if (!form || form.dataset.record) { location.assign(new URL(home, location.origin).pathname + new URL(home, location.origin).search + '&new=1&copy=' + encodeURIComponent(row.id)); return; }
    for (const [key, value] of Object.entries(row.values ?? {})) {
      const box = form.querySelector(`[name="${CSS.escape(key)}"]`);
      if (!box || box.type === 'file') continue;
      box.disabled = false; box.value = value ?? '';
    }
    const percent = form.querySelector('[name="VAT (%)"]'); if (percent && !percent.value) percent.value = cst(row);
    if (from) from.value = today(); if (to) to.value = '';
    showDepots(); showRates(); checkDates();
    note(`Copied from ${row.code}. Change the rates and Effective from, then Save Rate.`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  body.addEventListener('click', event => { const button = event.target.closest('[data-copy]'); if (!button) return; const row = register.find(item => item.id === button.dataset.copy); if (row) copy(row); });
  document.querySelector('[data-rm-copy-last]')?.addEventListener('click', () => {
    const name = (supplier?.value ?? '').trim().toLowerCase();
    const last = register.filter(row => !name || v(row, 'Supplier').trim().toLowerCase() === name).sort((a, b) => v(b, 'Effective from').localeCompare(v(a, 'Effective from')))[0];
    if (!last) { note(name ? 'No earlier rate found for this supplier.' : 'No earlier rate found.'); return; }
    copy(last);
  });
  document.querySelector('[data-rm-print]')?.addEventListener('click', () => window.print());
  document.querySelector('[data-rm-cancel]')?.addEventListener('click', event => { if (!confirm('Clear the form?')) event.preventDefault(); });
  const here = new URL(location.href);
  const copied = here.searchParams.get('copy'), source = copied && register.find(row => row.id === copied);
  if (source) { here.searchParams.delete('copy'); history.replaceState(null, '', here); copy(source); }
  // Delete in the register opens the rate and asks for the reason, as for any record.
  if (here.searchParams.get('delete') === '1') { here.searchParams.delete('delete'); history.replaceState(null, '', here); setTimeout(() => document.querySelector('[data-delete-record]')?.click(), 50); }
}
