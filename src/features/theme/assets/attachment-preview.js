// Preview of attachments, on every Diesel page: each file chosen in an upload box and each saved attachment gets a Preview
// link that shows the picture or PDF in a window over the page. Nothing is downloaded or opened elsewhere to look at it.
(() => {
  const savedLink = 'a[href^="/entries/file/"], a[href*="/attachments/"]';
  // Boxes that read a file instead of attaching it (Excel imports, scans with their own preview) are left alone.
  const skipped = input => input.hidden || /xls|csv/i.test(input.accept) || input.matches('[data-mi-start-upload], [data-mi-start-camera], [data-own-preview]');
  const make = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
  const kinds = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' };
  const kindOf = name => kinds[String(name).trim().split('.').pop().toLowerCase()] ?? '';
  const chosen = new WeakMap();
  let box, shownUrl = '';

  function shut() { if (shownUrl) URL.revokeObjectURL(shownUrl); shownUrl = ''; box?.querySelector('.att-body').replaceChildren(); }
  function windowBox() {
    if (box) return box;
    const close = make('button', { type: 'button', className: 'att-close', textContent: '×', ariaLabel: 'Close preview' });
    box = make('dialog', { className: 'att-box' }, make('div', { className: 'att-head' }, make('strong'), make('a', { textContent: 'Download' }), close), make('div', { className: 'att-body' }));
    close.addEventListener('click', () => box.close());
    box.addEventListener('close', shut);
    box.addEventListener('click', event => { if (event.target === box) box.close(); });
    document.body.append(box);
    return box;
  }
  // source: a File chosen on this page, or the address of a saved one.
  async function open(source, name) {
    const view = windowBox(), body = view.querySelector('.att-body'), get = view.querySelector('.att-head a');
    shut();
    view.querySelector('strong').textContent = name;
    body.append(make('p', { textContent: 'Opening…' }));
    get.hidden = true;
    if (!view.open) view.showModal();
    try {
      let blob = source;
      if (typeof source === 'string') {
        const answer = await fetch(source);
        if (!answer.ok) throw Error(answer.status === 401 ? 'You are signed out. Sign in to Pulse again, then open the preview.' : 'This file could not be opened. It may have been removed, or it belongs to a site your login does not work in.');
        const bytes = await answer.blob();
        blob = new Blob([bytes], { type: kindOf(name) || bytes.type });
      }
      const type = kindOf(name) || blob.type;
      if (!view.open) return;
      shownUrl = URL.createObjectURL(blob.type === type ? blob : new Blob([blob], { type }));
      get.href = shownUrl; get.download = name; get.hidden = false;
      if (/^image\//.test(type)) {
        const picture = make('img', { src: shownUrl, alt: name });
        picture.addEventListener('error', () => body.replaceChildren(make('p', { textContent: 'This picture cannot be shown here. Press Download to open it.' })));
        body.replaceChildren(picture);
      } else if (type === 'application/pdf') body.replaceChildren(make('iframe', { src: shownUrl, title: name }));
      else body.replaceChildren(make('p', { textContent: 'This kind of file cannot be shown here. Press Download to open it.' }));
    } catch (error) { body.replaceChildren(make('p', { textContent: error instanceof TypeError ? 'This file could not be opened. Check the internet connection and try again.' : error.message })); }
  }

  // A link, not a button: a saved form is locked, and a locked form switches its buttons off.
  const see = (source, name) => { const link = make('a', { className: 'att-see', href: typeof source === 'string' ? source : '#', textContent: 'Preview', title: 'Preview ' + name }); chosen.set(link, [source, name]); return link; };
  const parsed = text => { try { const list = JSON.parse(text || '[]'); return Array.isArray(list) ? list : []; } catch { return []; } };
  function listFor(input) {
    if (skipped(input)) return;
    const label = input.closest('label');
    let list = input.attachmentList;
    if (!list) { list = input.attachmentList = make('span', { className: 'att-list' }); if (label) label.append(list); else input.after(list); }
    const fresh = [...input.files], saved = parsed(input.dataset.saved).filter(file => file?.id && file?.name);
    const rows = [...(fresh.length && !input.hasAttribute('data-keep-saved') ? [] : saved.map(file => ['/entries/file/' + encodeURIComponent(file.id), file.name])), ...fresh.map(file => [file, file.name])];
    // One file is named by its box already; several are each named here.
    list.hidden = !rows.length;
    list.replaceChildren(...rows.map(([source, name]) => make('span', { className: 'att-item' }, ...(rows.length > 1 ? [make('span', { textContent: name })] : []), see(source, name))));
  }
  function look(root) {
    if (!(root instanceof Element)) return;
    for (const input of [...(root.matches('input[type=file]') ? [root] : []), ...root.querySelectorAll('input[type=file]')]) if (!input.attachmentList) listFor(input);
    for (const link of [...(root.matches(savedLink) ? [root] : []), ...root.querySelectorAll(savedLink)]) {
      if (link.dataset.preview || link.matches('.att-see')) continue;
      link.dataset.preview = 'on';
      link.after(see(link.getAttribute('href'), link.textContent.trim().replace(/^Download /, '') || link.querySelector('img')?.alt || 'Attachment'));
    }
  }
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a.att-see'); if (!link) return;
    event.preventDefault(); event.stopPropagation();
    const [source, name] = chosen.get(link) ?? [link.getAttribute('href'), link.title.replace(/^Preview /, '')];
    open(source, name);
  }, true);
  document.addEventListener('change', event => { if (event.target.matches?.('input[type=file]')) listFor(event.target); });
  const start = () => { look(document.body); new MutationObserver(changes => { for (const change of changes) for (const node of change.addedNodes) look(node); }).observe(document.body, { childList: true, subtree: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  globalThis.dieselAttachments = { see };
})();
