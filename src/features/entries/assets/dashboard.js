// Diesel Dashboard: the period and site apply as soon as they are changed, as in the prototype; Show stays for keyboards.
{
  const form = document.querySelector('[data-dash-filter]');
  if (form) {
    form.classList.add('live');
    for (const box of form.querySelectorAll('input[type=date], select')) box.addEventListener('change', () => {
      const from = form.elements.from.value, to = form.elements.to.value;
      if (from && to && from <= to) form.requestSubmit();
    });
  }
}

// Chart hover, as the prototype's charts: a guide line follows the pointer to the nearest date, the point on the line is
// marked, and a box shows the date and every series' figure. Works with a mouse, a pen or a finger.
{
  for (const chart of document.querySelectorAll('svg.chart[data-tip]')) {
    let tips = [];
    try { tips = JSON.parse(chart.dataset.tip); } catch { continue; }
    if (!tips.length) continue;
    const card = chart.closest('.dash-card'), cursor = chart.querySelector('.chart-cursor'), focus = chart.querySelector('.chart-focus');
    const box = document.createElement('div');
    box.className = 'chart-tip'; box.hidden = true; box.setAttribute('role', 'status');
    card.append(box);
    const show = event => {
      const matrix = chart.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const tip = tips.reduce((best, item) => Math.abs(item.x - point.x) < Math.abs(best.x - point.x) ? item : best, tips[0]);
      cursor.setAttribute('x1', tip.x); cursor.setAttribute('x2', tip.x); cursor.removeAttribute('hidden');
      if (tip.y !== null) { focus.setAttribute('cx', tip.x); focus.setAttribute('cy', tip.y); focus.classList.toggle('accent', tip.v.some(([, , kind]) => kind === 'accent')); focus.removeAttribute('hidden'); }
      else focus.setAttribute('hidden', '');
      box.replaceChildren(Object.assign(document.createElement('b'), { textContent: tip.l }), ...tip.v.map(([name, value, kind]) => {
        const row = document.createElement('span');
        row.className = kind;
        row.append(Object.assign(document.createElement('i'), { textContent: name }), Object.assign(document.createElement('strong'), { textContent: value }));
        return row;
      }));
      box.hidden = false;
      // Place the box beside the guide line, inside the card, flipping to the left near the right edge.
      const at = new DOMPoint(tip.x, Number(chart.dataset.top) || 12).matrixTransform(matrix);
      const frame = card.getBoundingClientRect(), width = box.offsetWidth;
      let left = at.x - frame.left + 14;
      if (left + width > frame.width - 8) left = at.x - frame.left - width - 14;
      box.style.left = Math.max(8, left) + 'px';
      box.style.top = (at.y - frame.top + 6) + 'px';
    };
    // Chart shapes are SVG, which has no hidden property: the attribute is set and removed instead.
    const hide = () => { box.hidden = true; cursor.setAttribute('hidden', ''); focus.setAttribute('hidden', ''); };
    chart.addEventListener('pointermove', show);
    chart.addEventListener('pointerdown', show);
    chart.addEventListener('pointerleave', hide);
  }
}
