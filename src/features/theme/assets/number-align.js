// Figures read right-aligned in every box across Diesel: number boxes, read-only boxes holding a figure, and the
// value boxes of saved records. Codes and numbers that are not figures (No., code, phone, dates) stay as they are.
(() => {
  const notFigure = /\bno\b\.?|\bnos?\.|code|number|phone|mobile|pin\b|licen|year|date|time|hsn|gst|pan\b|ifsc|account|utr|ref/i;
  const figure = /^\s*(₹\s*)?-?(\d{1,3}(,\d{2,3})+|\d+)(\.\d+)?\s*(%|L)?\s*$/;
  const labelOf = node => (node.closest('label')?.firstChild?.textContent || node.closest('label')?.textContent || node.getAttribute?.('aria-label') || node.previousElementSibling?.textContent || '').trim();
  const mark = root => {
    for (const input of root.querySelectorAll('input[type=number], input[inputmode=decimal], input[inputmode=numeric]'))
      input.classList.toggle('num-right', !input.closest('[data-no-right]') && !/date|time/i.test(labelOf(input) + ' ' + (input.name || '') + ' ' + (input.className || '')) && !/[-/]\d/.test(input.value) && !/dd-mm|yyyy/i.test(input.placeholder || ''));
    for (const input of root.querySelectorAll('input[type=text][readonly], input:not([type])[readonly]')) {
      const on = figure.test(input.value) && !notFigure.test(labelOf(input) + ' ' + (input.name || ''));
      input.classList.toggle('num-right', on);
    }
    for (const dd of root.querySelectorAll('dd')) {
      if (dd.children.length && !dd.querySelector('a, strong, span')) continue;
      const dt = dd.previousElementSibling?.tagName === 'DT' ? dd.previousElementSibling.textContent : '';
      dd.classList.toggle('num-right', figure.test(dd.textContent) && !notFigure.test(dt));
    }
  };
  const style = document.createElement('style');
  document.head.append(style);
  try {
    style.sheet.insertRule('input.num-right, .num-right input { text-align: right !important; }');
    style.sheet.insertRule('dd.num-right { text-align: right !important; font-variant-numeric: tabular-nums; }');
    style.sheet.insertRule('input.num-right { font-variant-numeric: tabular-nums; }');
  } catch {}
  const run = () => mark(document);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  // Boxes filled or redrawn later (fetched rates, totals, dialogs) are marked as they change.
  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; run(); }); };
  document.addEventListener('input', later, true); document.addEventListener('change', later, true);
  new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['value'] });
  setInterval(run, 1500);
})();
