// Layout helpers every Diesel page shares.
// 1. A saved record's Linked documents strip moves up under the record's heading, where it is seen first.
// 2. Every register gets a filter box under each column heading: typing narrows the rows on this page at once, and the
//    total row then adds only the rows still shown (drafts and returned entries are left out, as in the server's total).
{
  // The register link, the status and "site · date" of a saved record sit on one row.
  const back = document.querySelector('main > .record-back'), bar = back?.nextElementSibling;
  if (back && bar?.classList.contains('bar')) { back.classList.add('in-bar'); bar.prepend(back); }
  const chain = document.querySelector('main .doc-chain');
  const head = document.querySelector('main .doc-head') ?? document.querySelector('main h1');
  if (chain && head) head.after(chain);

  // A saved record shows an empty box as "—", not the "Select…" or "e.g." hint of the form it was made in.
  for (const box of document.querySelectorAll('[data-locked] select, .record-locked select')) {
    const chosen = box.selectedOptions?.[0];
    if (!box.value && chosen) chosen.textContent = '—';
  }
  for (const box of document.querySelectorAll('[data-locked] input[placeholder], [data-locked] textarea[placeholder]')) if (!box.value) box.placeholder = '—';

  const amount = text => {
    const value = Number.parseFloat(String(text).replace(/[^0-9.-]/g, ''));
    return Number.isFinite(value) ? value : 0;
  };
  const figure = value => value.toLocaleString('en-IN', { maximumFractionDigits: 2 });

  for (const table of document.querySelectorAll('table.register-table')) {
    const headRow = table.tHead?.rows[0], body = table.tBodies[0];
    if (!headRow || !body || body.rows.length < 2) continue;
    const rows = [...body.rows];
    const filterRow = headRow.cloneNode(false);
    filterRow.className = 'column-filters';
    const boxes = [];
    [...headRow.cells].forEach((cell, index) => {
      const th = document.createElement('th');
      const name = cell.textContent.trim();
      if (name && !cell.classList.contains('pick') && !cell.classList.contains('row-actions-head')) {
        const box = Object.assign(document.createElement('input'), { type: 'search', placeholder: 'Filter', autocomplete: 'off' });
        box.setAttribute('aria-label', 'Filter ' + name);
        box.dataset.column = String(index);
        if (cell.classList.contains('number')) th.className = 'number';
        th.append(box);
        boxes.push(box);
      }
      filterRow.append(th);
    });
    headRow.after(filterRow);

    // Where each column sits in the total row, counting the cells a wide cell covers.
    const foot = table.tFoot?.rows[0];
    const footCells = new Map();
    if (foot) {
      let at = 0;
      for (const cell of foot.cells) {
        if (cell.classList.contains('number')) footCells.set(at, { cell, original: cell.textContent });
        at += cell.colSpan || 1;
      }
    }
    const label = foot?.cells[0], labelText = label?.innerHTML;
    const statusColumn = [...headRow.cells].findIndex(cell => cell.textContent.trim() === 'Status');
    const note = Object.assign(document.createElement('p'), { className: 'filter-note', hidden: true });
    note.setAttribute('aria-live', 'polite');
    table.closest('.scroll')?.before(note);

    const apply = () => {
      const wanted = boxes.map(box => [Number(box.dataset.column), box.value.trim().toLowerCase()]).filter(([, value]) => value);
      let shown = 0;
      for (const row of rows) {
        const keep = wanted.every(([column, value]) => globalThis.dieselSmart ? globalThis.dieselSmart.match(row.cells[column]?.textContent ?? '', value) : (row.cells[column]?.textContent ?? '').toLowerCase().includes(value));
        row.hidden = !keep;
        if (keep) shown += 1;
      }
      note.hidden = !wanted.length;
      note.textContent = wanted.length ? `Showing ${shown} of ${rows.length} rows on this page.` : '';
      for (const [column, { cell, original }] of footCells) {
        if (!wanted.length) { cell.textContent = original; continue; }
        const counted = rows.filter(row => !row.hidden && !/Draft|Returned/.test(row.cells[statusColumn]?.textContent ?? ''));
        cell.textContent = figure(counted.reduce((total, row) => total + amount(row.cells[column]?.textContent), 0));
      }
      if (label) label.innerHTML = wanted.length ? `Total · ${shown} shown <small>drafts and returned entries not added</small>` : labelText;
    };
    for (const box of boxes) box.addEventListener('input', apply);
  }
}

// Section headers of every form carry a small icon for what the section holds (truck for supplier and vehicle,
// droplets for material, paperclip-like file for attachments …), so a long form is quicker to scan.
{
  const shapes = {"file": "<path d=\"M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z\"/><path d=\"M14 2v4a2 2 0 0 0 2 2h4\"/><path d=\"M10 9H8\"/><path d=\"M16 13H8\"/><path d=\"M16 17H8\"/>", "truck": "<path d=\"M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2\"/><path d=\"M15 18H9\"/><path d=\"M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14\"/><circle cx=\"17\" cy=\"18\" r=\"2\"/><circle cx=\"7\" cy=\"18\" r=\"2\"/>", "droplets": "<path d=\"M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05z\"/><path d=\"M12.56 6.6A10.97 10.97 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97\"/>", "clipboard": "<rect x=\"8\" y=\"2\" width=\"8\" height=\"4\" rx=\"1\"/><path d=\"M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2\"/><path d=\"M12 11h4\"/><path d=\"M12 16h4\"/><path d=\"M8 11h.01\"/><path d=\"M8 16h.01\"/>", "warehouse": "<path d=\"M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z\"/><path d=\"M6 18h12\"/><path d=\"M6 14h12\"/><rect x=\"6\" y=\"10\" width=\"12\" height=\"12\"/>", "receipt": "<path d=\"M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z\"/><path d=\"M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8\"/><path d=\"M12 17.5v-11\"/>", "rupee": "<path d=\"M6 3h12\"/><path d=\"M6 8h12\"/><path d=\"m6 13 8.5 8\"/><path d=\"M6 13h3\"/><path d=\"M9 13c6.667 0 6.667-10 0-10\"/>", "calendar": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"18\" rx=\"2\"/><path d=\"M16 2v4\"/><path d=\"M8 2v4\"/><path d=\"M3 10h18\"/>", "list": "<path d=\"M3 6h.01\"/><path d=\"M3 12h.01\"/><path d=\"M3 18h.01\"/><path d=\"M8 6h13\"/><path d=\"M8 12h13\"/><path d=\"M8 18h13\"/>", "gauge": "<path d=\"m12 14 4-4\"/><path d=\"M3.34 19a10 10 0 1 1 17.32 0\"/>", "pin": "<path d=\"M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z\"/><circle cx=\"12\" cy=\"10\" r=\"3\"/>", "package": "<path d=\"m16 16 2 2 4-4\"/><path d=\"M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14\"/><path d=\"m7.5 4.27 9 5.15\"/><path d=\"M3.29 7 12 12l8.71-5\"/><path d=\"M12 22V12\"/>", "wallet": "<path d=\"M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1\"/><path d=\"M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4\"/>"};
  const pick = [[/supplier|vehicle|transport|tanker/i, 'truck'], [/material|fuel item|diesel|quantity|storage & issue|issue/i, 'droplets'],
    [/attach|narration/i, 'file'], [/storage|stock/i, 'warehouse'], [/invoice|bill|reference/i, 'receipt'], [/tax|payment|amount|account|rate|freight|footer/i, 'rupee'],
    [/inspection|measurement|density/i, 'gauge'], [/delivery|date|schedule/i, 'calendar'], [/entry details|request|document|details/i, 'list'], [/reason|remark/i, 'clipboard']];
  const heads = document.querySelectorAll('.grn-panel-head h2, .pb-panel-head h2, .vch-mh, .fir .mh, .indent-card > legend, .order-card > legend');
  for (const head of heads) {
    if (head.querySelector('.sec-ic')) continue;
    const name = pick.find(([test]) => test.test(head.textContent))?.[1];
    if (!name) continue;
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'sec-ic'); icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('fill', 'none'); icon.setAttribute('stroke', 'currentColor'); icon.setAttribute('stroke-width', '2');
    icon.setAttribute('stroke-linecap', 'round'); icon.setAttribute('stroke-linejoin', 'round');
    icon.innerHTML = shapes[name];
    const number = head.querySelector(':scope > i, :scope > .grn-num');
    if (number) number.after(icon); else head.prepend(icon);
  }
}

// Printing: if a page fits on one A4 page at a readable size (down to 55%), it is printed on one page. When the browser
// lays the page out for paper, its height is read and the print size set so it fits; afterwards it is put back.
{
  const paperHeight = (297 - 24) * 96 / 25.4;
  const main = document.querySelector('main');
  const paper = matchMedia('print');
  const fit = () => {
    if (!main) return;
    const root = document.documentElement;
    if (!paper.matches) { root.style.removeProperty('--print-zoom'); return; }
    const start = main.querySelector('.print-head') ? 0.82 : 1, smallest = 0.55;
    root.style.setProperty('--print-zoom', String(start));
    const height = main.getBoundingClientRect().height / start, needed = paperHeight * 0.96 / height;
    const chosen = needed >= start ? start : needed >= smallest ? Math.floor(needed * 100) / 100 : start;
    root.style.setProperty('--print-zoom', String(chosen));
  };
  paper.addEventListener('change', fit);
  addEventListener('beforeprint', () => requestAnimationFrame(fit));
  addEventListener('afterprint', () => document.documentElement.style.removeProperty('--print-zoom'));
}

// The profile menu closes on a click outside it or on Esc.
{
  const menu = document.querySelector('.profile-menu');
  if (menu) {
    document.addEventListener('click', event => { if (menu.open && !menu.contains(event.target)) menu.open = false; });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });
  }
}

// OTP approval: Confirm sends the OTPs typed for each approver; Resend OTP sends new ones.
{
  const panel = document.querySelector('[data-otp-record]');
  if (panel) {
    const say = (text, bad) => { const out = panel.querySelector('.otp-message'); out.textContent = text; out.classList.toggle('bad', Boolean(bad)); };
    const post = async (step, body) => {
      const response = await fetch('/entries/record/' + encodeURIComponent(panel.dataset.otpRecord) + '/otp/' + step, { method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ actor: document.body.dataset.actor, ...body }) });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(answer.error || 'That did not work. Refresh the page and try again.');
      return answer;
    };
    const buttons = [...panel.querySelectorAll('button')];
    const run = async (step, body) => {
      buttons.forEach(button => { button.disabled = true; });
      try {
        const answer = await post(step, body);
        say(answer.message || 'Done.');
        if (answer.approved || step === 'resend') setTimeout(() => location.reload(), 900);
      } catch (error) { say(error.message, true); }
      finally { buttons.forEach(button => { button.disabled = false; }); }
    };
    panel.querySelector('[data-otp-confirm]').addEventListener('click', () => {
      const codes = Object.fromEntries([...panel.querySelectorAll('[data-otp-key]')].filter(box => box.value.trim()).map(box => [box.dataset.otpKey, box.value.trim()]));
      if (!Object.keys(codes).length) return say('Type the OTP one approver gave you, then press Confirm OTP.', true);
      run('confirm', { codes });
    });
    panel.querySelector('[data-otp-resend]').addEventListener('click', () => run('resend', {}));
    panel.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.matches('[data-otp-key]')) { event.preventDefault(); panel.querySelector('[data-otp-confirm]').click(); } });
  }
}
