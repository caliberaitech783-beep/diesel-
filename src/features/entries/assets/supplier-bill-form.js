// Live behaviour for the Supplier bill match (Purchase Bill & Pass) form: party and pending-bill pickers,
// the material lines of the chosen GRN, the bill footer and the pass figures, and the confirmation before passing.
import { billFigures, passFigures } from './supplier-bill-figures.js';

{
  const form = document.querySelector('#entry-form'), sheet = form?.querySelector('[data-pb-sheet]');
  if (sheet) {
    const locked = Boolean(sheet.closest('[data-locked]'));
    const read = selector => { try { return JSON.parse(sheet.querySelector(selector)?.textContent || 'null'); } catch { return null; } };
    const bills = read('[data-pb-bills]') ?? [], vendors = read('[data-pb-vendors]') ?? {}, companyGst = read('[data-pb-company-gst]') ?? {};
    const box = name => form.elements.namedItem(name);
    const out = name => sheet.querySelectorAll('[data-pb="' + name + '"]');
    const put = (name, text) => { for (const node of out(name)) node.textContent = text; };
    const two = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const whole = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 3 });
    const dmy = day => day ? String(day).split('-').reverse().join('-') : '—';
    const search = sheet.querySelector('[data-pb-bill-search]'), list = sheet.querySelector('[data-pb-bill-list]');
    const party = box('party'), location = box('location');
    let chosen = bills.find(bill => bill.id === box('grn').value) ?? null;

    const help = (control, html) => { const note = control.closest('.pb-field')?.querySelector('.pb-help'); if (note) note.innerHTML = html || '&nbsp;'; };
    const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    const vendor = () => vendors[party.value.trim()] ?? Object.entries(vendors).find(([name]) => name.toLowerCase() === party.value.trim().toLowerCase())?.[1];
    // The posting date goes back one day, or to an earlier receiving date.
    const passDay = box('passDate'), received = box('day'), passFrom = () => { if (!passDay?.dataset.yesterday) return; const day = received?.value, yesterday = passDay.dataset.yesterday; passDay.min = day && day < yesterday ? day : yesterday; };
    received?.addEventListener('change', passFrom); passFrom();
    const pending = () => bills.filter(bill => bill.party.toLowerCase() === party.value.trim().toLowerCase() && (!location.value || bill.location === location.value));

    // Company GSTIN is the GST No. of the chosen location in the Location Master.
    function gstCheck() {
      if (locked) return;
      const gstin = companyGst[location.value] || '';
      box('companyGstin').value = gstin; put('companyGstin', gstin || '—');
      help(sheet.querySelector('[data-pb="companyGstin"]'), location.value && !gstin ? '<b class="pb-bad">No GST No. for this location in the Location Master</b>' : '');
    }
    function partyNote() {
      const found = chosen ?? vendor();
      help(party, found?.city ? '<b>' + esc(found.city) + '</b>' + (locked || chosen ? '' : ' · ' + pending().length + ' pending bill(s)') : party.value.trim() && !locked ? pending().length + ' pending bill(s)' : '');
      put('gstin', chosen?.gstin || vendor()?.gstin || '—'); put('pan', chosen?.pan || vendor()?.pan || '—');
      gstCheck();
    }
    function chooseNature(nature, payee) {
      // The party's TDS nature from the Account Master, with its rate from the Tax Master (TDS).
      const select = box('tdsNature');
      if (!nature || locked) return;
      const same = text => String(text ?? '').trim().toLowerCase();
      const option = [...select.options].find(item => same(item.value) === same(nature) || same(item.value).startsWith(same(nature) + ' ·'))
        ?? (/purchase/i.test(nature) ? [...select.options].find(item => /194\s*-?\s*q/i.test(item.value)) : null);
      if (!option) return;
      select.value = option.value;
      if (option.dataset.rate !== '') box('tdsPercent').value = option.dataset.rate;
    }
    // The invoice already attached on the GRN or its Material In is shown and used, unless a new file is chosen here.
    function carried(bill) {
      const file = box('invoiceFile'), drop = sheet.querySelector('[data-pb-drop]'), own = JSON.parse(file.dataset.own ?? file.dataset.saved ?? '[]');
      file.dataset.own = JSON.stringify(own);
      const earlier = own.length ? [] : bill?.invoice?.files ?? [];
      file.dataset.saved = JSON.stringify(own.length ? own : earlier);
      if (file.files.length) return;
      drop.classList.toggle('has', own.length > 0 || earlier.length > 0);
      put('file', own.length ? own.map(item => item.name).join(', ') : earlier.length ? earlier.map(item => item.name).join(', ') + ' · from ' + bill.invoice.from : 'Attach invoice');
    }
    function pick(bill, keepText = false) {
      chosen = bill ?? null;
      if (!keepText) search.value = bill ? bill.bill : '';
      box('grn').value = bill?.id ?? ''; box('bill').value = bill?.bill ?? ''; box('billDate').value = bill?.billDate ?? '';
      if (bill && !location.value) location.value = bill.location;
      if (bill) {
        box('bedRate').value = bill.bedRate ?? ''; box('vat').value = bill.vatPercent ?? ''; box('roundOff').value = '';
        // Filled from the purchase order and still open to change: the bill is figured on whatever is typed.
        for (const name of ['bedRate', 'vat']) { box(name).readOnly = false; box(name).title = 'From the purchase order ' + (bill.po || '') + ' · type to change'; }
        chooseNature(bill.tdsNature, bill.tdsPayee);
      }
      carried(bill);
      search.setCustomValidity('');
      put('po', bill?.po || '—'); put('billDate', dmy(bill?.billDate)); put('transactionType', bill?.transactionType || '—');
      put('grnNo', bill?.grn.no || '—'); put('grnDay', dmy(bill?.grn.day)); put('challan', bill?.grn.challan || '—'); put('vehicle', bill?.grn.vehicle || '—');
      help(search, bill ? 'GRN <b>' + esc(bill.grn.no) + '</b>' + (bill.siteName ? ' · ' + esc(bill.siteName) : '') : '');
      lines(); partyNote(); refresh();
    }
    function lines() {
      const body = sheet.querySelector('[data-pb-lines]'), rows = chosen?.lines ?? [];
      put('materials', rows.length ? rows.length + ' material(s)' : '');
      if (!rows.length) { body.innerHTML = '<tr><td colspan="9" class="pb-empty">Select party and bill no. to fetch materials</td></tr>'; return; }
      body.innerHTML = rows.map((line, index) => {
        const short = line.chq - line.rec;
        return '<tr><td>' + (index + 1) + '</td><td>' + esc(line.po || chosen.po) + '</td><td><b class="pb-mat">' + esc(line.material) + '</b>' + (short > 0.0005 ? '<span class="pb-chip short">Short ' + whole(short) + '</span>' : '')
          + '</td><td>' + esc(line.hsn || '—') + '</td><td>' + esc(line.unit) + '</td><td class="n">' + whole(line.chq) + '</td><td class="n">' + whole(line.rec) + '</td><td class="n">'
          + Number(line.rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 5 }) + '</td><td class="n"><b>' + two(Math.round(line.chq * line.rate * 100) / 100) + '</b></td></tr>';
      }).join('');
    }
    function refresh() {
      const rows = chosen?.lines ?? [], bill = billFigures(rows, { bedRate: box('bedRate').value, vatPercent: box('vat').value, roundOff: box('roundOff').value });
      // TDS once per PO: the basic already taxed on the PO's advances comes off this bill's TDS base.
      const pass = passFigures(bill, { tdsPercent: box('tdsPercent').value, taxed: chosen?.advanceTaxed?.left ?? 0 });
      put('chq', rows.length ? whole(bill.qty) : '—'); put('rec', rows.length ? whole(bill.received) : '—'); put('lineAmount', rows.length ? two(bill.base) : '—');
      put('base', two(bill.base)); put('bed', two(bill.bed)); put('vat', two(bill.vat)); put('pb', two(bill.pb));
      const round = sheet.querySelector('[data-pb="roundOff"]');
      if (!round.querySelector('input')) round.textContent = two(bill.roundOff);
      round.classList.toggle('man', bill.typedRoundOff);
      round.title = bill.typedRoundOff ? 'Edited · auto ' + two(bill.auto) + ' · double-click to change' : 'Double-click to edit';
      put('pass', two(pass.pass)); put('tdsOn', two(pass.tdsOn)); put('tds', two(pass.tds)); put('net', two(pass.net));
      // Where the PO's advances already carried TDS, the base says so: bill basic less what was taxed on the advances.
      const on = sheet.querySelector('[data-pb="tdsOn"]');
      // Only the figure is shown; how it was reached is in the tooltip.
      if (on) on.title = pass.taxedBefore ? 'Basic ' + two(bill.base) + ' less ' + two(pass.taxedBefore) + ' taxed on advance ' + chosen.advanceTaxed.advances.map(item => item.number).join(', ') : '';
      // A bill above what its PO allows is refused: the warning offers Amend PO. A bill opened only to read has nothing to pass.
      let over = sheet.querySelector('[data-pb-over]');
      const limit = chosen?.poLimit, excess = limit ? Math.round((bill.pb - limit.left) * 100) / 100 : 0;
      if (!locked && limit && excess > 1) {
        if (!over) { over = document.createElement('div'); over.className = 'pb-over'; over.dataset.pbOver = ''; sheet.querySelector('[data-pb="pb"]')?.closest('.pb-srow')?.after(over); }
        over.replaceChildren();
        const text = document.createElement('span');
        text.textContent = 'P.B. amount is ₹ ' + two(excess) + ' more than PO ' + chosen.po + ' allows (₹ ' + two(limit.left) + '). The bill cannot be passed until the PO is amended.';
        const link = document.createElement('a'); link.className = 'pb-amend'; link.href = '/entries/new/E2?amend=' + encodeURIComponent(chosen.orderId); link.target = '_blank'; link.rel = 'noopener'; link.textContent = 'Amend PO';
        over.append(text, link);
      } else over?.remove();
      return { bill, pass };
    }

    // The pending bills of the party, listed like the template's combobox: bill, date, GRN and quantity.
    let at = -1, shown = [];
    const draw = () => {
      list.hidden = false;
      if (!party.value.trim()) { list.innerHTML = '<div class="pb-cbe">Select party first</div>'; return; }
      if (!shown.length) { list.innerHTML = '<div class="pb-cbe">No pending GRN bill for this party' + (location.value ? ' at ' + esc(location.value) : '') + '</div>'; return; }
      list.innerHTML = shown.map((bill, index) => '<div class="pb-cbi' + (index === at ? ' on' : '') + '" role="option" data-i="' + index + '"><b>' + esc(bill.bill) + '</b><small>' + dmy(bill.billDate) + ' · GRN '
        + esc(bill.grn.no) + ' · ' + dmy(bill.grn.day) + (bill.siteName ? ' · ' + esc(bill.siteName) : '') + '</small><em>' + whole(bill.lines.reduce((sum, line) => sum + line.chq, 0)) + ' L</em></div>').join('');
    };
    const openList = () => { const text = chosen ? '' : search.value.trim().toUpperCase(); shown = pending().filter(bill => !text || bill.bill.toUpperCase().includes(text)); at = shown.length ? 0 : -1; draw(); };
    const close = () => { list.hidden = true; };
    if (!locked) {
      search.addEventListener('focus', () => { search.select(); openList(); });
      // Once a GRN bill is picked, the box keeps it and the text typed is the bill number (the supplier's own); clearing it un-picks.
      search.addEventListener('input', () => {
        if (chosen && search.value.trim()) { box('bill').value = search.value.trim(); search.setCustomValidity(''); openList(); return; }
        if (chosen) pick(null, true); openList();
      });
      search.addEventListener('blur', () => setTimeout(() => {
        close();
        if (!chosen && search.value.trim()) {
          const match = pending().find(bill => bill.bill.toUpperCase() === search.value.trim().toUpperCase());
          if (match) pick(match); else search.setCustomValidity('Pick a pending GRN bill of this party from the list.');
        }
      }, 150));
      search.addEventListener('keydown', event => {
        const opened = !list.hidden;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          if (!opened) return openList();
          if (!shown.length) return;
          at = (at + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; draw();
        } else if (event.key === 'Enter') {
          event.preventDefault(); event.stopPropagation();
          if (opened && shown[at]) pick(shown[at]);
          if (chosen) { close(); box('supplyNature').focus(); }
        } else if (event.key === 'Escape') close();
      });
      list.addEventListener('mousedown', event => {
        const item = event.target.closest('.pb-cbi');
        if (!item) return;
        event.preventDefault(); pick(shown[Number(item.dataset.i)]); close(); box('supplyNature').focus();
      });
      party.addEventListener('input', () => {
        if (chosen && chosen.party.toLowerCase() !== party.value.trim().toLowerCase()) pick(null);
        const found = vendor(); if (found && !chosen) chooseNature(found.tdsNature, found.tdsPayee);
        partyNote(); refresh();
        const waiting = pending(); if (waiting.length === 1 && !chosen) pick(waiting[0]);
      });
      location.addEventListener('change', () => { if (chosen && location.value && chosen.location !== location.value) pick(null); partyNote(); });
      box('tdsNature').addEventListener('change', () => { const option = box('tdsNature').selectedOptions[0]; if (option?.dataset.rate !== '' && option?.dataset.rate !== undefined) box('tdsPercent').value = option.dataset.rate; refresh(); });
      for (const name of ['bedRate', 'vat', 'tdsPercent']) box(name).addEventListener('input', refresh);
      box('invoiceFile').addEventListener('change', () => {
        const files = [...box('invoiceFile').files], drop = sheet.querySelector('[data-pb-drop]');
        drop.classList.toggle('has', files.length > 0 || JSON.parse(box('invoiceFile').dataset.saved || '[]').length > 0);
        if (files.length) put('file', files.map(file => file.name).join(', '));
      });

      // Round off is worked out; double-click (or Enter) on it to type another figure.
      const round = sheet.querySelector('[data-pb="roundOff"]');
      const edit = () => {
        if (!chosen || round.querySelector('input')) return;
        const input = document.createElement('input');
        input.type = 'text'; input.inputMode = 'decimal'; input.setAttribute('form', 'pb-round-off'); input.className = 'pb-rnd-input';
        input.value = refresh().bill.roundOff; round.replaceChildren(input); input.focus(); input.select();
        const done = keep => {
          if (!round.contains(input)) return;
          if (keep) { const typed = input.value.trim(); box('roundOff').value = typed === '' || !Number.isFinite(Number(typed)) || Number(typed) === billFigures(chosen.lines, { bedRate: box('bedRate').value, vatPercent: box('vat').value }).auto ? '' : typed; }
          round.replaceChildren(); refresh();
        };
        input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); done(true); } else if (event.key === 'Escape') done(false); });
        input.addEventListener('blur', () => done(true));
      };
      round.addEventListener('dblclick', edit);
      round.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); edit(); } });

      // A saved bill keeps its bill details locked while it waits to be passed; Edit Bill opens them again.
      const billPanel = sheet.querySelector('[data-pb-bill]'), editButton = sheet.querySelector('[data-pb-edit]');
      if (sheet.dataset.saved === 'true') {
        billPanel.classList.add('pb-locked'); editButton.hidden = false;
        for (const control of billPanel.querySelectorAll('input:not([type=hidden]),select')) control.setAttribute('tabindex', '-1');
        editButton.addEventListener('click', () => {
          billPanel.classList.remove('pb-locked'); editButton.hidden = true;
          for (const control of billPanel.querySelectorAll('[tabindex="-1"]')) control.removeAttribute('tabindex');
          box('supplyNature').focus();
        });
      }

      // Saving checks the bill; passing checks the pass as well and asks once before posting.
      const problems = passing => {
        const found = [];
        const need = (control, message) => { if (!String(control?.value ?? '').trim()) found.push([control, message]); };
        need(location, 'Select the location.'); need(box('day'), 'Select the receiving date.'); need(party, 'Enter the party name.');
        if (!chosen) found.push([search, party.value.trim() ? 'Pick a pending bill of ' + party.value.trim() + ' from Bill No.' : 'Pick a pending bill from Bill No.']);
        need(box('documentType'), 'Select the document type.');
        need(box('supplyNature'), 'Select the nature of supply.');
        if (passing) {
          for (const control of sheet.querySelectorAll('[data-pass-required]')) need(control, control.dataset.passRequired);
          const file = box('invoiceFile');
          if (!file.files.length && !JSON.parse(file.dataset.saved || '[]').length) found.push([sheet.querySelector('[data-pb-drop]'), 'Attach the supplier invoice.']);
        }
        return found;
      };
      const message = document.querySelector('#entry-message');
      const stop = (event, found) => {
        event.preventDefault(); event.stopImmediatePropagation();
        for (const field of sheet.querySelectorAll('.pb-field.bad')) field.classList.remove('bad');
        for (const [control] of found) control.closest('.pb-field')?.classList.add('bad');
        if (sheet.querySelector('[data-pb-bill].pb-locked') && found.some(([control]) => sheet.querySelector('[data-pb-bill]').contains(control))) editButton.click();
        message.dataset.error = 'true';
        message.textContent = 'Not saved: ' + found.map(([, text]) => text).join(' ');
        found[0][0].focus?.();
      };
      const modal = sheet.querySelector('[data-pb-modal]');
      let confirmed = null;
      form.addEventListener('click', event => {
        const button = event.target.closest('button[type=submit]');
        if (!button || !['Save draft', 'Submit'].includes(button.value)) return;
        if (button === confirmed) { confirmed = null; return; }
        const found = problems(button.value === 'Submit');
        if (found.length) return stop(event, found);
        if (button.value !== 'Submit') return;
        event.preventDefault();
        const { pass } = refresh();
        sheet.querySelector('[data-pb-modal-body]').innerHTML = '<div class="pb-mrow"><span>Pass Amount</span><b>' + two(pass.pass) + '</b></div><div class="pb-mrow"><span>TDS</span><b>'
          + two(pass.deducted) + '</b></div><div class="pb-mrow last"><span><b>Net Balance</b></span><b>' + two(pass.net) + '</b></div>';
        modal.hidden = false; modal.dataset.button = 'Submit'; sheet.querySelector('[data-pb-yes]').focus();
      }, true);
      sheet.querySelector('[data-pb-no]').addEventListener('click', () => { modal.hidden = true; });
      modal.addEventListener('keydown', event => { if (event.key === 'Escape') modal.hidden = true; });
      sheet.querySelector('[data-pb-yes]').addEventListener('click', () => {
        modal.hidden = true; confirmed = form.querySelector('button[type=submit][value="Submit"]'); confirmed?.click();
      });
      form.addEventListener('input', event => event.target.closest?.('.pb-field')?.classList.remove('bad'));
      // Ctrl+S saves the bill, or passes a saved one.
      document.addEventListener('keydown', event => {
        if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
        event.preventDefault();
        form.querySelector(sheet.dataset.saved === 'true' ? 'button[type=submit][value="Submit"]' : 'button[type=submit][value="Save draft"]')?.click();
      });
    }
    if (chosen) { search.value = box('bill').value || chosen.bill; box('bill').value = search.value; lines(); }
    partyNote(); refresh();
  }
}
