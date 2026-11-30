// Live behaviour for the Diesel Purchase Order form: totals, searchable indent and vendor, and the payment toggle.
import { purchaseOrderTotals, rupeesInWords } from './purchase-order-totals.js';
import { breakupAmounts, liftingLocations, paymentAmounts, paymentNarration, pickRate, rateBreakup, ratesFor, tdsRateFor } from './purchase-order-rates.js';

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
    out('amount').textContent = t.total ? rupee(t.total) : '';
    out('total').textContent = rupee(t.total);
    out('words').textContent = rupeesInWords(t.total);
    breakup(t.total);
    payment(t.total);
  }
  // The breakup under the P.O. Amount: the Rate Master's components per litre and for this quantity. It is saved with the order.
  const breakupBox = form.querySelector('[data-breakup]'), fourDp = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  let masterRate = null, opened = true;
  function breakup(total) {
    // An order reopened keeps the breakup it was saved with until its rate is looked up again.
    const rows = opened && !masterRate && el('rateBreakup').value !== '[]' ? JSON.parse(el('rateBreakup').value) : rateBreakup(masterRate, el('rateAfter').value);
    el('rateBreakup').value = JSON.stringify(rows.map(({ label, rate }) => ({ label, rate })));
    breakupBox.hidden = !rows.length;
    breakupBox.querySelector('tbody').replaceChildren(...breakupAmounts(rows, el('litres').value, total).map(row => {
      const line = document.createElement('tr');
      if (row.total) line.className = 'total';
      const head = Object.assign(document.createElement('th'), { scope: 'row', textContent: row.total ? 'Landed Rate / P.O. Amount' : row.label });
      line.append(head, Object.assign(document.createElement('td'), { textContent: fourDp(row.rate) }), Object.assign(document.createElement('td'), { textContent: plain(row.amount) }));
      return line;
    }));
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
      for (const [name, value] of [['site', siteBox.value], ['role', siteBox.dataset.role], ['returnTo', '/entries/new/E2']]) {
        change.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
      }
      document.body.append(change);
      change.submit();
    });
  }

  // Vendor address and contact from the approved Account Master.
  const vendor = form.querySelector('.vendor-contact'), accounts = JSON.parse(vendor.dataset.accounts || '{}');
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
  }

  // Payment: Yes means the full payment is an advance.
  const terms = el('terms');
  for (const button of form.querySelectorAll('[data-terms]')) button.addEventListener('click', () => {
    terms.value = button.dataset.terms;
    for (const other of form.querySelectorAll('[data-terms]')) other.setAttribute('aria-pressed', String(other === button));
    form.querySelector('[data-terms-error]').hidden = true;
    payment();
  });
  // When the full payment is not an advance, the advance amount and the payment advice details are locked and cleared.
  // The payment details are open whether the answer is Yes or No. Party, location, reference, amount and the TDS nature
  // and payee are fetched. The TDS percent starts from the Tax Master (TDS) and the TDS amount from deductible × percent;
  // either may be typed over. Net amount is the amount to pay less the TDS amount.
  const payBox = form.querySelector('[data-pay]'), pay = key => payBox.querySelector('[data-pay="' + key + '"]');
  const payTyped = ['advanceAmount', 'tdsBase', 'tdsPercent', 'tdsAmount', 'paymentMode', 'paymentBank', 'paymentRef', 'paymentRefDate', 'paymentAdviceLocation', 'paymentAdviceNo'];
  const tdsRates = JSON.parse(payBox.dataset.tdsRates || '[]'), urgent = payBox.querySelector('[data-pay-urgent]');
  // A figure someone typed is kept; an untouched box follows its source.
  const own = { tdsPercent: el('tdsPercent').value !== '', tdsAmount: el('tdsAmount').value !== '' };
  for (const name of ['tdsPercent', 'tdsAmount']) el(name).addEventListener('input', () => { own[name] = el(name).value !== ''; });
  let poTotal = 0, vendorSeen = el('supplier').value;
  function payment(total = poTotal) {
    poTotal = total;
    const account = accounts[el('supplier').value] ?? {};
    // A different vendor has its own TDS: the fetched figures start again.
    if (vendorSeen !== el('supplier').value) { vendorSeen = el('supplier').value; own.tdsPercent = own.tdsAmount = false; }
    el('paymentUrgent').value = urgent.checked ? 'Yes' : '';
    el('tdsNature').value = account.tdsNature ?? ''; el('tdsPayee').value = account.tdsPayee ?? '';
    const rate = tdsRateFor(tdsRates, { nature: account.tdsNature, payee: account.tdsPayee }), percent = el('tdsPercent');
    if (!own.tdsPercent) percent.value = rate ?? '';
    pay('party').textContent = el('supplier').value || '—';
    pay('party').href = '/master-data?master=account-master' + (el('supplier').value ? '&q=' + encodeURIComponent(el('supplier').value) : '');
    pay('location').textContent = form.querySelector('[data-order-location]')?.value || pay('location').textContent;
    pay('payee').textContent = account.tdsPayee || '—'; pay('nature').textContent = account.tdsNature || '—';
    pay('amount').textContent = rupee(total);
    const amount = el('advanceAmount').value === '' ? total : el('advanceAmount').value;
    const worked = paymentAmounts({ amount, tdsBase: el('tdsBase').value, tdsPercent: percent.value, tdsAmount: own.tdsAmount ? el('tdsAmount').value : '' });
    if (!own.tdsAmount) el('tdsAmount').value = total > 0 && percent.value !== '' ? worked.tds : '';
    pay('net').value = total > 0 ? plain(worked.net) : '';
    el('tdsAmount').setCustomValidity(worked.tds > worked.amount ? 'The TDS amount cannot be more than the amount to pay.' : '');
    // "Being amount paid" is true only of an advance.
    el('paymentNarration').value = terms.value === 'Advance' ? paymentNarration({ party: el('supplier').value, number: payBox.dataset.number, amount: worked.amount, mode: el('paymentMode').value, reference: el('paymentRef').value, date: el('paymentRefDate').value }) : '';
  }
  for (const name of payTyped) for (const type of ['input', 'change']) el(name).addEventListener(type, () => payment());
  urgent.addEventListener('change', () => payment());
  // A new order has neither Yes nor No pressed; Save PO asks for the answer instead of sending the order without it.
  form.addEventListener('submit', event => {
    if (terms.value || event.submitter?.value !== 'Submit') return;
    event.preventDefault(); event.stopImmediatePropagation();
    form.querySelector('[data-terms-error]').hidden = false;
    form.querySelector('[data-terms="Advance"]').focus();
  }, true);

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
    // A Fixed deduction is charged at the master's diesel rate. A Percent is a share of the rate, so it is typed.
    const fromMaster = method === 'Fixed' && fetched?.freightDeductionRate !== undefined;
    const given = rate.classList.contains('from-master');
    lock(rate, fromMaster);
    if (fromMaster && (replace === true || rate.value === '')) rate.value = fetched.freightDeductionRate;
    else if (!fromMaster && replace === true && given) rate.value = '';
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
  const lifted = control => { el('depot').value = control.value.trim(); rates(true); };
  liftPick?.addEventListener('change', () => lifted(liftPick));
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
  }
  function dates() {
    el('deliveryDate').min = el('day').value;
  }

  for (const name of ['litres', 'rateAfter']) el(name).addEventListener('input', calculate);
  el('supplier').addEventListener('change', showVendor);
  el('shortageMethod').addEventListener('change', () => shortage(true));
  el('supplier').addEventListener('change', () => { lifting(true); rates(true); });
  el('day').addEventListener('change', () => { lifting(false); rates(true); });
  for (const type of ['change', 'input']) el('depot').addEventListener(type, () => rates(true));
  el('basis').addEventListener('change', () => freight(true));
  el('indent').addEventListener('change', indent);
  el('day').addEventListener('change', dates);
  showVendor(); lifting(false); rates(false); freight(); indent(); calculate();
}
