// Everywhere in Diesel: Enter in a completed field moves to the next field, as Tab does. A field that still needs a
// value says so and keeps the focus. Entry forms (#entry-form) have their own, fuller navigation; search boxes and
// filters keep Enter for searching; a box that handles Enter itself (a picker list, a grid) comes first.
document.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const field = event.target;
  if (!(field instanceof HTMLElement) || !field.matches('input, select')) return;
  if (field.matches('[type=search], [type=submit], [type=button], [type=reset], [type=checkbox], [type=radio], [type=file], [data-enter-default]')) return;
  if (field.closest('#entry-form, form.filters, .fc-search, [role=search], [data-enter-default], .smart-pick')) return;
  if (field.form?.matches('[role=search], [data-enter-default]') || field.form?.method?.toLowerCase() === 'get') return;
  const scope = field.form ?? field.closest('dialog[open], form, main, .fir') ?? document.body;
  const fields = [...scope.querySelectorAll('input, select, textarea, button')].filter(item =>
    !item.disabled && !item.matches('[type=hidden], [readonly]') && item.offsetParent !== null && item.tabIndex >= 0
    && (item.tagName !== 'BUTTON' || item.type === 'submit'));
  const at = fields.indexOf(field);
  if (at < 0) return;
  event.preventDefault();
  if (!field.checkValidity()) { field.reportValidity(); return; }
  const next = fields.slice(at + 1).find(item => item.tagName !== 'BUTTON') ?? fields.slice(at + 1)[0];
  if (!next) return;
  next.focus();
  if (next.matches('input:not([type=checkbox]):not([type=radio])') && typeof next.select === 'function') { try { next.select(); } catch { /* not selectable */ } }
});
