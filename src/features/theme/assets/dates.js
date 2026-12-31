// Every date on every page reads dd-mm-yyyy, whatever the browser's own date style: before saving, while typing,
// and after saving. A date box keeps its real (yyyy-mm-dd) box for the form, hidden under a text box that shows and
// takes dd-mm-yyyy (dd-mm-yyyy hh:mm for a date and time). A click in the box, or on its button, opens the browser's calendar.
(() => {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const pad = n => String(n).padStart(2, '0');
  const real = day => { const d = new Date(day + 'T00:00:00Z'); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day; };
  const toText = (value, timed) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value || '');
    if (!m) return '';
    return m[3] + '-' + m[2] + '-' + m[1] + (timed && m[4] ? ' ' + m[4] + ':' + m[5] : '');
  };
  const toValue = (text, timed) => {
    const m = timed ? /^(\d{2})-(\d{2})-(\d{4})\s+(\d{1,2}):(\d{2})$/.exec(text.trim()) : /^(\d{2})-(\d{2})-(\d{4})$/.exec(text.trim());
    if (!m) return null;
    const day = m[3] + '-' + m[2] + '-' + m[1];
    if (!real(day)) return null;
    if (!timed) return day;
    if (Number(m[4]) > 23 || Number(m[5]) > 59) return null;
    return day + 'T' + pad(m[4]) + ':' + m[5];
  };
  // Digits typed as 15122026 become 15-12-2026; a time follows after a space.
  const shape = (text, timed) => {
    const digits = text.replace(/\D/g, '').slice(0, timed ? 12 : 8);
    let out = digits.slice(0, 2);
    if (digits.length > 2) out += '-' + digits.slice(2, 4);
    if (digits.length > 4) out += '-' + digits.slice(4, 8);
    if (timed && digits.length > 8) out += ' ' + digits.slice(8, 10);
    if (timed && digits.length > 10) out += ':' + digits.slice(10, 12);
    return out;
  };

  function enhance(input) {
    if (input.dataset.dmyNative !== undefined || !input.isConnected) return;
    const timed = input.type === 'datetime-local';
    const parent = input.parentNode;
    // A box that fills its column stays full width. One on a hidden panel (a form shown after scanning) has no size yet,
    // so it is taken as full width too, and lines up with the boxes around it when the panel opens.
    const style = getComputedStyle(input);
    const block = style.display === 'block' || /%$/.test(style.width) || input.offsetWidth === 0
      || (parent instanceof HTMLElement && parent.clientWidth > 0 && input.offsetWidth >= parent.clientWidth - 8);
    const box = document.createElement('span');
    box.className = 'dmy-box' + (block ? ' dmy-block' : '');
    const text = document.createElement('input');
    text.type = 'text';
    text.className = (input.className ? input.className + ' ' : '') + 'dmy-text';
    text.inputMode = 'numeric';
    text.autocomplete = 'off';
    text.placeholder = timed ? 'dd-mm-yyyy hh:mm' : 'dd-mm-yyyy';
    text.maxLength = timed ? 16 : 10;
    const label = input.getAttribute('aria-label') || input.labels?.[0]?.textContent?.replace(/\*/g, '').trim();
    if (label) text.setAttribute('aria-label', label);
    if (!block && input.offsetWidth > 0) text.style.width = Math.max(input.offsetWidth, timed ? 150 : 110) + 'px';
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'dmy-pick';
    pick.tabIndex = -1;
    pick.setAttribute('aria-label', 'Open calendar');
    pick.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    parent.insertBefore(box, input);
    box.append(input, text, pick);
    input.dataset.dmyNative = '';
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');

    const show = () => { if (document.activeElement !== text) text.value = toText(proto.get.call(input), timed); };
    const mirror = () => {
      text.readOnly = input.readOnly;
      text.disabled = input.disabled;
      text.required = false;
      pick.hidden = input.readOnly;
      pick.disabled = input.disabled;
      text.className = (input.className ? input.className + ' ' : '') + 'dmy-text';
      if (input.title) text.title = input.title;
      text.toggleAttribute('aria-invalid', input.getAttribute('aria-invalid') === 'true');
    };
    // A script that sets the real box's value (a date filled from a scanned invoice) shows here too.
    Object.defineProperty(input, 'value', { configurable: true, get() { return proto.get.call(this); }, set(v) { proto.set.call(this, v); text.value = toText(proto.get.call(this), timed); } });
    const send = value => {
      if (proto.get.call(input) === value) return;
      proto.set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    text.addEventListener('input', () => {
      const typed = text.value, shaped = shape(typed, timed);
      if (shaped !== typed && !/[^\d\s:-]/.test(typed)) text.value = shaped;
      if (!text.value.trim()) return send('');
      const value = toValue(text.value, timed);
      if (value) send(value);
    });
    text.addEventListener('blur', () => {
      if (text.value.trim() && !toValue(text.value, timed)) text.classList.add('dmy-wrong');
      else text.classList.remove('dmy-wrong');
      // The page's own checks on leaving the box (a date pulled back inside the allowed days) still run.
      input.dispatchEvent(new Event('blur'));
      input.dispatchEvent(new Event('focusout', { bubbles: true }));
      if (!text.classList.contains('dmy-wrong')) text.value = toText(proto.get.call(input), timed);
    });
    text.addEventListener('focus', () => text.classList.remove('dmy-wrong'));
    input.addEventListener('focus', () => text.focus());
    input.addEventListener('input', show);
    input.addEventListener('change', () => { text.value = toText(proto.get.call(input), timed); text.classList.remove('dmy-wrong'); });
    input.form?.addEventListener('reset', () => setTimeout(show));
    const calendar = () => {
      if (input.readOnly || input.disabled) return;
      try { input.showPicker(); } catch { text.focus(); }
    };
    pick.addEventListener('click', calendar);
    // A click anywhere in the box opens the calendar too. Tab into it, or close the calendar, to type the date.
    text.addEventListener('click', calendar);
    new MutationObserver(mirror).observe(input, { attributes: true, attributeFilter: ['readonly', 'disabled', 'class', 'title', 'aria-invalid'] });
    mirror();
    text.value = toText(proto.get.call(input), timed);
  }

  const scan = root => {
    if (root.matches?.('input[type=date], input[type=datetime-local]')) enhance(root);
    root.querySelectorAll?.('input[type=date], input[type=datetime-local]').forEach(enhance);
  };
  const start = () => {
    scan(document);
    new MutationObserver(changes => { for (const change of changes) for (const node of change.addedNodes) if (node.nodeType === 1) scan(node); })
      .observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
