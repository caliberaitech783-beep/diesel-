// Payment Advice Report: search, sort, the By party view, and the Excel download of the filtered report.
const root = document.getElementById('par');
const { rows, filters } = JSON.parse(document.getElementById('par-data').textContent);
const body = root.querySelector('.par-table tbody'), search = document.getElementById('par-search');
search?.addEventListener('input', () => {
  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  for (const line of body?.rows ?? []) line.hidden = words.length > 0 && !words.every(word => line.textContent.toLowerCase().includes(word));
});
let key = '', dir = 1;
for (const head of root.querySelectorAll('.par-table th[data-sort]')) head.addEventListener('click', () => {
  const k = head.dataset.sort; dir = key === k ? -dir : 1; key = k;
  const index = [...head.parentElement.children].indexOf(head), lines = [...body.rows];
  const order = lines.map((line, at) => ({ line, row: rows[Number(line.dataset.at ?? at)] }));
  order.sort((a, b) => { const x = a.row?.[k] ?? '', y = b.row?.[k] ?? ''; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir; });
  order.forEach(({ line }, at) => body.append(line));
  for (const th of head.parentElement.children) th.removeAttribute('aria-sort');
  head.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending'); void index;
});
body && [...body.rows].forEach((line, at) => { line.dataset.at = at; });
for (const button of root.querySelectorAll('[data-view]')) button.addEventListener('click', () => {
  for (const other of root.querySelectorAll('[data-view]')) other.classList.toggle('on', other === button);
  for (const pane of root.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== button.dataset.view;
});
const dmy = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('-') : (iso || '');
document.getElementById('par-excel')?.addEventListener('click', async () => {
  const XLSX = await import('/masters/item-files/xlsx.mjs');
  const head = ['Advice No', 'Date', 'Site', 'Party', 'GSTIN', 'PO No', 'Bill No', 'Amount', 'TDS %', 'TDS', 'Net paid', 'Mode', 'Paying bank', 'UTR No', 'Payment date', 'Voucher No', 'Status', 'Days waiting', 'Made by', 'Approved by', 'Paid by', 'Narration'];
  const lines = rows.map(r => [r.no, dmy(r.date), r.site, r.party, r.gstin, r.po, r.bill, r.amount, r.tdsRate || '', r.tds, r.net, r.mode, r.bank, r.utr, dmy(r.paidOn), r.voucher, r.statusLabel, r.days ?? '', r.maker, r.approver, r.payer, r.narration]);
  const names = { company: 'Company', party: 'Party', status: 'Status', mode: 'Mode', bank: 'Paying bank', from: 'From Date', to: 'To Date', ref: 'PO / bill', min: 'Amount from', max: 'Amount to', user: 'User' };
  const shown = Object.entries(names).filter(([k]) => filters[k]?.length).map(([k, n]) => n + ': ' + (k === 'from' || k === 'to' ? dmy(filters[k]) : [filters[k]].flat().join(', ')));
  const sheet = XLSX.utils.aoa_to_sheet([['Payment Advice Report'], [shown.join('   ·   ') || 'All payment advices'], [], head, ...lines]);
  sheet['!cols'] = [26, 12, 20, 30, 18, 26, 26, 14, 8, 12, 14, 9, 20, 18, 12, 26, 18, 10, 18, 18, 18, 40].map(wch => ({ wch }));
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Payment Advices');
  XLSX.writeFile(book, 'Payment Advice Report.xlsx');
});
