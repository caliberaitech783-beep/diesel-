// Inventory opening: an editable grid of openings, one per storage location, filled by hand or from Excel, then saved.
// The spreadsheet reader served to every page (src/features/masters/item-file-assets.mjs), loaded only when needed.
const fileAssets = '/masters/item-files/';

const root = document.getElementById('io');
const data = JSON.parse(document.getElementById('io-data').textContent);
const grid = root.querySelector('#io-grid tbody'), saved = root.querySelector('#io-saved');
const errorBox = root.querySelector('#io-error'), status = root.querySelector('#io-status');
const locations = [...new Set(data.storages.map(row => row.loc))].sort();
const columns = ['Location', 'Storage location', 'Opening as on (dd-mm-yyyy)', 'Quantity', 'Unit (L/KL)', 'Rate (₹/unit)', 'Amount (₹)', 'Remarks'];
let openings = data.openings;

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = value => Number(String(value ?? '').replace(/,/g, '').trim());
const inr = (value, digits = 2) => Number.isFinite(value) ? value.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '';
const qtyText = value => Number.isFinite(value) ? value.toLocaleString('en-IN', { maximumFractionDigits: 4 }) : '';
const dmy = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('-') : iso;
const option = (value, label, on) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(label)}</option>`;
const storagesOf = loc => data.storages.filter(row => row.loc === loc);
const savedFor = (loc, code) => openings.find(row => row.location === loc && row.storage === code);

function storageOptions(loc, chosen) {
  return option('', loc ? 'Choose storage' : 'Choose the location first', !chosen)
    + storagesOf(loc).map(row => option(row.code, row.code + (row.name ? ' · ' + row.name : '') + (savedFor(loc, row.code) ? ' (has an opening)' : ''), row.code === chosen)).join('');
}

function addLine(row = {}) {
  const tr = document.createElement('tr');
  const loc = row.location ?? (locations.length === 1 ? locations[0] : '');
  tr.innerHTML = `<td class="io-n"></td>
    <td><select data-k="location" required>${option('', 'Choose location', !loc)}${locations.map(name => option(name, name, name === loc)).join('')}</select></td>
    <td><select data-k="storage" required>${storageOptions(loc, row.storage ?? '')}</select></td>
    <td><input value="${esc(data.item)}" readonly tabindex="-1" class="io-item"></td>
    <td><input type="date" data-k="date" value="${esc(row.date ?? data.today)}" max="${esc(data.today)}" required></td>
    <td><input data-k="quantity" inputmode="decimal" class="io-num" value="${esc(row.quantity ?? '')}" placeholder="0" required></td>
    <td><select data-k="unit">${data.units.map(unit => option(unit, unit, unit === (row.unit ?? 'L'))).join('')}</select></td>
    <td><input data-k="rate" inputmode="decimal" class="io-num" value="${esc(row.rate ?? '')}" placeholder="0.00000"></td>
    <td><input data-k="amount" inputmode="decimal" class="io-num" value="${esc(row.amount ?? '')}" placeholder="Qty × Rate"></td>
    <td><input data-k="remarks" maxlength="300" value="${esc(row.remarks ?? '')}" placeholder="Optional"></td>
    <td><button type="button" class="io-x" aria-label="Remove this line" title="Remove line">×</button></td>`;
  grid.append(tr);
  work(tr, row.amount && !row.rate ? 'amount' : undefined, true);
  return tr;
}

const field = (tr, key) => tr.querySelector(`[data-k="${key}"]`);
// Amount follows Quantity × Rate whenever the quantity or the rate changes. An amount typed by hand is left as typed
// while typing, and when the box is left the rate is worked back from it (Amount ÷ Quantity).
function work(tr, changed, done) {
  const qty = num(field(tr, 'quantity').value), rate = field(tr, 'rate'), amount = field(tr, 'amount');
  if (changed === 'amount') {
    if (done && qty > 0 && num(amount.value) > 0) { rate.value = (Math.round(num(amount.value) / qty * 1e5) / 1e5).toFixed(5); amount.value = inr(num(amount.value)); }
  } else if (qty > 0 && num(rate.value) > 0) amount.value = inr(Math.round(qty * num(rate.value) * 100) / 100);
  else if (changed === 'rate' || changed === 'quantity') amount.value = '';
  totals();
}

function totals() {
  let litres = 0, value = 0, lines = 0;
  [...grid.rows].forEach((tr, index) => {
    tr.cells[0].textContent = index + 1;
    const qty = num(field(tr, 'quantity').value), amount = num(field(tr, 'amount').value);
    if (qty > 0) { litres += field(tr, 'unit').value === 'KL' ? qty * 1000 : qty; lines++; }
    if (amount > 0) value += amount;
  });
  root.querySelector('#io-tq').textContent = litres ? qtyText(Math.round(litres * 1e4) / 1e4) : '';
  root.querySelector('#io-ta').textContent = value ? inr(value) : '';
  root.querySelector('#io-tr').textContent = litres && value ? (value / litres).toFixed(5) + ' /L' : '';
  status.textContent = lines ? lines + ' line' + (lines === 1 ? '' : 's') + ' ready to save.' : 'Add a line for each storage location, or upload the Excel template.';
}

grid.addEventListener('input', event => { const tr = event.target.closest('tr'); if (tr) work(tr, event.target.dataset.k); });
grid.addEventListener('change', event => {
  const tr = event.target.closest('tr');
  if (!tr) return;
  if (event.target.dataset.k === 'location') field(tr, 'storage').innerHTML = storageOptions(event.target.value, '');
  // A storage that already has an opening brings its saved figures in, ready to change.
  if (event.target.dataset.k === 'storage') {
    const had = savedFor(field(tr, 'location').value, event.target.value);
    if (had) for (const key of ['date', 'quantity', 'unit', 'rate', 'remarks']) field(tr, key).value = had[key] ?? '';
  }
  work(tr, event.target.dataset.k, true);
});
grid.addEventListener('click', event => {
  if (!event.target.closest('.io-x')) return;
  event.target.closest('tr').remove();
  if (!grid.rows.length) addLine();
  totals();
});
root.querySelector('#io-add').addEventListener('click', () => addLine().querySelector('select').focus());

function showError(message) { errorBox.hidden = !message; errorBox.textContent = message ?? ''; }

function drawSaved() {
  const words = root.querySelector('#io-search').value.trim().toLowerCase();
  const rows = openings.filter(row => !words || (row.location + ' ' + row.storage + ' ' + (row.storageName ?? '')).toLowerCase().includes(words));
  saved.innerHTML = rows.length ? rows.map(row => `<tr><td>${esc(row.location)}</td><td><b>${esc(row.storage)}</b>${row.storageName ? ' · ' + esc(row.storageName) : ''}</td><td>${esc(dmy(row.date))}</td>
    <td class="io-r">${esc(qtyText(row.quantity))}</td><td>${esc(row.unit)}</td><td class="io-r">${esc(Number(row.rate).toFixed(5))}</td><td class="io-r">${esc(inr(row.amount))}</td>
    <td>${esc(row.remarks ?? '')}</td><td class="io-by">${esc(row.updatedBy || row.createdBy || '—')}</td>
    <td class="io-acts"><button type="button" class="io-link" data-edit="${esc(row.site)}|${esc(row.storage)}">Edit</button><button type="button" class="io-link io-del" data-del="${esc(row.site)}|${esc(row.storage)}">Delete</button></td></tr>`).join('')
    : `<tr><td colspan="10" class="io-empty">${openings.length ? 'Nothing matches that search.' : 'No openings saved yet.'}</td></tr>`;
}
root.querySelector('#io-search').addEventListener('input', drawSaved);
saved.addEventListener('click', async event => {
  const edit = event.target.closest('[data-edit]'), del = event.target.closest('[data-del]');
  const pick = key => { const [site, storage] = key.split('|'); return openings.find(row => row.site === site && row.storage === storage); };
  if (edit) {
    const row = pick(edit.dataset.edit);
    if (!row) return;
    const blank = [...grid.rows].find(tr => !field(tr, 'storage').value && !field(tr, 'quantity').value);
    if (blank) blank.remove();
    const tr = addLine(row);
    tr.scrollIntoView({ block: 'center' });
    field(tr, 'quantity').focus();
  }
  if (del) {
    const row = pick(del.dataset.del);
    if (!row || !confirmDelete(row)) return;
    const response = await fetch('/entries/inventory-opening/delete', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ site: row.site, storage: row.storage }) });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) return showError(answer.error ?? 'The opening was not deleted. Try again.');
    showError(''); openings = answer.openings; drawSaved(); status.textContent = 'Deleted the opening of ' + row.storage + '.';
  }
});
const confirmDelete = row => window.confirm(`Delete the opening of ${row.storage} (${row.location})?`);

root.querySelector('#io-save').addEventListener('click', async () => {
  const rows = [...grid.rows].map(tr => Object.fromEntries(['location', 'storage', 'date', 'quantity', 'unit', 'rate', 'amount', 'remarks'].map(key => [key, field(tr, key).value.trim()])))
    .filter(row => row.storage || row.quantity || row.rate || row.amount);
  if (!rows.length) return showError('Add at least one opening line.');
  for (const row of rows) { row.quantity = row.quantity.replace(/,/g, ''); row.rate = row.rate.replace(/,/g, ''); row.amount = row.amount.replace(/,/g, ''); }
  const button = root.querySelector('#io-save');
  button.disabled = true; button.textContent = 'Saving…';
  try {
    const response = await fetch('/entries/inventory-opening', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ rows }) });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) return showError(answer.error ?? 'The openings were not saved. Try again.');
    showError(''); openings = answer.openings; drawSaved();
    grid.innerHTML = ''; addLine();
    status.textContent = 'Saved ' + answer.saved + ' opening' + (answer.saved === 1 ? '' : 's') + '. They are now in the stock book.';
  } finally { button.disabled = false; button.textContent = 'Save openings'; }
});

// Excel: the template has the grid's columns; an upload fills the grid to check before saving.
const xlsx = () => import(fileAssets + 'xlsx.mjs');
document.getElementById('io-template').addEventListener('click', async () => {
  const XLSX = await xlsx(), first = data.storages[0];
  const sheet = XLSX.utils.aoa_to_sheet([columns, [first?.loc ?? 'CMPL Nagpur', first?.code ?? 'T1', dmy(data.today), 10000, 'L', 92.28703, '', 'Dip reading 06:00']]);
  sheet['!cols'] = columns.map(name => ({ wch: Math.max(14, name.length + 2) }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Inventory opening');
  XLSX.writeFile(book, 'Inventory opening template.xlsx');
});
const isoOf = value => {
  if (value instanceof Date) return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const text = String(value ?? '').trim(), dm = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  return dm ? `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
};
document.getElementById('io-file').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const XLSX = await xlsx(), book = XLSX.read(await file.arrayBuffer(), { cellDates: true });
    const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { defval: '', raw: true });
    const pick = (row, ...names) => { const key = Object.keys(row).find(head => names.some(name => head.trim().toLowerCase().startsWith(name))); return key === undefined ? '' : row[key]; };
    const lines = rows.map(row => {
      const loc = String(pick(row, 'location')).trim(), code = String(pick(row, 'storage')).trim();
      const place = locations.find(name => name.toLowerCase() === loc.toLowerCase()) ?? loc;
      const storage = storagesOf(place).find(item => item.code.toLowerCase() === code.toLowerCase())?.code ?? code;
      const unit = String(pick(row, 'unit', 'uom')).trim().toUpperCase() === 'KL' ? 'KL' : 'L';
      return { location: place, storage, date: isoOf(pick(row, 'opening', 'date')) || data.today, quantity: String(pick(row, 'quantity', 'qty')).replace(/,/g, ''), unit,
        rate: String(pick(row, 'rate')).replace(/,/g, ''), amount: String(pick(row, 'amount', 'value')).replace(/,/g, ''), remarks: String(pick(row, 'remark')) };
    }).filter(line => line.location || line.storage || line.quantity);
    if (!lines.length) return showError('No lines were found in ' + file.name + '. Use the Excel template’s columns.');
    [...grid.rows].filter(tr => !field(tr, 'storage').value && !field(tr, 'quantity').value).forEach(tr => tr.remove());
    for (const line of lines) {
      const tr = addLine(line);
      // A location or storage the masters do not know stays visible so it can be fixed before saving.
      if (!locations.includes(line.location) || !storagesOf(line.location).some(item => item.code === line.storage)) {
        tr.classList.add('io-bad'); tr.title = `${line.storage || 'This storage'} at ${line.location || 'this location'} is not in the Storage Location Master. Choose it again.`;
      }
    }
    showError('');
    status.textContent = `Read ${lines.length} line${lines.length === 1 ? '' : 's'} from ${file.name}. Check them, then Save openings.`;
  } catch { showError('That file could not be read. Upload the Excel template (.xlsx).'); }
  finally { event.target.value = ''; }
});

addLine();
drawSaved();
