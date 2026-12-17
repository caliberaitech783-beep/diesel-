// Every document number on a Diesel page opens its document on double-click: in the number strip, tables, history,
// notes and the boxes of a saved form. Numbers look like CMLL/VCH/JOC/26-27/00001, with -TC or -RC on a transfer's
// challan and receive numbers. /entries/open looks the number up and opens the record with its own access checks.
{
  const pattern = /\bCM[A-Z]{2}\/[A-Z0-9]{2,6}\/[A-Z0-9]{2,6}\/\d{2}-\d{2}\/\d{1,6}(?:-(?:TC|RC))?\b/g, one = new RegExp(pattern.source);
  const skip = 'script,style,textarea,select,option,input,button,a,[contenteditable],.doc-open';
  const open = number => { location.href = '/entries/open?number=' + encodeURIComponent(number); };
  const tip = 'Click for a quick view · double-click to open';

  // Wrap each number in plain text so it shows as openable.
  function mark(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: node => !one.test(node.nodeValue) || node.parentElement?.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    const found = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) found.push(node);
    for (const node of found) {
      const text = node.nodeValue, parts = [];
      let last = 0;
      for (const match of text.matchAll(pattern)) {
        if (match.index > last) parts.push(document.createTextNode(text.slice(last, match.index)));
        parts.push(Object.assign(document.createElement('span'), { className: 'doc-open', textContent: match[0], title: tip }));
        last = match.index + match[0].length;
      }
      if (last < text.length) parts.push(document.createTextNode(text.slice(last)));
      node.replaceWith(...parts);
    }
  }
  // A number in a box (a saved form's fields are read-only or disabled) opens from the box.
  const boxNumber = box => box && /^(INPUT|SELECT|TEXTAREA)$/.test(box.tagName) && (box.disabled || box.readOnly || box.closest('[data-locked]'))
    ? String(box.value ?? box.selectedOptions?.[0]?.textContent ?? '').match(one)?.[0] : undefined;
  // A disabled box receives no mouse events at all, so an invisible cover over it takes the double-click.
  const covers = new Map();
  function place(box, cover) {
    const parent = box.offsetParent;
    if (!parent || !box.offsetWidth) { cover.hidden = true; return; }
    if (cover.parentElement !== parent) parent.append(cover);
    cover.hidden = false;
    Object.assign(cover.style, { left: box.offsetLeft + 'px', top: box.offsetTop + 'px', width: box.offsetWidth + 'px', height: box.offsetHeight + 'px' });
  }
  function markBoxes(root) {
    for (const box of root.querySelectorAll('input,select,textarea')) {
      const number = boxNumber(box);
      if (!number) continue;
      box.classList.add('doc-open-box'); box.title = tip;
      if (!box.disabled && !box.closest('fieldset[disabled]')) continue;
      let cover = covers.get(box);
      if (!cover) { cover = Object.assign(document.createElement('span'), { className: 'doc-open-cover', title: tip }); cover.dataset.number = number; covers.set(box, cover); }
      place(box, cover);
    }
  }
  addEventListener('resize', () => covers.forEach((cover, box) => place(box, cover)));

  // Quick view: one click on a document number opens its main facts in a side panel, so it can be checked without
  // leaving this page (a GRN on its Purchase Bill, say). A double-click still opens the full record.
  let panel, clickTimer;
  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
  // The quick view is a window of its own: over a pop-up (the reference selection) when one is open, beside the page
  // otherwise. It can be dragged by its title bar and closed with × or Esc.
  const isOpen = () => Boolean(panel?.open);
  function closePanel() { if (panel?.open) panel.close(); panel?.querySelector('.qv-body').replaceChildren(); }
  function showPanel(number) {
    if (!panel) {
      panel = make('dialog', 'quick-view');
      panel.setAttribute('aria-label', 'Quick view');
      const head = make('div', 'qv-head'), close = make('button', 'qv-close', '×');
      close.type = 'button'; close.title = 'Close (Esc)'; close.setAttribute('aria-label', 'Close quick view');
      close.addEventListener('click', closePanel);
      head.append(make('span', 'qv-kicker', 'Quick view'), close);
      panel.append(head, make('div', 'qv-body'));
      document.body.append(panel);
      addEventListener('keydown', event => { if (event.key === 'Escape' && isOpen()) closePanel(); });
    }
    const body = panel.querySelector('.qv-body');
    body.replaceChildren(make('p', 'qv-loading', 'Opening ' + number + '…'));
    const overModal = [...document.querySelectorAll('dialog[open]')].some(other => other !== panel && other.matches(':modal'));
    if (panel.open && overModal !== panel.matches(':modal')) panel.close();
    if (!panel.open) { if (overModal) panel.showModal(); else panel.show(); }
    fetch('/entries/peek.json?number=' + encodeURIComponent(number), { headers: { Accept: 'application/json' } })
      .then(response => response.json().then(data => ({ ok: response.ok, data })))
      .then(({ ok, data }) => {
        if (!isOpen()) return;
        if (!ok) return body.replaceChildren(make('p', 'qv-error', data.message || 'The document ' + number + ' could not be opened.'));
        const title = make('div', 'qv-title');
        title.append(make('small', '', data.name), make('strong', '', data.number));
        const status = make('span', 'status-pill ' + (data.tone || ''), data.status);
        const meta = make('p', 'qv-meta', [data.site, data.day, data.createdBy].filter(Boolean).join(' · '));
        const list = make('dl', 'qv-facts');
        // A long fact (a narration) takes the full width under its label.
        for (const [label, value] of data.facts) { const wide = String(value).length > 34 ? 'wide' : ''; list.append(make('dt', wide, label), make('dd', wide, value)); }
        const foot = make('div', 'qv-foot'), full = make('a', 'primary', 'Open full record'), back = make('button', 'secondary', 'Close');
        full.href = data.href; back.type = 'button'; back.addEventListener('click', closePanel);
        foot.append(back, full);
        body.replaceChildren(title, status, meta, list, foot);
      })
      .catch(() => { if (isOpen()) body.replaceChildren(make('p', 'qv-error', 'The document ' + number + ' could not be opened: the connection to Diesel was lost. Check the network and click the number again.')); });
  }
  // The number of this page's own document opens nothing: it is already on screen.
  const ownNumber = () => document.querySelector('.doc-strip > div:first-child b')?.textContent.trim();
  document.addEventListener('click', event => {
    const target = event.target.closest?.('.doc-open, .doc-open-cover');
    if (!target || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const number = target.dataset.number || target.textContent.trim();
    if (!number || number === ownNumber()) return;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => showPanel(number), 260);
  });
  // Ctrl + click opens the full record in a new tab and leaves this page as it is.
  document.addEventListener('click', event => {
    const target = event.target.closest?.('.doc-open, .doc-open-cover');
    if (!target || !(event.ctrlKey || event.metaKey)) return;
    const number = target.dataset.number || target.textContent.trim();
    if (number) { event.preventDefault(); window.open('/entries/open?number=' + encodeURIComponent(number), '_blank', 'noopener'); }
  });

  document.addEventListener('dblclick', event => {
    clearTimeout(clickTimer);
    const span = event.target.closest?.('.doc-open');
    if (span) { event.preventDefault(); getSelection()?.removeAllRanges(); return open(span.dataset.number || span.textContent); }
    const cover = event.target.closest?.('.doc-open-cover');
    if (cover) { event.preventDefault(); return open(cover.dataset.number); }
    const number = boxNumber(event.target);
    if (number) { event.preventDefault(); return open(number); }
  });

  const run = () => { const main = document.querySelector('main') ?? document.body; mark(main); markBoxes(main); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  // Numbers drawn later (a list filled by script, a saved entry's reply) are marked as they appear.
  let pending = false;
  new MutationObserver(records => { if (pending || records.every(record => [...record.addedNodes].every(node => node.classList?.contains('doc-open-cover') || node.classList?.contains('doc-open')))) return; pending = true; requestAnimationFrame(() => { pending = false; run(); }); })
    .observe(document.body, { childList: true, subtree: true });
}
