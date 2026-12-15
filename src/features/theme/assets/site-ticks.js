// Tick several sites at once: a site list (<select multiple data-ticks="All sites">) opens as a drop-down of tick boxes,
// with "All sites" at the top. Nothing ticked means all. The choice applies when the list is closed (Done, a click outside
// or Escape), as the page's filters do on change. The list itself stays in the form, so the ticked sites are sent with it.
(() => {
  function enhance(select) {
    if (select.dataset.ticksReady) return;
    select.dataset.ticksReady = '1';
    const allLabel = select.dataset.ticks || 'All';
    const box = document.createElement('div');
    box.className = 'ticks';
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'ticks-button'; button.setAttribute('aria-haspopup', 'listbox'); button.setAttribute('aria-expanded', 'false');
    if (select.getAttribute('aria-label')) button.setAttribute('aria-label', select.getAttribute('aria-label'));
    const panel = document.createElement('div');
    panel.className = 'ticks-panel'; panel.hidden = true; panel.setAttribute('role', 'listbox'); panel.setAttribute('aria-multiselectable', 'true');
    const tick = (text, checked, extra = '') => {
      const label = document.createElement('label');
      label.className = 'ticks-item' + extra;
      const input = document.createElement('input');
      input.type = 'checkbox'; input.checked = checked; input.setAttribute('form', 'ticks-none');
      label.append(input, document.createTextNode(text));
      return { label, input };
    };
    const options = [...select.options];
    const all = tick(allLabel, !options.some(option => option.selected), ' ticks-all');
    panel.append(all.label);
    const pairs = [];
    let group = null;
    for (const option of options) {
      if (option.parentElement.tagName === 'OPTGROUP' && option.parentElement !== group) {
        group = option.parentElement;
        const heading = document.createElement('div');
        heading.className = 'ticks-group'; heading.textContent = group.label;
        panel.append(heading);
      }
      const one = tick(option.textContent, option.selected);
      pairs.push([option, one.input]);
      panel.append(one.label);
    }
    const done = document.createElement('button');
    done.type = 'button'; done.className = 'ticks-done'; done.textContent = 'Done';
    panel.append(done);
    const summary = () => {
      const ticked = options.filter(option => option.selected).map(option => option.textContent.trim());
      button.textContent = !ticked.length ? allLabel : ticked.length > 2 ? ticked.length + ' selected' : ticked.join(', ');
      button.title = ticked.join(', ') || allLabel;
    };
    let before = '';
    const state = () => options.map(option => option.selected ? '1' : '0').join('');
    const open = () => { before = state(); panel.hidden = false; button.setAttribute('aria-expanded', 'true'); (pairs.find(([, input]) => input.checked)?.[1] ?? all.input).focus(); };
    const close = () => {
      if (panel.hidden) return;
      panel.hidden = true; button.setAttribute('aria-expanded', 'false');
      if (state() !== before) select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    all.input.addEventListener('change', () => {
      for (const [option, input] of pairs) { option.selected = false; input.checked = false; }
      all.input.checked = true; summary();
    });
    for (const [option, input] of pairs) input.addEventListener('change', () => {
      option.selected = input.checked;
      // Every site ticked is the same as all of them.
      if (pairs.every(([, other]) => other.checked)) for (const [o, i] of pairs) { o.selected = false; i.checked = false; }
      all.input.checked = !options.some(o => o.selected);
      summary();
    });
    button.addEventListener('click', () => panel.hidden ? open() : close());
    done.addEventListener('click', () => { close(); button.focus(); });
    document.addEventListener('click', event => { if (!box.contains(event.target)) close(); });
    box.addEventListener('keydown', event => { if (event.key === 'Escape') { close(); button.focus(); } });
    select.classList.add('ticks-source');
    select.tabIndex = -1;
    select.after(box);
    box.append(button, panel);
    summary();
  }
  const start = () => document.querySelectorAll('select[multiple][data-ticks]').forEach(enhance);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
