// On a phone each record of a list is a card (mobile.css). A card has no heading row, so every value carries the name of its
// column. A table whose rows do not match its headings keeps its own look.
{
  const label = table => {
    // A second heading row holds the boxes that filter a column; the names are in the first.
    const heads = [...table.tHead?.rows[0]?.cells ?? []];
    if (!heads.length || heads.some(cell => cell.colSpan > 1 || cell.rowSpan > 1)) return;
    const names = heads.map(cell => (cell.classList.contains('pick') ? '' : cell.textContent).trim().replace(/\s+/g, ' '));
    for (const row of [...table.tBodies].flatMap(body => [...body.rows])) {
      if (row.cells.length !== names.length) continue;
      row.classList.add('m-card');
      [...row.cells].forEach((cell, index) => { if (names[index]) cell.dataset.label = names[index]; });
    }
  };
  const all = () => document.querySelectorAll('.scroll table').forEach(label);
  all();
  // Lists that are filled after the page opens.
  for (const box of document.querySelectorAll('.scroll')) new MutationObserver(all).observe(box, { childList: true, subtree: true });
}
