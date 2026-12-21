// Live behaviour for the GRN & Department Inspection form: compartment, material and storage rows with their totals.
const form = document.querySelector('#entry-form');
const tables = form ? [...form.querySelectorAll('[data-grn-rows]')] : [];
if (tables.length) {
  const number = value => Number(value) || 0;
  const two = value => value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const show = (name, value) => { for (const out of form.querySelectorAll('[data-grn="' + name + '"]')) out.textContent = two(value); };
  const cell = (row, name) => row.querySelector('[data-col="' + name + '"]');
  const body = name => tables.find(table => table.dataset.grnRows === name)?.tBodies[0];
  const tag = (kind, text) => { const mark = document.createElement('span'); mark.className = 'grn-tag ' + kind; mark.textContent = text; return mark; };
  function refresh() {
    let loaded = 0, tanked = 0, shortLitres = 0, shortMm = 0, invoiced = 0, quantity = 0, amount = 0, allocated = 0;
    // The first material row takes its received quantity from the compartments until the person types their own.
    const tanks = body('compartments'), firstReceived = body('materials')?.rows[0] && cell(body('materials').rows[0], 'receivedQty');
    if (tanks && firstReceived && firstReceived.dataset.typed !== 'true') {
      const sum = [...tanks.rows].reduce((total, row) => total + number(cell(row, 'recvQty').value), 0);
      firstReceived.value = sum ? sum.toFixed(2) : '';
    }
    for (const table of tables) {
      const rows = [...table.tBodies[0].rows], store = form.querySelector('[name="' + table.dataset.grnRows + '"]'), kind = table.dataset.grnRows;
      rows.forEach((row, index) => { row.cells[0].textContent = index + 1; });
      if (kind === 'compartments') {
        store.value = JSON.stringify(rows.map(row => {
          loaded += number(cell(row, 'loadQty').value); tanked += number(cell(row, 'recvQty').value);
          shortLitres += number(cell(row, 'shortLitres').value); shortMm += number(cell(row, 'shortMm').value);
          return Object.fromEntries(['compartment', 'loadQty', 'recvQty', 'dipLevel', 'shortMm', 'shortLitres', 'remark'].map(name => [name, cell(row, name).value.trim()]).filter(([, value]) => value !== ''));
        }).filter(row => Object.keys(row).length));
      } else if (kind === 'materials') {
        store.value = JSON.stringify(rows.map(row => {
          const invoice = number(cell(row, 'invoiceQty').value), received = number(cell(row, 'receivedQty').value), rate = number(cell(row, 'rate').value);
          const blank = cell(row, 'invoiceQty').value === '' || cell(row, 'receivedQty').value === '';
          cell(row, 'discrepancy').replaceChildren(blank ? tag('none', '—') : Math.abs(invoice - received) < 0.005 ? tag('ok', 'No Discrepancy')
            : received < invoice ? tag('short', 'Shortage · ' + two(invoice - received) + ' L') : tag('excess', 'Excess · ' + two(received - invoice) + ' L'));
          cell(row, 'amount').textContent = two(received * rate);
          invoiced += invoice; quantity += received; amount += received * rate;
          return { material: cell(row, 'material').value, invoiceQty: cell(row, 'invoiceQty').value, receivedQty: cell(row, 'receivedQty').value, rate: cell(row, 'rate').value };
        }).filter(row => row.invoiceQty !== '' || row.receivedQty !== '' || row.rate !== ''));
      } else {
        store.value = JSON.stringify(rows.map(row => {
          allocated += number(cell(row, 'litres').value);
          // Permissible receiving quantity: the storage's capacity less the diesel already in it.
          const place = cell(row, 'storage').selectedOptions?.[0], note = row.querySelector('[data-col="room"]'), box = cell(row, 'litres');
          const room = place?.dataset.room === undefined ? null : Number(place.dataset.room), typed = number(box.value);
          if (note) note.textContent = room === null ? '' : 'Can take up to ' + two(room) + ' L (capacity ' + two(Number(place.dataset.capacity)) + ' − ' + two(Number(place.dataset.held)) + ' in stock)';
          const over = room !== null && typed > room + 0.005;
          box.setCustomValidity(over ? place.value + ' can take only ' + two(room) + ' L now: capacity ' + two(Number(place.dataset.capacity)) + ' L less ' + two(Number(place.dataset.held)) + ' L already in it.' : '');
          note?.classList.toggle('bad', over);
          return { storage: cell(row, 'storage').value, litres: cell(row, 'litres').value };
        }).filter(row => row.storage || row.litres !== ''));
      }
    }
    show('totalLoading', loaded); show('loadingTotal', loaded); show('totalReceived', tanked); show('receivedTotal', tanked); show('finalDieselQty', tanked);
    show('totalShortage', shortLitres); show('ltrTotal', shortLitres); show('totalMM', shortMm); show('mmTotal', shortMm);
    // Freight is charged only when it is To Pay; under FOR and To Bill the rate is nil and its box is locked.
    const freightBox = form.elements.namedItem('freightRate'), nil = (value => Boolean(value) && !/^To Pay/.test(value))(form.elements.namedItem('freightType')?.value);
    if (freightBox) { if (nil && freightBox.value !== '0') freightBox.value = '0'; freightBox.readOnly = nil; }
    const freightRate = nil ? 0 : number(freightBox?.value), freightCost = Math.round(freightRate * quantity * 100) / 100, landedCost = Math.round((amount + freightCost) * 100) / 100;
    const rated = (name, value) => { for (const out of form.querySelectorAll('[data-grn-rate="' + name + '"]')) out.textContent = value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 5 }); };
    rated('freightRateShown', freightRate); show('freightCost', freightCost); show('landedCost', landedCost); rated('landedRate', quantity ? Math.round(landedCost / quantity * 1e5) / 1e5 : 0);
    show('invoiceTotal', invoiced); show('totalQty', quantity); show('totalAmount', amount); show('allocatedQty', allocated); show('allocNeed', quantity);
    const status = form.querySelector('[data-grn-status]'), pending = quantity - allocated;
    if (status) {
      status.textContent = !quantity && !allocated ? '' : Math.abs(pending) < 0.005 ? 'Fully allocated' : pending > 0 ? two(pending) + ' L pending' : two(-pending) + ' L over';
      status.className = 'grn-st' + (!quantity && !allocated ? '' : Math.abs(pending) < 0.005 ? ' ok' : ' bad');
    }
  }
  form.addEventListener('click', event => {
    const add = event.target.closest('[data-add-row]'), remove = event.target.closest('[data-remove-row]');
    if (add) {
      const table = tables.find(item => item.dataset.grnRows === add.dataset.addRow);
      table.tBodies[0].append(table.parentElement.querySelector('template').content.cloneNode(true));
    } else if (remove) {
      const rows = remove.closest('tbody');
      if (rows.rows.length > 1) remove.closest('tr').remove();
      else for (const control of remove.closest('tr').querySelectorAll('input,select')) { if (control.dataset.col !== 'material') control.value = ''; delete control.dataset.typed; }
    } else return;
    refresh();
  });
  form.addEventListener('input', event => {
    // Typing a received quantity on the first material row stops it following the compartments; clearing it lets it follow again.
    const first = body('materials')?.rows[0];
    if (event.isTrusted && first && event.target === cell(first, 'receivedQty')) { if (event.target.value === '') delete event.target.dataset.typed; else event.target.dataset.typed = 'true'; }
    refresh();
  });
  form.addEventListener('change', refresh);
  const freight = form.querySelector('[data-grn-freight-bill]');
  freight?.addEventListener('change', () => { form.elements.namedItem('freightInBill').value = freight.checked ? 'Yes' : ''; });
  // A saved receipt whose first material row differs from its compartments keeps what was typed.
  const savedFirst = body('materials')?.rows[0] && cell(body('materials').rows[0], 'receivedQty');
  if (savedFirst?.value) {
    const sum = [...(body('compartments')?.rows ?? [])].reduce((total, row) => total + number(cell(row, 'recvQty').value), 0);
    if (Math.abs(sum - number(savedFirst.value)) >= 0.005) savedFirst.dataset.typed = 'true';
  }
  // The hidden row fields must be current before the shared form script reads them on submit.
  form.addEventListener('submit', refresh, true);
  refresh();
}

// Material In No.: the Material In/Gate Entry numbers of the chosen site that no GRN has received yet.
{
  const site = form?.querySelector('[data-grn-site]'), list = form?.querySelector('[data-grn-material-in]');
  // On a saved, locked record the box shows what was saved; nothing is fetched.
  if (site && list && !list.closest('[data-locked]')) {
    const option = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });
    async function load(keep) {
      list.replaceChildren(option('', site.value ? 'Loading…' : 'Select a site first'));
      if (!site.value) return;
      try {
        const response = await fetch('/entries/material-in/numbers.json?' + new URLSearchParams({ site: site.value, record: list.dataset.record }), { headers: { Accept: 'application/json' } });
        if (!response.ok) throw Error();
        const rows = await response.json();
        list.replaceChildren(option('', rows.length ? 'Select Material In No.' : 'No Material In waiting at this site'),
          ...rows.map(row => option(row.number, row.number + (row.vehicle ? ' · ' + row.vehicle : ''))));
        if (keep && !rows.some(row => row.number === keep)) list.append(option(keep, keep));
        list.value = keep || '';
        known = rows;
      } catch { list.replaceChildren(option('', 'Could not load Material In numbers')); }
    }
    // Choosing a Material In No. brings its purchase order and whatever the gate entry already recorded. Each box stays editable.
    let known = [];
    const note = form.querySelector('[data-grn-fetch-note]'), named = name => form.elements.namedItem(name);
    function put(name, value) {
      const control = named(name);
      if (!control || value === '' || value === undefined || value === null) return false;
      if (control.tagName === 'SELECT') {
        // A list holds codes ("T012 · ASHOK ROADWAYS"); a name typed at the gate ("Ashok Roadways") picks the same entry.
        const fold = text => String(text).normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        const wanted = fold(value), options = [...control.options].filter(item => item.value);
        const match = options.find(item => item.value === String(value)) ?? options.find(item => fold(item.value) === wanted)
          ?? options.find(item => fold(item.textContent) === wanted || fold(item.textContent).endsWith(' ' + wanted) || fold(item.textContent.split('·').slice(1).join('·')) === wanted);
        if (!match) return false;
        value = match.value;
      }
      control.value = value; control.dispatchEvent(new Event('change', { bubbles: true })); return true;
    }
    list.addEventListener('change', () => {
      const row = known.find(item => item.number === list.value), order = named('po');
      if (!row) { if (note) note.hidden = true; inwardInvoice(null); return; }
      if (row.orderId && ![...order.options].some(item => item.value === row.orderId)) order.append(option(row.orderId, row.order || 'Purchase order'));
      const chosen = [...order.options].find(item => item.value === row.orderId);
      if (chosen && row.landedRate !== '') chosen.dataset.rate = row.landedRate;
      const filled = [['po', row.orderId], ['supplier', row.party], ['transporter', row.transporter], ['vehicleNo', row.vehicle], ['driverName', row.driverName], ['lrNo', row.lrNo], ['lrDate', row.lrDate],
        ['freightType', row.freightType], ['freightRate', row.freightRate], ['refDocNo', row.invoiceNo], ['refDocDate', row.invoiceDate], ['refAmount', row.invoiceAmount],
        ['loadingDensity', row.loadingDensity], ['loadingTemperature', row.loadingTemperature],
        // Loading is when the invoice was made: its date and time, which can still be changed by hand.
        ['loadingDate', row.invoiceDate], ['loadingTime', row.invoiceTime]].filter(([name, value]) => put(name, value)).length;
      const first = form.querySelector('[data-grn-rows="materials"] tbody tr [data-col="invoiceQty"]');
      if (first && row.invoiceLitres) { first.value = row.invoiceLitres; first.dispatchEvent(new Event('input', { bubbles: true })); }
      inwardInvoice(row);
      if (note) { note.hidden = false; note.textContent = 'Fetched from ' + row.number + (row.order ? ' and purchase order ' + row.order : '') + ': ' + filled + ' boxes filled. Check them before saving.'; }
    });
    // A typed invoice date is the loading date too, unless the loading date was changed by hand.
    const refDate = named('refDocDate'), loadDate = named('loadingDate');
    if (refDate && loadDate) {
      loadDate.addEventListener('input', () => { loadDate.dataset.typed = '1'; });
      refDate.addEventListener('change', () => { if (!loadDate.dataset.typed && refDate.value) { loadDate.value = refDate.value; loadDate.dispatchEvent(new Event('change', { bubbles: true })); } });
    }
    // The Material In's invoice is attached to the GRN on save when no new invoice is chosen; say so under the Invoice box.
    const invoiceBox = form.querySelector('input[type=file][name=invoiceFile]');
    const invoiceNote = invoiceBox?.closest('label')?.querySelector('small');
    const plainNote = invoiceNote?.textContent ?? '';
    let inward = null;
    function inwardInvoice(row) {
      inward = row; if (!invoiceNote) return;
      const saved = (() => { try { return JSON.parse(invoiceBox.dataset.saved || '[]'); } catch { return []; } })();
      const files = row?.invoiceFiles ?? [];
      if (invoiceBox.files.length || saved.length || !files.length) { invoiceNote.textContent = plainNote; return; }
      invoiceNote.replaceChildren('Will use the invoice from Material In ' + row.number + ': ');
      files.forEach((file, index) => {
        const link = document.createElement('a'); link.href = '/entries/file/' + encodeURIComponent(file.id); link.target = '_blank'; link.rel = 'noopener'; link.textContent = file.name;
        if (index) invoiceNote.append(', ');
        invoiceNote.append(link);
      });
      invoiceNote.append('. Choose a file only to replace it.');
    }
    invoiceBox?.addEventListener('change', () => inwardInvoice(inward));
    site.addEventListener('change', () => { known = []; load(''); });
    load(list.value);
  }
}

// Diesel Rate: the Landed Rate of the chosen purchase order, on every material row. Amounts and totals follow it.
{
  const order = form?.querySelector('[data-grn-order]'), materials = form?.querySelector('[data-grn-rows="materials"]');
  if (order && materials) {
    function applyRate() {
      const rate = order.selectedOptions[0]?.dataset.rate;
      if (!rate) return;
      for (const input of materials.tBodies[0].querySelectorAll('[data-col="rate"]')) input.value = rate;
      materials.dispatchEvent(new Event('input', { bubbles: true }));
    }
    order.addEventListener('change', applyRate);
    form.querySelector('[data-add-row="materials"]')?.addEventListener('click', () => setTimeout(applyRate));
  }
}

// Storage Allocation: the storage locations of the chosen Site, so diesel diverted to another site is stored there.
{
  const site = form?.querySelector('[data-grn-site]'), table = form?.querySelector('table[data-site-storages]');
  if (site && table && !table.closest('[data-locked]')) {
    const bySite = JSON.parse(table.dataset.siteStorages || '{}');
    const fill = (select, keep) => {
      const places = bySite[site.value] ?? [], kept = keep && places.some(place => place.code === select.value) ? select.value : '';
      select.replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: site.value ? (places.length ? 'Select Storage Location' : 'No storage location listed for this site') : 'Select a site first' }),
        ...places.map(place => { const option = Object.assign(document.createElement('option'), { value: place.code, textContent: place.label });
          if (place.room !== undefined) Object.assign(option.dataset, { room: place.room, capacity: place.capacity, held: place.held });
          return option; }));
      select.value = kept;
    };
    site.addEventListener('change', () => {
      // A storage of the earlier site is cleared: it does not exist at the new one.
      for (const select of table.querySelectorAll('select[data-col="storage"]')) fill(select, true);
      const blank = table.parentElement.querySelector('template')?.content.querySelector('select[data-col="storage"]');
      if (blank) fill(blank, false);
      form.dispatchEvent(new Event('change'));
    });
  }
}

// Unloaded By: the Employee Master's people of the chosen site.
{
  const site = form?.querySelector('[data-grn-site]'), list = form?.querySelector('[data-grn-unloaded]');
  if (site && list && !list.closest('[data-locked]')) {
    const crew = JSON.parse(list.dataset.employees || '{}');
    // The same site however it is spelt: "OC" and "OB" are one pit, and brackets and case do not matter.
    const same = value => String(value ?? '').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\boc\b/g, 'ob').trim().replace(/\s+/g, ' ');
    const option = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });
    site.addEventListener('change', () => {
      const key = Object.keys(crew).find(name => same(name) === same(site.value)), people = key ? crew[key] : [];
      list.replaceChildren(option('', !site.value ? 'Select a site first' : people.length ? 'Select employee' : 'No employees listed for this site'), ...people.map(name => option(name, name)));
    });
  }
}
