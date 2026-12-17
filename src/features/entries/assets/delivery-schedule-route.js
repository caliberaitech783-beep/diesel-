// Update Route on a Delivery / Diversion Schedule made from a PO: choose the diversion site and save; the page reloads with the new
// route and its history. Alt+R opens it; Esc closes; Enter saves.
const root = document.querySelector('.ds-auto[data-schedule]');
if (root) {
  const dialog = root.querySelector('[data-route-dialog]'), form = root.querySelector('[data-route-form]');
  const select = root.querySelector('[data-route-to]'), error = root.querySelector('[data-route-error]'), save = root.querySelector('[data-route-save]');
  root.querySelector('[data-print]')?.addEventListener('click', () => window.print());
  const open = () => { if (!dialog) return; select.value = ''; select.classList.remove('bad'); error.textContent = ''; dialog.showModal(); select.focus(); };
  const close = () => { dialog?.close(); root.querySelector('[data-route-open]')?.focus(); };
  root.querySelector('[data-route-open]')?.addEventListener('click', open);
  for (const button of root.querySelectorAll('[data-route-close]')) button.addEventListener('click', close);
  dialog?.addEventListener('click', event => { if (event.target === dialog) close(); });
  select?.addEventListener('change', () => { select.classList.remove('bad'); error.textContent = ''; });
  document.addEventListener('keydown', event => { if (event.altKey && event.key.toLowerCase() === 'r' && dialog && !dialog.open) { event.preventDefault(); open(); } });
  form?.addEventListener('submit', async event => {
    event.preventDefault();
    if (!select.value) { select.classList.add('bad'); error.textContent = 'Select diversion site'; select.focus(); return; }
    save.disabled = true; error.textContent = '';
    try {
      const response = await fetch('/entries/record/' + root.dataset.schedule + '/route', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ actor: document.body.dataset.actor, to: select.value }) });
      if (response.status === 401) throw Error('You are signed out. Sign in to Pulse again, then try again.');
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || 'The route could not be updated. Try again.');
      window.location.reload();
    } catch (problem) { error.textContent = problem.message; save.disabled = false; }
  });
}
