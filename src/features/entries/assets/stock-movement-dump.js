// Report Stock Movement Dump: search within the lines shown, and the Excel download of the filtered report.
const root = document.getElementById('smd');
const { rows, filters } = JSON.parse(document.getElementById('smd-data').textContent);
const search = document.getElementById('smd-search'), body = root.querySelector('.smd-table tbody');
search?.addEventListener('input', () => {
  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  for (const line of body.rows) line.hidden = words.length > 0 && !words.every(word => line.textContent.toLowerCase().includes(word));
});
const dmy = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('-') : iso;
document.getElementById('smd-excel')?.addEventListener('click', async () => {
  const XLSX = await import('/masters/item-files/xlsx.mjs');
  const head = ['Stock Date', 'Document No', 'Doctype', 'Voucher No', 'Module', 'Location', 'Storage Location', 'Item', 'Quantity', 'Amount', 'Rate'];
  const lines = rows.map(row => [dmy(row.date), row.document, row.doctype, row.voucher, row.module, row.location, row.storage, row.item, row.quantity, row.amount, row.rate]);
  const shown = Object.entries({ Company: filters.company, 'Storage Location': filters.storage, Item: filters.item, 'From Date': dmy(filters.from), 'To Date': dmy(filters.to), Doctype: filters.doctype }).map(([name, value]) => name + ': ' + ([value].flat().join(', ') || 'All'));
  const sheet = XLSX.utils.aoa_to_sheet([['Report Stock Movement Dump'], [shown.join('   ·   ')], [], head, ...lines]);
  sheet['!cols'] = [12, 26, 12, 26, 20, 22, 30, 22, 12, 14, 12].map(wch => ({ wch }));
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Stock Movement Dump');
  XLSX.writeFile(book, 'Report Stock Movement Dump.xlsx');
});
