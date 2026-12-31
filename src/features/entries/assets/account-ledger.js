// Account Ledger: 25 vouchers a page with |< Page Up Page Down >| (and the keys), double-click or Enter opens the voucher,
// Print, and the Excel download of what is shown.
const root = document.getElementById('al');
const entries = [...(root?.querySelectorAll('.al-entry') ?? [])], size = 25, pages = Math.max(1, Math.ceil(entries.length / size));
let at = 0;
function show(next) {
  at = Math.min(pages - 1, Math.max(0, next));
  entries.forEach((entry, index) => entry.classList.toggle('al-hidden', Math.floor(index / size) !== at));
  const label = document.getElementById('al-page'); if (label) label.textContent = 'Page ' + (at + 1) + ' of ' + pages;
}
if (entries.length) show(0);
root?.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => show({ first: 0, prev: at - 1, next: at + 1, last: pages - 1 }[button.dataset.page])));
document.addEventListener('keydown', event => {
  if (!entries.length || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
  if (event.key === 'PageDown') { event.preventDefault(); show(at + 1); }
  if (event.key === 'PageUp') { event.preventDefault(); show(at - 1); }
  if (event.key === 'Home' && event.ctrlKey) { event.preventDefault(); show(0); }
  if (event.key === 'End' && event.ctrlKey) { event.preventDefault(); show(pages - 1); }
});
for (const entry of entries) {
  entry.addEventListener('dblclick', () => { location.href = entry.dataset.href; });
  entry.addEventListener('keydown', event => { if (event.key === 'Enter') location.href = entry.dataset.href; });
}
// The For Location box is used only when ticked.
const tick = root?.querySelector('input[name=forLocation]'), place = root?.querySelector('select[name=location]');
tick?.addEventListener('change', () => { if (!tick.checked && place && place.selectedOptions.length) { for (const option of place.options) option.selected = false; place.dispatchEvent(new Event('change')); } });
place?.addEventListener('change', () => { if (place.selectedOptions.length && tick) tick.checked = true; });
document.getElementById('al-print')?.addEventListener('click', () => { entries.forEach(entry => entry.classList.remove('al-hidden')); window.print(); show(at); });
const dmy = iso => iso ? iso.split('-').reverse().join('-') : '';
document.getElementById('al-excel')?.addEventListener('click', async () => {
  const data = JSON.parse(document.getElementById('al-data').textContent), XLSX = await import('/masters/item-files/xlsx.mjs');
  const side = value => value > 0 ? [value, ''] : value < 0 ? ['', -value] : ['', ''];
  const rows = [['Account Ledger'], [data.title], ['From ' + dmy(data.from) + ' to ' + dmy(data.to) + (data.location ? ' · ' + data.location : '')], [],
    ['Date', 'Location', 'Account', 'Voucher No. / Party Bill No', 'Amount Dr', 'Amount Cr', 'Balance Dr', 'Balance Cr', 'Narration'],
    ['', '', 'B/F', '', ...side(data.opening), ...side(data.opening), ''],
    ...data.rows.map(row => [dmy(row.day), row.location, row.account, row.voucher + (row.bill ? ' / ' + row.bill : ''), row.dr || '', row.cr || '', ...side(row.balance), row.narration]),
    ['', '', 'Total (Excluding Opening)', '', data.debit, data.credit, '', '', ''],
    ['', '', 'Total (Including Opening)', '', Math.max(data.opening, 0) + data.debit, Math.max(-data.opening, 0) + data.credit, ...side(data.closing), '']];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [10, 18, 38, 30, 16, 16, 16, 16, 60].map(wch => ({ wch }));
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Account Ledger');
  XLSX.writeFile(book, 'Account Ledger.xlsx');
});
