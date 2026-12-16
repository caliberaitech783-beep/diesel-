// Register search, smarter (with theme/assets/smart-search.js doing the matching on the server):
//  · results come as you type: the register refreshes a moment after typing stops, and the cursor stays in the box;
//  · what matched is highlighted in the rows;
//  · suggestions under the box: this person's recent searches here, then numbers, sites, parties and vehicles in view;
//  · filters can be typed: site:majri, status:approved, >30000 or <5000.
(() => {
  const form = document.querySelector('form.filters');
  const box = form?.querySelector('input[name="q"]');
  if (!box) return;
  const place = 'diesel-search:' + location.pathname, liveKey = 'diesel-live-search';
  const remembered = () => { try { return JSON.parse(localStorage.getItem(place) || '[]'); } catch { return []; } };
  const remember = text => {
    const value = text.trim(); if (!value) return;
    try { localStorage.setItem(place, JSON.stringify([value, ...remembered().filter(item => item !== value)].slice(0, 8))); } catch { /* kept for this visit only */ }
  };

  // Back in the box after the register refreshed, with the cursor at the end.
  try {
    if (sessionStorage.getItem(liveKey) === location.pathname) {
      sessionStorage.removeItem(liveKey);
      box.focus(); const end = box.value.length; box.setSelectionRange?.(end, end);
    }
  } catch { /* nothing to restore */ }

  // Suggestions.
  const list = document.createElement('datalist');
  list.id = 'register-search-suggestions';
  const short = text => text && text.length >= 2 && text.length <= 40 && !/^[\d.,\s-]+$/.test(text);
  const seen = new Set();
  const offer = text => { const value = text.trim(); if (!short(value) || seen.has(value.toLowerCase()) || seen.size >= 80) return; seen.add(value.toLowerCase()); list.append(new Option(value)); };
  remembered().forEach(offer);
  for (const cell of document.querySelectorAll('.register-panel tbody td')) offer(cell.textContent.replace(/\s+/g, ' '));
  ['site:', 'status:approved', 'status:saved', '>10000'].forEach(hint => { if (!seen.has(hint)) { seen.add(hint); list.append(new Option(hint)); } });
  box.after(list); box.setAttribute('list', list.id);
  box.setAttribute('autocomplete', 'off');
  if (!box.placeholder.includes('site:')) box.title = 'Type any word, number or date. Filters: site:majri, status:approved, >30000';

  // Results as you type.
  let timer = 0, last = box.value;
  const run = () => {
    if (box.value === last) return;
    last = box.value;
    try { sessionStorage.setItem(liveKey, location.pathname); } catch { /* the cursor will not come back */ }
    if (typeof form.requestSubmit === 'function') form.requestSubmit(); else form.submit();
  };
  box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 650); });
  box.addEventListener('search', () => { clearTimeout(timer); run(); });
  form.addEventListener('submit', () => remember(box.value));

  // Highlight what matched.
  const words = String(box.value).replace(/\b(site|location|status):\s*("[^"]*"|\S+)/gi, ' ').replace(/(^|\s)[<>]\s*[\d,.]+/g, ' ')
    .toLowerCase().split(/\s+/).map(word => word.replace(/[^\p{L}\p{N}/.-]/gu, '')).filter(word => word.length >= 2);
  if (!words.length) return;
  const pattern = new RegExp('(' + words.map(word => word.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|') + ')', 'gi');
  for (const cell of document.querySelectorAll('.register-panel tbody td')) {
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT), nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (!pattern.test(node.nodeValue)) continue;
      pattern.lastIndex = 0;
      const pieces = node.nodeValue.split(pattern), fragment = document.createDocumentFragment();
      pieces.forEach((piece, index) => { if (!piece) return; if (index % 2) { const mark = document.createElement('mark'); mark.className = 'search-hit'; mark.textContent = piece; fragment.append(mark); } else fragment.append(piece); });
      node.replaceWith(fragment);
    }
  }
})();
