// Pulse master search: results come as you type (a short pause sends the search), a filter or sort applies at once,
// and / jumps to the search box. After a search the box keeps focus, with the cursor at the end.
{
  const form = document.querySelector('[data-pulse-search]');
  if (form) {
    const box = form.querySelector('[data-pulse-q]'), key = 'pulse-search-typing';
    let timer;
    const send = () => { try { sessionStorage.setItem(key, '1'); } catch { /* storage unavailable */ } form.requestSubmit(); };
    box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(send, 450); });
    form.addEventListener('submit', () => { for (const field of form.querySelectorAll('select, input[type=search]')) if (!field.value) field.disabled = true; });
    for (const select of form.querySelectorAll('[data-pulse-apply]')) select.addEventListener('change', () => form.requestSubmit());
    let typing = false;
    try { typing = sessionStorage.getItem(key) === '1'; sessionStorage.removeItem(key); } catch { /* storage unavailable */ }
    if (typing) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
    document.addEventListener('keydown', event => {
      if (event.key === '/' && !event.target.closest('input, textarea, select, [contenteditable]')) { event.preventDefault(); box.focus(); box.select(); }
    });
  }
}
