// Copy invite: puts the ready message with the Telegram link on the clipboard.
document.addEventListener('click', async event => {
  const button = event.target.closest('.invite-copy');
  if (!button) return;
  const text = button.dataset.copy, label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied ✓'; }
  catch {
    const box = button.parentElement.querySelector('.invite-link');
    box.select(); document.execCommand('copy'); button.textContent = 'Copied link ✓';
  }
  setTimeout(() => { button.textContent = label; }, 1800);
});
