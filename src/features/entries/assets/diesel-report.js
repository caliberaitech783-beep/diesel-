// Any report of diesel-reports/: quick dates, search, sort, print, and the Excel file with its filters at the top.
const root = document.getElementById('diesel-report');
const data = JSON.parse(document.getElementById('dr-data').textContent), { rows, columns } = data;
const numeric = column => /^n\d?$/.test(column.type ?? ''), form = root.querySelector('form');
const dmy = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value.split('-').reverse().join('-') : value ?? '';
for (const button of root.querySelectorAll('.dr-quick button')) button.addEventListener('click', () => { form.elements.from.value = button.dataset.from; form.elements.to.value = button.dataset.to; form.requestSubmit(form.querySelector('[name=show]')); });
const body = root.querySelector('.dr-table tbody'), lines = body ? [...body.querySelectorAll('tr[data-at]')] : [];
document.getElementById('dr-search')?.addEventListener('input', event => { const words = event.target.value.toLowerCase().split(/\s+/).filter(Boolean);
  for (const line of lines) { const text = line.textContent.toLowerCase(); line.hidden = !words.every(word => text.includes(word)); } });
let key = '', dir = 1;
for (const head of root.querySelectorAll('.dr-table th[data-sort]')) {
  const sort = () => { const k = head.dataset.sort; dir = key === k ? -dir : 1; key = k;
    // Period totals stay below the lines they add up; an empty value goes last either way.
    const value = line => rows[line.dataset.at][k], empty = x => x === null || x === undefined || x === '';
    body.append(...lines.toSorted((a, b) => { const x = value(a), y = value(b), t = Number(Boolean(rows[a.dataset.at].total)) - Number(Boolean(rows[b.dataset.at].total)); if (t) return t; if (empty(x) || empty(y)) return Number(empty(x)) - Number(empty(y));
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })) * dir; }));
    for (const th of root.querySelectorAll('.dr-table th')) th.removeAttribute('aria-sort'); head.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending'); };
  head.addEventListener('click', sort); head.addEventListener('keydown', event => { if (event.key === 'Enter') sort(); });
}
document.querySelector('[data-dr-print]')?.addEventListener('click', () => window.print());
document.querySelector('[data-dr-excel]')?.addEventListener('click', async () => {
  const XLSX = await import('/masters/item-files/xlsx.mjs');
  const head = columns.map(column => (column.group ? column.group + ' ' : '') + column.label);
  const cells = rows.map(row => columns.map(column => numeric(column) ? row[column.key] ?? '' : column.type === 'date' ? dmy(row[column.key]) : row[column.key] ?? ''));
  const count = rows.filter(row => !row.total), total = data.totals.length ? [columns.map((column, at) => data.totals.includes(column.key) ? Math.round(count.reduce((sum, row) => sum + (Number(row[column.key]) || 0), 0) * 100) / 100 : at ? '' : 'Total')] : [];
  const sheet = XLSX.utils.aoa_to_sheet([[data.title], [data.chosen.join('   ·   ')], [], head, ...cells, ...total]);
  sheet['!cols'] = columns.map((column, at) => ({ wch: Math.min(40, Math.max(head[at].length, ...cells.slice(0, 300).map(row => String(row[at] ?? '').length)) + 2) }));
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, data.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)); XLSX.writeFile(book, data.title.replace(/[^A-Za-z0-9 _.-]+/g, ' ').replace(/\s+/g, ' ') + '.xlsx');
});
