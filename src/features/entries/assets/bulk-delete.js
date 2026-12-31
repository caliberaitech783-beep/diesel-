// Ticks and the Delete selected button of a records list (see bulk-delete.mjs).
{
  // The list's own tick boxes are used (workspace-shell.js draws them, for export as well).
  const table = document.querySelector('table.register-table'), bar = document.querySelector('[data-bulk-bar]'), box = document.querySelector('[data-bulk-box]');
  if (table && bar && box) {
    table.classList.add('has-bulk'); table.closest('.scroll')?.before(bar);
    const q = name => box.querySelector('[data-bulk-' + name + ']');
    // A row hidden by a column filter is never deleted, even if it is ticked.
    const chosen = () => [...table.tBodies[0].rows].filter(row => !row.hidden && row.querySelector('td.pick input')?.checked).map(row => row.dataset.record);
    const words = count => count + ' record' + (count === 1 ? '' : 's');
    const refresh = () => { const count = chosen().length; bar.hidden = !count; bar.querySelector('[data-bulk-count]').textContent = words(count) + ' selected'; };
    for (const kind of ['change', 'input']) document.addEventListener(kind, event => { if (table.contains(event.target)) refresh(); });
    const step = asking => { q('no').hidden = q('yes').hidden = !asking; q('done').hidden = asking; q('why').hidden = !asking; };
    bar.querySelector('[data-bulk-delete]').addEventListener('click', () => {
      const count = chosen().length; if (!count) return;
      q('title').textContent = 'Delete ' + words(count) + '?'; q('list').hidden = true; q('reason').value = ''; step(true);
      q('text').textContent = 'They leave Diesel’s lists; a copy stays in Deleted Entries. Diesel stock issued by a deleted fuel issue goes back to its storage.';
      box.showModal(); q('reason').focus();
    });
    q('no').addEventListener('click', () => box.close());
    let changed = false;
    q('done').addEventListener('click', () => { if (changed) location.reload(); else box.close(); });
    box.addEventListener('close', () => { if (changed) location.reload(); });
    box.addEventListener('cancel', event => { if (q('yes').disabled) event.preventDefault(); });
    q('yes').addEventListener('click', async () => {
      const reason = q('reason').value.trim();
      if (reason.length < 3) { q('text').textContent = 'Type the reason for deleting first.'; return q('reason').focus(); }
      q('yes').disabled = q('no').disabled = true; q('text').textContent = 'Deleting…';
      try {
        const response = await fetch('/entries/bulk-delete', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ actor: document.body.dataset.actor, ids: chosen(), reason }) });
        if (response.status === 401) throw Error('You are signed out. Sign in to Pulse again, then try again.');
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(data.error || 'Diesel could not delete these just now. Try again in a moment.');
        changed = data.deleted > 0;
        q('title').textContent = words(data.deleted) + ' deleted';
        q('text').textContent = data.kept.length ? words(data.kept.length) + ' could not be deleted:' : 'All the selected records were deleted.';
        q('list').hidden = !data.kept.length;
        q('list').replaceChildren(...data.kept.map(item => Object.assign(document.createElement('li'), { textContent: item.why })));
      } catch (error) { q('title').textContent = 'Not deleted'; q('text').textContent = error.message; }
      q('yes').disabled = q('no').disabled = false; step(false); q('done').focus();
    });
    refresh();
  }
}
