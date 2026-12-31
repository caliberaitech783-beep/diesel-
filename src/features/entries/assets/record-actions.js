// The Edit / Delete window of a saved record (see record-actions.mjs).
const box = document.querySelector('#record-actions');
const opener = document.querySelector('[data-record-actions-open]');
if (box && opener) {
  opener.hidden = false;
  const message = box.querySelector('[data-record-message]'), confirm = box.querySelector('[data-record-confirm]'), choose = box.querySelector('[data-record-actions-choose]');
  const buttons = () => box.querySelectorAll('button:not([data-record-actions-close])');
  opener.addEventListener('click', () => { confirm.hidden = true; choose.hidden = false; message.textContent = ''; box.showModal(); });
  async function send(step) {
    for (const button of buttons()) button.disabled = true;
    message.textContent = step === 'delete' ? 'Deleting…' : 'Opening for editing…';
    try {
      const response = await fetch('/entries/record/' + box.dataset.record + '/' + step, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ actor: document.body.dataset.actor, ...(step === 'delete' ? { reason: box.querySelector('[data-record-reason]').value.trim() } : {}) }) });
      if (response.status === 401) throw Error('You are signed out. Sign in to Pulse again, then try again.');
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || 'Diesel could not do this just now. Try again in a moment.');
      location.assign(data.url);
    } catch (error) {
      confirm.hidden = true; choose.hidden = false; message.textContent = error.message;
      for (const button of buttons()) button.disabled = false;
    }
  }
  box.querySelector('[data-record-edit]')?.addEventListener('click', () => send('edit'));
  box.querySelector('[data-record-delete]')?.addEventListener('click', () => { choose.hidden = true; confirm.hidden = false; message.textContent = ''; });
  box.querySelector('[data-record-delete-no]').addEventListener('click', () => { confirm.hidden = true; choose.hidden = false; });
  box.querySelector('[data-record-delete-yes]').addEventListener('click', () => {
    const reason = box.querySelector('[data-record-reason]');
    if (reason.value.trim().length < 3) { message.textContent = 'Type the reason for deleting first.'; return reason.focus(); }
    send('delete');
  });
  box.querySelector('[data-record-actions-close]').addEventListener('click', () => box.close());
  box.addEventListener('click', event => { if (event.target === box) box.close(); });
  // Edit or Delete in a module's records opens the document here: Edit goes straight to editing; Delete asks first.
  const asked = location.hash.slice(1);
  if (asked === 'edit' || asked === 'delete') {
    history.replaceState(null, '', location.pathname + location.search);
    const why = box.querySelector('[data-record-actions-why]');
    // A draft is open for changes already, so Edit just opens it.
    if (asked === 'edit' && !why && !box.querySelector('[data-record-edit]')) { /* nothing more to do */ }
    else if (why) { confirm.hidden = true; choose.hidden = false; message.textContent = ''; box.showModal(); }
    else if (asked === 'edit') send('edit');
    else { choose.hidden = true; confirm.hidden = false; message.textContent = ''; box.showModal(); }
  }
}
