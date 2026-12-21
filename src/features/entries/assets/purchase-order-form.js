// Live behaviour for the Diesel Purchase Order form: totals, rates, and the searchable indent and vendor.
import { purchaseOrderTotals, rupeesInWords } from './purchase-order-totals.js';
import { breakupAmounts, liftingLocations, pickRate, rateBreakup, ratesFor, percentText } from './purchase-order-rates.js';

const form = document.querySelector('#entry-form[data-type="E2"]');
if (form?.querySelector('[name="litres"]')) {
  const el = name => form.elements[name];
  const out = key => form.querySelector('[data-order="' + key + '"]');
  const rupee = value => '₹ ' + Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const plain = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const systemFill = (control, value) => { control.value = value; control.dispatchEvent(new Event('change', { bubbles: true })); };

  // Footer heads are no longer entered. An order saved earlier with footer heads keeps them in its hidden field.
  const footStore = el('footerRows');
  function calculate() {
    // The Landed Rate is the order's rate: the amount is quantity × Landed Rate.
    el('landedRate').value = el('rateAfter').value;
    let kept = []; try { kept = JSON.parse(footStore.value || '[]'); } catch { kept = []; }
    const t = purchaseOrderTotals({ litres: el('litres').value, rateAfter: el('rateAfter').value, footerRows: kept, basis: el('basis').value, freightRate: el('freightRate').value, landedRate: el('landedRate').value });
    out('total').textContent = rupee(t.total);
    out('words').textContent = rupeesInWords(t.total);
    // Basic Rate is the Rate Master's basic rate; Basic Amount is quantity × Basic Rate.
    const basic = breakup(t.total, t.roundOff, kept.some(row => row.head === 'Round Off' && row.rate !== undefined && row.rate !== null && row.rate !== '')).find(row => /^basic rate$/i.test(row.label ?? ''));
    const litres = Number(el('litres').value) || 0;
    out('basicRate').textContent = basic ? fiveDp(basic.rate) : '';
    out('amount').textContent = basic && litres > 0 ? rupee(Math.round(litres * Number(basic.rate) * 100) / 100) : '';
  }
  // The breakup under the P.O. Amount: the Rate Master's components per litre and for this quantity. It is saved with the order.
  // The Basic Rate shows 5 decimals.
  function fiveDp(value) { return Number(value).toLocaleString('en-IN', { minimumFractionDigits: 5, maximumFractionDigits: 5 }); }
  const breakupBox = form.querySelector('[data-breakup]'), fourDp = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  let masterRate = null, opened = true;
  function breakup(total, roundOff = 0, typed = false) {
    // An order reopened keeps the breakup it was saved with until its rate is looked up again.
    const rows = opened && !masterRate && el('rateBreakup').value !== '[]' ? JSON.parse(el('rateBreakup').value) : rateBreakup(masterRate, el('rateAfter').value);
    el('rateBreakup').value = JSON.stringify(rows.map(({ label, rate }) => ({ label, rate })));
    breakupBox.hidden = !rows.length;
    breakupBox.querySelector('tbody').replaceChildren(...breakupAmounts(rows, el('litres').value, total).map(row => {
      const line = document.createElement('tr');
      if (row.total) line.className = 'total';
      const head = Object.assign(document.createElement('th'), { scope: 'row', textContent: row.total ? 'Gross Invoice Rate / P.O. Amount' : row.label });
      line.append(head, Object.assign(document.createElement('td'), { textContent: percentText(row.percent) }), Object.assign(document.createElement('td'), { textContent: fourDp(row.rate) }), Object.assign(document.createElement('td'), { textContent: plain(row.amount) }));
      return line;
    }));
    // Round Off, worked out to bring the P.O. Amount to a whole rupee; a double-click lets it be typed.
    if (rows.length) {
      const line = document.createElement('tr'), cell = Object.assign(document.createElement('td'), { textContent: plain(roundOff), title: 'Double-click to type the round off' });
      line.className = 'po-roundoff'; line.dataset.roundoff = typed ? 'typed' : 'auto';
      line.append(Object.assign(document.createElement('th'), { scope: 'row', textContent: typed ? 'Round Off (typed)' : 'Round Off' }), document.createElement('td'), document.createElement('td'), cell);
      cell.addEventListener('dblclick', () => editRoundOff(cell, roundOff));
      breakupBox.querySelector('tbody').lastElementChild?.before(line);
    }
    return rows;
  }
  // Typing a round off keeps it on the order's Round Off row; clearing the box goes back to the worked-out one.
  function editRoundOff(cell, value) {
    const box = Object.assign(document.createElement('input'), { type: 'text', inputMode: 'decimal', value: String(value), className: 'po-roundoff-input' });
    box.setAttribute('aria-label', 'Round Off (₹)');
    cell.replaceChildren(box); box.focus(); box.select();
    const done = () => {
      let kept = []; try { kept = JSON.parse(footStore.value || '[]'); } catch { kept = []; }
      const text = box.value.replace(/,/g, '').trim(), figure = Number(text);
      kept = kept.filter(row => row.head !== 'Round Off');
      if (text !== '' && Number.isFinite(figure)) kept.push({ head: 'Round Off', legend: figure < 0 ? 'LSD' : 'LSA', rate: String(Math.abs(Math.round(figure * 100) / 100)) });
      else kept.push({ head: 'Round Off', legend: 'LSA' });
      footStore.value = JSON.stringify(kept);
      calculate();
    };
    box.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); box.blur(); } if (event.key === 'Escape') { box.value = String(value); box.blur(); } });
    box.addEventListener('blur', done, { once: true });
  }

  // Location, then site. The site list shows the sites under the chosen location; choosing a site reopens the form
  // for that site, so its indents are the ones offered.
  const place = form.querySelector('[data-order-location]'), siteBox = form.querySelector('[data-order-site]');
  if (place && siteBox) {
    const narrow = () => {
      for (const option of siteBox.options) if (option.value) option.hidden = option.disabled = Boolean(place.value) && option.dataset.location !== place.value;
      if (siteBox.selectedOptions[0]?.disabled) siteBox.value = '';
    };
    narrow();
    const opened = siteBox.value;
    place.addEventListener('change', narrow);
    siteBox.addEventListener('change', () => {
      if (!siteBox.value || siteBox.value === opened) return;
      const change = Object.assign(document.createElement('form'), { method: 'post', action: '/workspace/role', hidden: true });
      for (const [name, value] of [['site', siteBox.value], ['role', siteBox.dataset.role], ['returnTo', '/entries/new/E2'], ['orderSite', '1']]) {
        change.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
      }
      document.body.append(change);
      change.submit();
    });
  }

  // Vendor address and contact from the approved Account Master.
  const vendor = form.querySelector('.vendor-contact[data-accounts]'), accounts = JSON.parse(vendor.dataset.accounts || '{}');
  function showVendor() {
    const details = accounts[el('supplier').value];
    vendor.querySelector('[data-vendor-address]').textContent = !el('supplier').value ? 'Select a vendor to see its address.'
      : details?.address || 'No address in the Account Master.';
    vendor.querySelector('[data-vendor-contact]').textContent = details?.contact ? '☎ ' + details.contact : '';
  }

  // Indent and vendor are typed into a search box. The hidden field takes the chosen record, or nothing
  // while the text matches no record, so a half-typed name is never saved.
  for (const box of form.querySelectorAll('[data-search-for="supplier"]')) {
    const hidden = el(box.dataset.searchFor), options = [...box.list.options];
    const pick = () => {
      const text = box.value.trim().toLowerCase();
      const match = options.find(option => option.value.toLowerCase() === text);
      box.setCustomValidity(text && !match ? 'Choose one from the list.' : '');
      if (hidden.value !== (match?.dataset.value ?? '')) { hidden.value = match?.dataset.value ?? ''; hidden.dispatchEvent(new Event('change', { bubbles: true })); }
    };
    box.addEventListener('input', pick); box.addEventListener('change', pick);
    // A chosen vendor can be changed: opening the box again shows every vendor, with the chosen one as the hint.
    // Leaving the box without picking another keeps the vendor that was chosen.
    let kept = '';
    box.addEventListener('focus', () => {
      if (!box.value || box.readOnly) return;
      kept = box.value; box.placeholder = kept; box.value = '';
    });
    box.addEventListener('input', () => { kept = ''; });
    box.addEventListener('blur', () => {
      if (!box.value && kept) box.value = kept;
      kept = ''; box.placeholder = box.dataset.placeholder ?? box.placeholder;
    });
    box.dataset.placeholder = box.placeholder;
  }

  const gross = form.querySelector('[data-loading-gross]');
  gross.addEventListener('change', () => { el('loadingOnGross').value = gross.checked ? 'Yes' : 'No'; });

  // Rates come from the Rate Master for the vendor, the order's location and the PO date. A box that took its
  // rate from the master is locked; with no rate in the master the boxes stay open to type in.
  const rateNote = form.querySelector('[data-rate-note]'), masterRates = JSON.parse(rateNote.dataset.rates || '[]');
  const lock = (control, on) => { control.readOnly = on; control.classList.toggle('from-master', on); if (on) control.tabIndex = -1; else control.removeAttribute('tabindex'); };
  let fetched = null;
  function rates(replace) {
    const place = form.querySelector('[data-order-location]')?.value || rateNote.dataset.location;
    const found = pickRate(masterRates, { supplier: el('supplier').value, location: place, depot: el('depot').value, day: el('day').value });
    fetched = ratesFor(found.rate);
    masterRate = found.rate; if (replace) opened = false;
    rateNote.textContent = found.reason || (fetched ? 'Rates are from the Rate Master' + (found.rate.depot ? ' · ' + found.rate.depot : '') + '.' : '');
    rateNote.hidden = !rateNote.textContent;
    rateNote.classList.toggle('plain', !found.reason);
    const fill = (control, value) => {
      // A rate the master gave is cleared when the master no longer gives one, so it is never mistaken for a typed rate.
      const given = control.classList.contains('from-master');
      lock(control, value !== undefined);
      if (value !== undefined && (replace || control.value === '')) control.value = value;
      else if (value === undefined && replace && given) control.value = '';
    };
    fill(el('rateAfter'), fetched?.netRate);
    freight(replace);
    shortage(replace);
    calculate();
  }
  function shortage(replace) {
    const method = el('shortageMethod').value, needed = ['Percent', 'Fixed'].includes(method), rate = el('freightDeductionRate');
    rate.disabled = !needed;
    rate.placeholder = needed ? (method === 'Percent' ? 'Percent of rate' : '₹ per litre') : 'Not required';
    if (needed) rate.dataset.required = 'true'; else { delete rate.dataset.required; rate.value = ''; }
    // A Fixed deduction is charged at the Landed Rate from the Rate Master (the order's Landed Rate when the master
    // has none): always that rate, never typed. A Percent is a share of the rate, so it is typed.
    const fixed = method === 'Fixed', given = rate.classList.contains('from-master');
    lock(rate, fixed);
    if (fixed) rate.value = fetched?.freightDeductionRate ?? el('rateAfter').value ?? '';
    else if (replace === true && given) rate.value = '';
  }
  // Lifting Location is chosen under the indent: from the vendor's depots in the Depot Master, or typed when it
  // has none. The box in Freight & Logistics shows the choice and cannot be typed in.
  const liftPick = form.querySelector('[data-lifting-pick]'), liftType = form.querySelector('[data-lifting-type]');
  function lifting(reset) {
    if (!liftPick) return;
    const place = form.querySelector('[data-order-location]')?.value || rateNote.dataset.location;
    const depots = liftingLocations(JSON.parse(liftPick.dataset.depots || '[]'), masterRates, { supplier: el('supplier').value, location: place, day: el('day').value });
    const vendor = Boolean(el('supplier').value), listed = depots.length > 0;
    if (reset) el('depot').value = '';
    const kept = depots.find(depot => depot.toLowerCase() === el('depot').value.trim().toLowerCase());
    liftPick.replaceChildren(new Option(vendor ? 'Select lifting location' : 'Select a vendor first', ''), ...depots.map(depot => new Option(depot, depot)));
    liftPick.hidden = vendor && !listed; liftPick.disabled = !vendor;
    liftType.hidden = !(vendor && !listed);
    if (liftType.hidden) delete liftType.dataset.required; else liftType.dataset.required = 'true';
    if (liftPick.hidden) delete liftPick.dataset.required; else liftPick.dataset.required = 'true';
    if (listed) { liftPick.value = kept ?? (depots.length === 1 ? depots[0] : ''); el('depot').value = liftPick.value || (kept ? el('depot').value : ''); }
    else liftType.value = el('depot').value;
  }
  const lifted = control => { el('depot').value = control.value.trim(); rates(true); supplyState(); };

  // Transaction Type fills itself from where the diesel is lifted: Intra State when the lifting location is in Maharashtra
  // (the company's state, GSTIN 27), Inter State when it is outside. The state comes from the Depot Master's
  // "Depot location (city, state)", else from the depot's name for the depots known, else from the first two digits of
  // the vendor's GSTIN. A choice made by hand is kept.
  const outside = /gujarat|jamnagar|vadinar|kandla|hazira|dahej|sikka|madhya pradesh|bhopal|indore|telangana|hyderabad|karnataka|chhattisgarh|raipur|andhra|goa|rajasthan|delhi|uttar pradesh|haryana|punjab|tamil nadu|kerala|west bengal|odisha|bihar|jharkhand/i;
  const inside = /maharashtra|\bmh\b|tadali|tarali|chandrapur|nagpur|khapri|borkhedi|mumbai|sewree|wadala|vashi|pune|loni|manmad|panewadi|akola|aurangabad|solapur|miraj|nashik/i;
  const stateOf = text => inside.test(text ?? '') ? 'inside' : outside.test(text ?? '') ? 'outside' : '';
  const transaction = el('transactionType');
  let handPicked = Boolean(transaction?.value) && form.dataset.saved === 'true';
  transaction?.addEventListener('change', event => { if (event.isTrusted) handPicked = true; });
  function supplyState() {
    if (!transaction || handPicked) return;
    const depot = el('depot').value.trim().toLowerCase(), supplier = el('supplier').value;
    const row = JSON.parse(liftPick?.dataset.depots || '[]').find(item => String(item.depot ?? '').trim().toLowerCase() === depot);
    let where = stateOf(row?.place) || stateOf(depot);
    if (!where) {
      const accounts = JSON.parse(form.querySelector('.vendor-contact[data-accounts]')?.dataset.accounts || '{}');
      const label = form.querySelector('[data-search-for=supplier]')?.value;
      const gstin = (accounts[supplier] ?? accounts[label] ?? {}).gstin ?? '';
      if (/^\d{2}/.test(gstin)) where = gstin.startsWith('27') ? 'inside' : 'outside';
    }
    if (!where) return;
    const wanted = where === 'inside' ? 'Intra State' : 'Inter State';
    if (transaction.value !== wanted && [...transaction.options].some(option => option.value === wanted)) {
      transaction.value = wanted;
      transaction.dispatchEvent(new Event('change', { bubbles: true }));
      transaction.title = 'Filled from the lifting location: ' + (where === 'inside' ? 'in Maharashtra' : 'outside Maharashtra') + '. Change it if needed.';
    }
  }
  liftPick?.addEventListener('change', () => lifted(liftPick));
  el('supplier')?.addEventListener('change', () => setTimeout(supplyState));
  form.querySelector('[data-search-for=supplier]')?.addEventListener('change', () => setTimeout(supplyState));
  setTimeout(supplyState);
  liftType?.addEventListener('input', () => lifted(liftType));

  // Freight Rate follows the Freight Type. To Pay: the Rate Master's freight rate, locked, or typed when it has none.
  // FOR and To Bill: no freight is paid on this order, so the box is locked at 0. No type chosen yet: locked and empty.
  function freight(replace) {
    const basis = el('basis').value, box = el('freightRate'), given = box.classList.contains('from-master');
    if (basis === 'Ex-depot') {
      box.dataset.required = 'true';
      const value = fetched?.freightRate;
      lock(box, value !== undefined);
      if (value !== undefined && (replace || given || box.value === '')) box.value = value;
      else if (value === undefined && given) box.value = '';
    } else {
      delete box.dataset.required;
      lock(box, true);
      box.value = basis ? '0' : '';
    }
  }
  // Choosing an indent suggests its remaining quantity.
  function indent() {
    const remaining = el('indent').dataset.remaining;
    if (remaining) el('litres').max = remaining; else el('litres').removeAttribute('max');
    if (remaining && !el('litres').value) { systemFill(el('litres'), remaining); calculate(); }
    overIndent();
  }
  // A quantity above what is left on the indent says why it is refused and what to do, not the browser's bare limit.
  function overIndent() {
    const box = el('litres'), remaining = Number(el('indent').dataset.remaining), typed = Number(box.value);
    const number = form.querySelector('[data-search-for=indent]')?.value.trim() || 'the indent';
    const litres = value => value.toLocaleString('en-IN', { maximumFractionDigits: 3 });
    box.setCustomValidity(remaining > 0 && typed > remaining
      ? `Not allowed: ${litres(typed)} L is more than the ${litres(remaining)} L left on indent ${number}. Enter ${litres(remaining)} L or less, or raise a new indent for the rest.`
      : '');
  }
  // The delivery date runs from the PO date to 4 days after it for Chandrapur and Nagpur, and 6 days for Madhya Pradesh.
  const delivery = el('deliveryDate'), windows = JSON.parse(delivery.dataset.deliveryWindow || '{}');
  const dmy = day => day ? day.split('-').reverse().join('-') : '';
  const later = (day, days) => { const date = new Date(day + 'T00:00:00Z'); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
  // The Delivery Date is worked out, never chosen: the PO date plus 4 days (Chandrapur, Nagpur) or 6 days (Madhya Pradesh).
  const deliveryNote = form.querySelector('[data-delivery-note]');
  // The Depot Master gives each supplier's depot its Expected delivery days; the location's window is used only when the
  // chosen depot has none.
  const depotRows = (() => { try { return JSON.parse(form.querySelector('[data-depots]')?.dataset.depots || form.querySelector('[data-depot-map]')?.value || '[]'); } catch { return []; } })();
  const norm = value => String(value ?? '').trim().toUpperCase();
  function depotDays() {
    const supplier = norm(el('supplier')?.value), depot = norm(el('depot')?.value || form.querySelector('[data-lifting-pick]')?.value);
    if (!supplier || !depot) return null;
    const row = depotRows.find(item => norm(item.depot) === depot && (norm(item.supplier) === supplier || supplier.includes(norm(item.supplier)) || norm(item.supplier).includes(supplier)));
    return row?.days > 0 ? row.days : null;
  }
  function dates() {
    const day = el('day').value, place = form.querySelector('[data-order-location]')?.value || delivery.dataset.savedLocation || '';
    const fromDepot = depotDays(), days = fromDepot ?? windows[place];
    delivery.value = day && days ? later(day, days) : '';
    if (deliveryNote) deliveryNote.textContent = fromDepot ? 'PO Date + ' + days + ' days (Depot Master)' : days ? 'PO Date + ' + days + ' days' : '';
  }
  form.querySelector('[data-order-location]')?.addEventListener('change', dates);
  form.querySelector('[data-order-site]')?.addEventListener('change', dates);

  for (const name of ['litres', 'rateAfter']) el(name).addEventListener('input', calculate);
  el('litres').addEventListener('input', overIndent);
  el('rateAfter').addEventListener('input', () => shortage(false));
  el('supplier').addEventListener('change', showVendor);
  el('shortageMethod').addEventListener('change', () => shortage(true));
  el('supplier').addEventListener('change', () => { lifting(true); rates(true); });
  el('day').addEventListener('change', () => { lifting(false); rates(true); });
  for (const type of ['change', 'input']) el('depot').addEventListener(type, () => { rates(true); dates(); });
  el('supplier').addEventListener('change', dates);
  // Vendors follow the PO type: a Bulk PO lists only BULK vendors and a Retail PO only RETAIL vendors. A chosen vendor of
  // the other type is cleared when the type changes.
  const vendorList = form.querySelector('#order-supplier-list'), vendorOptions = vendorList ? [...vendorList.options] : [];
  const vendorBox = form.querySelector('[data-search-for=supplier]');
  function vendorsForType() {
    const type = el('type')?.value, kind = /^retail$/i.test(type) ? 'RETAIL' : /^bulk$/i.test(type) ? 'BULK' : '';
    const shown = vendorOptions.filter(option => !kind || option.dataset.kind === kind);
    vendorList?.replaceChildren(...shown);
    const chosen = vendorOptions.find(option => option.dataset.value === el('supplier').value);
    if (kind && chosen && chosen.dataset.kind && chosen.dataset.kind !== kind && vendorBox) {
      vendorBox.value = ''; el('supplier').value = ''; vendorBox.dispatchEvent(new Event('input', { bubbles: true })); el('supplier').dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (vendorBox) vendorBox.placeholder = kind ? 'Search ' + kind.toLowerCase() + ' vendors' : 'Search the Account Master';
  }
  el('type')?.addEventListener('change', vendorsForType);
  vendorsForType();
  el('day').addEventListener('change', dates);
  form.querySelector('[data-lifting-pick]')?.addEventListener('change', dates);
  el('basis').addEventListener('change', () => { carrier(true); freight(true); });
  // To Pay (In House): the company's own fleet carries the load, so the transporter is Caliber Mining and Logistics and is
  // fixed. FOR or To Pay (Outsourced): the in-house choice is not offered and an outside transporter is chosen.
  function carrier(changed) {
    const mode = el('basis'), choice = mode.selectedOptions[0], by = choice?.dataset.by ?? '', own = mode.dataset.inHouse, pick = el('transporter');
    if (el('freightBy')) el('freightBy').value = by;
    if (!pick || !own) return;
    const ownOption = [...pick.options].find(option => option.value === own);
    if (by === 'In House') {
      if (ownOption) { ownOption.hidden = false; pick.value = own; }
      pick.classList.add('is-fixed'); pick.setAttribute('aria-readonly', 'true'); pick.dataset.fixed = own;
    } else {
      if (ownOption) ownOption.hidden = true;
      if (pick.value === own && changed) pick.value = '';
      pick.classList.remove('is-fixed'); pick.removeAttribute('aria-readonly'); delete pick.dataset.fixed;
    }
    if (changed) pick.dispatchEvent(new Event('change', { bubbles: true }));
  }
  // A fixed transporter cannot be changed by hand.
  el('transporter')?.addEventListener('change', event => { const pick = event.target; if (pick.dataset.fixed && pick.value !== pick.dataset.fixed) pick.value = pick.dataset.fixed; });
  carrier(false);
  el('indent').addEventListener('change', indent);
  el('day').addEventListener('change', dates);
  dates();
  // Vehicle No. offers the vehicles the chosen transporter has carried for before; any other number can be typed.
  const vehicleBox = el('vehicleNo'), vehicleList = form.querySelector('#order-vehicle-list');
  function vehicles() {
    if (!vehicleBox || !vehicleList || !el('transporter')) return;
    const known = (() => { try { return JSON.parse(vehicleBox.dataset.vehicles || '{}'); } catch { return {}; } })();
    const pick = el('transporter'), keys = [pick.value, pick.selectedOptions?.[0]?.textContent ?? ''].map(value => value.trim().toLowerCase());
    const plates = [...new Set(keys.flatMap(key => known[key] ?? []))];
    vehicleList.replaceChildren(...plates.map(plate => new Option(plate, plate)));
  }
  el('transporter')?.addEventListener('change', vehicles);
  vehicles();
  showVendor(); lifting(false); rates(false); freight(); indent(); calculate();
}

// ---- Preview before saving: every box of the order as it will be saved, read-only, with Save PO from the preview.
const previewForm = document.querySelector('#entry-form[data-type="E2"]');
const previewDialog = previewForm?.querySelector('[data-po-preview-dialog]');
if (previewDialog) {
  const body = previewDialog.querySelector('[data-po-preview-body]'), save = previewForm.querySelector('button[type="submit"][value="Submit"]');
  // Save PO is pressed in the preview, so the footer shows only Save as Draft and Preview. The footer button stays in the
  // form, hidden, because the preview's Save PO presses it.
  if (save) { save.hidden = true; save.setAttribute('aria-hidden', 'true'); }
  const text = (tag, value, className) => Object.assign(document.createElement(tag), { textContent: value, ...(className ? { className } : {}) });
  const shown = control => control.tagName === 'SELECT' ? (control.selectedIndex >= 0 && control.value ? control.options[control.selectedIndex].textContent.trim() : '')
    : control.type === 'checkbox' ? (control.checked ? 'Yes' : 'No') : control.type === 'date' && control.value ? control.value.split('-').reverse().join('-') : String(control.value ?? '').trim();
  const pair = (name, value) => { const row = document.createElement('div'); row.append(text('dt', name), text('dd', value || '—', value ? '' : 'empty')); return row; };
  const visible = node => node.offsetParent !== null || node.getClientRects().length > 0;
  function build() {
    const sections = [];
    for (const card of previewForm.querySelectorAll('.po-layout > .order-card, .po-layout > * > .order-card, .po-layout .order-card')) {
      if (sections.some(section => section.card.contains(card)) || !visible(card)) continue;
      const title = card.querySelector('legend span')?.textContent.trim() ?? '';
      const section = document.createElement('section'); section.append(text('h3', title));
      const list = document.createElement('dl');
      for (const label of card.querySelectorAll('label')) {
        if (label.closest('table') || !visible(label)) continue;
        const control = label.querySelector('input:not([type=hidden]):not([type=file]), select, textarea') ?? (label.htmlFor ? previewForm.querySelector('#' + CSS.escape(label.htmlFor)) : null);
        if (!control) continue;
        const name = (label.querySelector('span')?.textContent ?? label.firstChild?.textContent ?? '').replace('*', '').trim();
        if (!name) continue;
        const value = shown(control);
        list.append(pair(name, value));
      }
      if (list.children.length) section.append(list);
      // Tables (rates, totals) appear as they read, each box replaced by what it holds.
      for (const table of card.querySelectorAll('table')) {
        if (!visible(table)) continue;
        const copy = table.cloneNode(true);
        const originals = [...table.querySelectorAll('input, select, textarea')], copies = [...copy.querySelectorAll('input, select, textarea')];
        copies.forEach((control, index) => control.replaceWith(document.createTextNode(shown(originals[index]) || '—')));
        for (const button of copy.querySelectorAll('button')) button.remove();
        // The material line also shows the Landed Rate and the Landed Amount (Diesel Qty × Landed Rate), before GRN No.
        const heads = [...copy.querySelectorAll('thead th')], grn = heads.findIndex(th => /GRN No/i.test(th.textContent));
        if (heads.some(th => /Basic Amount/i.test(th.textContent)) && grn >= 0) {
          const qty = Number(previewForm.querySelector('[name=litres]')?.value), landed = Number(previewForm.querySelector('[name=rateAfter]')?.value);
          const rate = Number.isFinite(landed) && landed > 0 ? landed.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 5 }) : '—';
          const amount = qty > 0 && landed > 0 ? '₹ ' + (Math.round(qty * landed * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
          heads[grn].before(text('th', 'Gross Invoice Rate'), text('th', 'Gross Invoice Amount'));
          for (const row of copy.querySelectorAll('tbody tr')) { const cell = row.children[grn]; if (cell) cell.before(text('td', rate, 'po-landed-cell'), text('td', amount, 'po-landed-cell')); }
        }
        const wrap = document.createElement('div'); wrap.className = 'po-preview-table'; wrap.append(copy); section.append(wrap);
      }
      // Figures the page works out (amounts, totals) that sit outside a table.
      for (const figure of card.querySelectorAll('[data-order]')) {
        if (figure.closest('table') || !visible(figure) || !figure.textContent.trim()) continue;
        const label = figure.closest('div, p, label')?.querySelector('span, small')?.textContent.trim();
        if (label && label !== figure.textContent.trim()) list.append(pair(label, figure.textContent.trim()));
      }
      if (list.children.length && !list.isConnected) section.insertBefore(list, section.children[1] ?? null);
      if (section.children.length > 1) sections.push({ card, section });
    }
    body.replaceChildren(...sections.map(item => item.section));
  }
  // Save PO stays off until the order has been previewed. Any change after the preview turns it off again,
  // so what is saved is always what was last previewed.
  const hint = 'Press Preview and check the order first. Save PO turns on after the preview.';
  const ready = on => { if (!save) return; save.disabled = !on; save.title = on ? '' : hint; save.setAttribute('aria-disabled', String(!on)); };
  ready(false);
  const open = () => {
    // Boxes left empty or wrong are shown first, as when saving.
    if (!previewForm.reportValidity()) return false;
    build(); previewDialog.showModal(); ready(true); return true;
  };
  previewForm.querySelector('[data-po-preview]')?.addEventListener('click', open);
  for (const type of ['input', 'change']) previewForm.addEventListener(type, event => {
    if (!previewDialog.contains(event.target) && event.isTrusted) ready(false);
  });
  previewDialog.querySelector('[data-po-preview-close]').addEventListener('click', () => previewDialog.close());
  previewDialog.querySelector('[data-po-preview-save]').addEventListener('click', () => {
    previewDialog.close(); ready(true);
    if (save) save.click(); else previewForm.requestSubmit();
  });
}
