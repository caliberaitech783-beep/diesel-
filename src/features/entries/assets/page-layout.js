// Layout helpers every Diesel page shares.
// 1. A saved record's Linked documents strip moves up under the record's heading, where it is seen first.
// 2. Every register gets a filter box under each column heading: typing narrows the rows on this page at once, and the
//    total row then adds only the rows still shown (drafts and returned entries are left out, as in the server's total).
{
  const chain = document.querySelector('main .doc-chain');
  const head = document.querySelector('main .doc-head') ?? document.querySelector('main h1');
  if (chain && head) head.after(chain);

  // A saved record shows an empty box as "—", not the "Select…" or "e.g." hint of the form it was made in.
  for (const box of document.querySelectorAll('[data-locked] select, .record-locked select')) {
    const chosen = box.selectedOptions?.[0];
    if (!box.value && chosen) chosen.textContent = '—';
  }
  for (const box of document.querySelectorAll('[data-locked] input[placeholder], [data-locked] textarea[placeholder]')) if (!box.value) box.placeholder = '—';

  const amount = text => {
    const value = Number.parseFloat(String(text).replace(/[^0-9.-]/g, ''));
    return Number.isFinite(value) ? value : 0;
  };
  const figure = value => value.toLocaleString('en-IN', { maximumFractionDigits: 2 });

  for (const table of document.querySelectorAll('table.register-table')) {
    const headRow = table.tHead?.rows[0], body = table.tBodies[0];
    if (!headRow || !body || body.rows.length < 2) continue;
    const rows = [...body.rows];
    const filterRow = headRow.cloneNode(false);
    filterRow.className = 'column-filters';
    const boxes = [];
    [...headRow.cells].forEach((cell, index) => {
      const th = document.createElement('th');
      const name = cell.textContent.trim();
      if (name && !cell.classList.contains('pick') && !cell.classList.contains('row-actions-head')) {
        const box = Object.assign(document.createElement('input'), { type: 'search', placeholder: 'Filter', autocomplete: 'off' });
        box.setAttribute('aria-label', 'Filter ' + name);
        box.dataset.column = String(index);
        if (cell.classList.contains('number')) th.className = 'number';
        th.append(box);
        boxes.push(box);
      }
      filterRow.append(th);
    });
    headRow.after(filterRow);

    // Where each column sits in the total row, counting the cells a wide cell covers.
    const foot = table.tFoot?.rows[0];
    const footCells = new Map();
    if (foot) {
      let at = 0;
      for (const cell of foot.cells) {
        if (cell.classList.contains('number')) footCells.set(at, { cell, original: cell.textContent });
        at += cell.colSpan || 1;
      }
    }
    const label = foot?.cells[0], labelText = label?.innerHTML;
    const statusColumn = [...headRow.cells].findIndex(cell => cell.textContent.trim() === 'Status');
    const note = Object.assign(document.createElement('p'), { className: 'filter-note', hidden: true });
    note.setAttribute('aria-live', 'polite');
    table.closest('.scroll')?.before(note);

    const apply = () => {
      const wanted = boxes.map(box => [Number(box.dataset.column), box.value.trim().toLowerCase()]).filter(([, value]) => value);
      let shown = 0;
      for (const row of rows) {
        const keep = wanted.every(([column, value]) => (row.cells[column]?.textContent ?? '').toLowerCase().includes(value));
        row.hidden = !keep;
        if (keep) shown += 1;
      }
      note.hidden = !wanted.length;
      note.textContent = wanted.length ? `Showing ${shown} of ${rows.length} rows on this page.` : '';
      for (const [column, { cell, original }] of footCells) {
        if (!wanted.length) { cell.textContent = original; continue; }
        const counted = rows.filter(row => !row.hidden && !/Draft|Returned/.test(row.cells[statusColumn]?.textContent ?? ''));
        cell.textContent = figure(counted.reduce((total, row) => total + amount(row.cells[column]?.textContent), 0));
      }
      if (label) label.innerHTML = wanted.length ? `Total · ${shown} shown <small>drafts and returned entries not added</small>` : labelText;
    };
    for (const box of boxes) box.addEventListener('input', apply);
  }
}
