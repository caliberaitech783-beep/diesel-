// The Close indent window of an approved Diesel indent (see indent-close.mjs).
const box = document.querySelector('#indent-close');
const opener = document.querySelector('[data-indent-close-open]');
if (box && opener) {
  const message = box.querySelector('[data-indent-close-message]'), yes = box.querySelector('[data-indent-close-yes]');
  opener.addEventListener('click', () => { message.textContent = ''; box.showModal(); });
  for (const button of box.querySelectorAll('[data-indent-close-cancel]')) button.addEventListener('click', () => box.close());
  yes?.addEventListener('click', async () => {
    yes.disabled = true; message.textContent = 'Closing…';
    try {
      const response = await fetch('/entries/record/' + box.dataset.record + '/close', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ actor: document.body.dataset.actor, reason: box.querySelector('[data-indent-close-reason]').value }) });
      if (response.status === 401) throw Error('You are signed out. Sign in to Pulse again, then try again.');
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || 'Diesel could not close this indent just now. Try again in a moment.');
      location.assign(data.url);
    } catch (error) { message.textContent = error.message; yes.disabled = false; }
  });
}
