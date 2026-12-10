// Every document number on a Diesel page opens its document on double-click: in the number strip, tables, history,
// notes and the boxes of a saved form. Numbers look like CMLL/VCH/JOC/26-27/00001, with -TC or -RC on a transfer's
// challan and receive numbers. /entries/open looks the number up and opens the record with its own access checks.
{
  const pattern = /\bCM[A-Z]{2}\/[A-Z0-9]{2,6}\/[A-Z0-9]{2,6}\/\d{2}-\d{2}\/\d{1,6}(?:-(?:TC|RC))?\b/g, one = new RegExp(pattern.source);
  const skip = 'script,style,textarea,select,option,input,button,a,[contenteditable],.doc-number';
  const open = number => { location.href = '/entries/open?number=' + encodeURIComponent(number); };
  const tip = 'Double-click to open';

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
        parts.push(Object.assign(document.createElement('span'), { className: 'doc-number', textContent: match[0], title: tip }));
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
      box.classList.add('doc-number-box'); box.title = tip;
      if (!box.disabled && !box.closest('fieldset[disabled]')) continue;
      let cover = covers.get(box);
      if (!cover) { cover = Object.assign(document.createElement('span'), { className: 'doc-number-cover', title: tip }); cover.dataset.number = number; covers.set(box, cover); }
      place(box, cover);
    }
  }
  addEventListener('resize', () => covers.forEach((cover, box) => place(box, cover)));

  document.addEventListener('dblclick', event => {
    const span = event.target.closest?.('.doc-number');
    if (span) { event.preventDefault(); getSelection()?.removeAllRanges(); return open(span.textContent); }
    const cover = event.target.closest?.('.doc-number-cover');
    if (cover) { event.preventDefault(); return open(cover.dataset.number); }
    const number = boxNumber(event.target);
    if (number) { event.preventDefault(); return open(number); }
  });

  const run = () => { const main = document.querySelector('main') ?? document.body; mark(main); markBoxes(main); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  // Numbers drawn later (a list filled by script, a saved entry's reply) are marked as they appear.
  let pending = false;
  new MutationObserver(records => { if (pending || records.every(record => [...record.addedNodes].every(node => node.classList?.contains('doc-number-cover') || node.classList?.contains('doc-number')))) return; pending = true; requestAnimationFrame(() => { pending = false; run(); }); })
    .observe(document.body, { childList: true, subtree: true });
}
