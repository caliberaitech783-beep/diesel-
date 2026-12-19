// Figures read right-aligned in every box across Diesel: number boxes, read-only boxes holding a figure, and the
// value boxes of saved records. Codes and numbers that are not figures (No., code, phone, dates) stay as they are.
(() => {
  const notFigure = /\bno\b\.?|\bnos?\.|code|number|phone|mobile|pin\b|licen|year|date|time|hsn|gst|pan\b|ifsc|account|utr|ref/i;
  const figure = /^\s*(₹\s*)?-?(\d{1,3}(,\d{2,3})+|\d+)(\.\d+)?\s*(%|L)?\s*$/;
  const labelOf = node => (node.closest('label')?.firstChild?.textContent || node.closest('label')?.textContent || node.getAttribute?.('aria-label') || node.previousElementSibling?.textContent || '').trim();
  // A rate (₹ per litre, %, per unit) reads centred; amounts and quantities read right-aligned.
  const isRate = text => /\brate\b|rs\.?\/l\b|₹\s*\/\s*l|per litre/i.test(text);
  const center = (node, label) => node.classList.toggle('num-center', node.classList.contains('num-right') && isRate(label));
  const columns = root => {
    for (const table of root.querySelectorAll('table')) {
      const heads = [...(table.tHead?.rows[0]?.cells ?? [])];
      const rates = heads.map((cell, index) => isRate(cell.textContent) ? index : -1).filter(index => index >= 0);
      if (!rates.length || heads.some(cell => cell.colSpan > 1)) continue;
      for (const index of rates) {
        heads[index].classList.add('col-rate');
        for (const body of table.tBodies) for (const row of body.rows) row.cells[index]?.classList.add('col-rate');
      }
    }
  };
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
      center(dd, dt);
    }
    for (const input of root.querySelectorAll('input.num-right')) center(input, labelOf(input) + ' ' + (input.name || ''));
    columns(root);
  };
  const style = document.createElement('style');
  document.head.append(style);
  try {
    style.sheet.insertRule('input.num-right, .num-right input { text-align: right !important; }');
    style.sheet.insertRule('dd.num-right { text-align: right !important; font-variant-numeric: tabular-nums; }');
    style.sheet.insertRule('input.num-right { font-variant-numeric: tabular-nums; }');
    style.sheet.insertRule('input.num-center, dd.num-center, .num-center input { text-align: center !important; }');
    style.sheet.insertRule('th.col-rate, td.col-rate { text-align: center !important; }');
  } catch {}
  // A box whose alignment changed has its comma layer (amount-commas.js) drawn again in the new place.
  let shown = '';
  const run = () => {
    mark(document);
    const now = [...document.querySelectorAll('input.num-right, input.num-center')].length + ':' + document.querySelectorAll('input.num-center').length;
    if (now !== shown) { shown = now; window.dispatchEvent(new Event('resize')); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  // Boxes filled or redrawn later (fetched rates, totals, dialogs) are marked as they change.
  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; run(); }); };
  document.addEventListener('input', later, true); document.addEventListener('change', later, true);
  new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['value'] });
  setInterval(run, 1500);
})();
