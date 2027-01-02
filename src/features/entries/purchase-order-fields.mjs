// The Diesel Purchase Order form (E2): one page with order details, vendor, tax, material, freight,
// tolerance and shortage, a link to the payment section and, last, the record information.
import { entryDayMin } from './entry-rules.mjs';
import { freightModes, inHouseTransporter } from './freight-modes.mjs';
import { esc } from './entry-shell.mjs';
import { purchaseOrderIndents } from './purchase-order-indents.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { review } from './review-masters.mjs';
import { accountVendors } from './account-vendors.mjs';
import { entrySiteDirectory } from './entry-sites.mjs';
import { locations, locationOf, locationName, deliveryDays, deliveryWindow, addDays } from './site-locations.mjs';
import { footerRowsOf, purchaseOrderTotals, rupeesInWords } from './assets/purchase-order-totals.js';
import { breakupAmounts, breakupOf, percentText } from './assets/purchase-order-rates.js';
import { paymentKeys, paymentPath } from './purchase-order-payment.mjs';

// The breakup of the P.O. Amount: each rate component per litre and for the order's quantity.
// The Rate Master's basic rate in a breakup, or undefined when the order has none.
export const basicRateOf = rows => { const row = breakupOf(rows).find(item => /^basic rate$/i.test(item.label ?? '')); return row ? Number(row.rate) : undefined; };
const money = value => '₹ ' + Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// The Basic Rate in the material row shows 5 decimals.
const rate5 = value => value === undefined ? '' : Number(value).toLocaleString('en-IN', { minimumFractionDigits: 5, maximumFractionDigits: 5 });
const rate4 = value => value === undefined ? '' : Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
// Round Off sits just above the Landed Rate / P.O. Amount row; on the form a double-click lets it be typed.
export const breakupRows = (rows, litres, total, roundOff) => { const lines = breakupRowsOnly(rows, litres, total); if (roundOff === undefined || lines.length < 1) return lines.join('');
  lines.splice(lines.length - 1, 0, `<tr class="po-roundoff"><th scope="row">Round Off</th><td></td><td></td><td>${esc(Number(roundOff).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))}</td></tr>`); return lines.join(''); };
const breakupRowsOnly = (rows, litres, total) => breakupAmounts(rows, litres, total).map(row =>
  `<tr${row.total ? ' class="total"' : ''}><th scope="row">${esc(row.total ? 'Gross Invoice Rate / P.O. Amount' : row.label)}</th><td>${esc(percentText(row.percent))}</td><td>${esc(Number(row.rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 }))}</td><td>${esc(Number(row.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))}</td></tr>`);

const star = '<b class="req" aria-hidden="true">*</b>';
const icon = path => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
const icons = {
  order: icon('<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/>'),
  vendor: icon('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.5a6.4 6.4 0 0 1 3.5 5.5"/>'),
  tax: icon('<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>'),
  freight: icon('<path d="M2 6h11v10H2zM13 10h4l4 3v3h-8zM6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/>'),
  layers: icon('<path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5"/>'),
  sum: icon('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 12h2M14 12h2M8 16h2M14 16h2"/>'),
  truck: icon('<path d="M3 7h10v9H3zM13 11h4l4 3v2h-8zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/>'),
  pay: icon('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>'),
};
const rupee = value => '₹ ' + Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const undersigned = (doc, actor) => doc.data.undersigned || (actor.employee ? actor.employee.name + ' · ' + actor.employee.empId : actor.requestedBy ?? actor.name ?? actor.login ?? '');
export function purchaseOrderHeading(doc, actor = {}) {
  return `<div class="order-heading po-heading"><span class="order-heading-icon" aria-hidden="true">${icons.order}</span>
    <div><h1>Diesel Purchase Order</h1><p>${doc.rev ? 'Edit this PO for diesel purchase' : 'Create a new PO for diesel purchase'}</p></div></div>`;
}

export function purchaseOrderFields(actor, doc, meta, rows) {
  const d = doc.data, field = key => meta.fields.find(f => f.key === key);
  const card = (name, title, body, extra = '') => `<fieldset class="order-card order-${name}"><legend>${icons[extra || name] ?? ''}<span>${title}</span></legend>${body}</fieldset>`;
  function select(key, label, { required = false, labels, attrs = '', offer } = {}) {
    // A new order starts with nothing chosen; a saved one shows what it holds.
    const f = field(key), value = d[key] ?? (doc.rev ? f.default : undefined) ?? '';
    // `offer` narrows what a new order offers; a value saved earlier stays selectable on that order.
    const options = f.options.filter(v => !offer || offer.includes(v) || v === value).map(v => [v, labels?.[v] ?? f.optionLabels?.get(v) ?? v]);
    // A name typed by hand is in no list; it still shows on its order.
    if (f.typed && value && !options.some(([v]) => v === value)) options.push([value, value]);
    const only = Boolean(doc.rev) && !value && required && options.length === 1;
    return `<label><span>${esc(label)}${required ? star : ''}</span><select name="${key}"${required ? ' data-required="true"' : ''} ${attrs}><option value=""${value || only ? '' : ' selected'}>Select…</option>${
      options.map(([v, n]) => `<option value="${esc(v)}"${v === value || only ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
  }
  function input(key, label, { required = false, type, attrs = '', value } = {}) {
    const f = field(key), kind = type ?? f.type;
    return `<label><span>${esc(label)}${required ? star : ''}</span><input name="${key}" type="${kind}"${required ? ' data-required="true"' : ''}${kind === 'number' ? ' step="any" min="0" inputmode="decimal"' : ''} ${attrs} value="${esc(value ?? d[key] ?? '')}"></label>`;
  }
  // A box to type in that searches a long list. The chosen record's value travels in the hidden field.
  function search(key, label, choices, selected, placeholder) {
    const current = choices.find(choice => choice.value === selected);
    return `<label><span>${esc(label)}${star}</span><input type="search" data-search-for="${key}" data-required="true" list="order-${key}-list" autocomplete="off" placeholder="${esc(placeholder)}" value="${esc(current?.label ?? '')}">
      <input type="hidden" name="${key}" value="${esc(current?.value ?? '')}"><datalist id="order-${key}-list">${choices.map(choice =>
        `<option value="${esc(choice.label)}" data-value="${esc(choice.value)}"${choice.remaining === undefined ? '' : ` data-remaining="${esc(choice.remaining)}"`}${choice.kind === undefined ? '' : ` data-kind="${esc(choice.kind)}"`}>`).join('')}</datalist></label>`;
  }
  const readOnly = (label, value, attrs = '') => `<label>${esc(label)}<input type="text" readonly tabindex="-1" ${attrs} value="${esc(value ?? '')}"></label>`;

  // Indents with quantity still to order, and how much is left on each.
  const indentChoices = purchaseOrderIndents(doc, rows, actor);
  const selectedIndent = indentChoices.find(row => row.value === d.indent);
  // Vendors come from the Account Master: the approved accounts of a live site, otherwise the company's own list.
  const supplierField = field('supplier');
  // Each vendor carries its Vendor Type, so a Bulk PO lists only BULK vendors and a Retail PO only RETAIL vendors.
  const typeOf = value => (accountVendors.find(vendor => vendor.name === value || vendor.code === value || vendor.name === supplierField.optionLabels?.get(value))?.vendorType) ?? '';
  // Transporter Name offers only the accounts whose Vendor Type is TRANSPORTER.
  const transporterField = field('transporter');
  const kindOf = (value, labels) => (accountVendors.find(vendor => vendor.name === value || vendor.code === value || vendor.name === labels?.get(value))?.vendorType) ?? '';
  const inHouseValue = transporterField.options.find(value => value === inHouseTransporter.code || value === inHouseTransporter.name);
  const transporterOffer = transporterField.options.filter(value => value === inHouseValue || kindOf(value, transporterField.optionLabels) === 'TRANSPORTER');
  // Freight Type: FOR, To Pay (In House) or To Pay (Outsourced). The basis stays Delivered / Ex-depot; Freight by says
  // who carries a To Pay load. An older To Pay order with no carrier kind opens as Outsourced.
  function freightTypeBox() {
    const by = d.basis === 'Ex-depot' ? (d.freightBy || 'Outsourced') : '';
    return `<label><span>Freight Type${star}</span><select name="basis" data-required="true" data-freight-mode data-in-house="${esc(inHouseValue ?? '')}"><option value=""${d.basis ? '' : ' selected'}>Select…</option>${
      freightModes.map(mode => `<option value="${mode.basis}" data-by="${mode.by}"${d.basis === mode.basis && by === mode.by ? ' selected' : ''}>${esc(mode.label)}</option>`).join('')}${
      d.basis === 'To Bill' ? '<option value="To Bill" data-by="" selected>To Bill</option>' : ''}</select><input type="hidden" name="freightBy" value="${esc(by)}"></label>`;
  }
  const vendorChoices = supplierField.options.map(value => ({ value, label: supplierField.optionLabels?.get(value) ?? value, kind: typeOf(value) }))
    .filter(choice => choice.kind || choice.value === d.supplier);
  const vendorDetails = meta.accountDetails ?? Object.fromEntries(accountVendors.map(vendor => [vendor.name, { address: vendor.address, contact: vendor.contact, gstin: vendor.gstin, tdsNature: vendor.tdsNature, tdsPayee: vendor.tdsPayee }]));
  // The vendor's address and the lifting location are drawn with the page, so a saved order shows them too:
  // on a saved record the boxes are locked and the form's script, which fills them while typing, does not run.
  const savedVendor = d.supplier ? vendorDetails[d.supplier] : undefined;
  const vendorAddress = !d.supplier ? 'Select a vendor to see its address.' : savedVendor?.address || 'No address in the Account Master.';
  const vendorContact = savedVendor?.contact ? '☎ ' + savedVendor.contact : '';
  const savedDepot = d.depot && d.depot !== review.depot ? String(d.depot) : '';

  // The undersigned is the signed-in person: their Employee Master name and ID, or their Pulse name when no employee record matches.
  const employee = undersigned(doc, actor);
  const item = meta.orderItem, itemName = item ? item.code + ' · ' + item.name : review.item;
  const created = new Date(doc.created ?? Date.now());
  const stamp = options => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options }).format(created);
  const totals = purchaseOrderTotals(d), basic = basicRateOf(d.rateBreakup);
  // A draft keeps its rows as the text the form sent; a submitted order keeps them as a list. Either way the box gets the list.
  const deliveries = (() => { let rows = d.deliveries ?? []; for (let i = 0; i < 2 && typeof rows === 'string'; i++) { try { rows = JSON.parse(rows || '[]'); } catch { rows = []; } } return Array.isArray(rows) ? rows : []; })();
  // Footer heads are no longer entered: the Landed Rate already carries duties and tax. An order saved earlier with
  // footer heads keeps them, so its amount does not change when it is reopened.
  // A draft keeps its footer rows as the text the form sent ("[]" when there are none): read it as a list first, so an
  // empty draft is not mistaken for saved heads and refilled with rate-less default rows that Save PO then refuses.
  const footerList = (() => { let rows = d.footerRows; for (let i = 0; i < 2 && typeof rows === 'string'; i++) { try { rows = JSON.parse(rows || '[]'); } catch { rows = []; } } return Array.isArray(rows) ? rows : []; })();
  const saved = footerList.length ? footerList : d.exciseRate !== undefined || d.vatPercent !== undefined ? footerRowsOf(d) : [];
  // A purchase order belongs to a location, the office that buys, and is raised for one site under it.
  // A new order chooses both; choosing the site opens that site's indents. A saved order keeps its site.
  const directory = entrySiteDirectory(actor).filter(row => row.allowed);
  // A new order opens with no site chosen; the site appears once the person picks it.
  const selectedSite=doc.rev?doc.site:doc.selectedSite??'';
  const current = locationOf(selectedSite);
  const placeFields = doc.rev ? readOnly('Location', locationName(doc.site)) + readOnly('Site', directory.find(row => row.site === doc.site)?.name ?? doc.site)
    : `<label><span>Location${star}</span><select data-order-location data-required="true"><option value="">Select location</option>${locations.map(location =>
        `<option value="${esc(location.name)}"${location === current ? ' selected' : ''}>${esc(location.name)}</option>`).join('')}</select></label>
      <label><span>Site${star}</span><select data-order-site data-required="true" data-role="${esc(actor.profile)}"><option value="">Select site</option>${directory.map(row =>
        `<option value="${esc(row.site)}" data-location="${esc(locationName(row.site))}"${row.site === selectedSite ? ' selected' : ''}>${esc(row.name)}</option>`).join('')}</select></label>`;

  // Vehicles each transporter has carried for before (delivery / diversion schedules, Material In, purchase orders), for the Vehicle No. list.
  const vehicles = {};
  for (const row of rows ?? []) {
    const who = String(row.data?.transporter ?? '').trim().toLowerCase(), plate = String(row.data?.vehicleNo ?? row.data?.vehicle ?? row.result?.vehicle ?? '').toUpperCase().replace(/\s+/g, '');
    if (who && plate && /^[A-Z0-9-]{4,20}$/.test(plate)) (vehicles[who] ??= []).includes(plate) || vehicles[who].push(plate);
  }
  // The delivery date may be at most a few days after the PO date, by location; the page keeps it to that window.
  const savedDays = doc.rev ? deliveryDays(locationName(doc.site)) : null;
  // Amend PO: every field is open; the amendment names the order it amends and why, and takes effect when approved.
  const amending = doc.amending ?? (d.amendOf ? { id: d.amendOf, number: (doc.number || '').replace(/-A\d+$/, ''), no: doc.amendmentNo } : null);
  const amendBox = amending ? `<section class="order-card po-amend-box" aria-label="PO amendment"><div class="po-amend-head"><span class="po-amend-tag">Amendment ${esc(amending.no ?? '')}</span>
      <div><strong>Amending purchase order ${esc(formatIndentNumber(amending.number || ''))}</strong><p>Change any field below. The order stays as it is until this amendment is approved; then the amended details apply to the order, its schedules, GRNs, bills and payments.</p><p class="po-amend-key"><span class="po-amend-swatch" aria-hidden="true"></span>Fields in colour can be changed.</p></div></div>
      <input type="hidden" name="amendOf" value="${esc(amending.id)}">
      <label class="po-amend-why"><span>Reason for amendment${star}</span><textarea name="amendReason" data-required="true" maxlength="500" placeholder="For example: bill quantity above the PO, revised rate">${esc(d.amendReason ?? '')}</textarea></label></section>` : '';
  return `${amendBox}<div class="po-layout${amending ? ' po-amending' : ''}">
    ${card('details', 'Purchase Order Details', `<div class="order-grid po-detail-grid">
      ${placeFields}
      <label><span>PO Posting Date${star}</span><input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}"></label>
      ${select('type', 'PO Type', { required: true })}
      <input name="undersigned" type="hidden" value="${esc(employee)}">
    </div>`, 'order')}
    <div class="po-parties">
    ${card('indent', 'Indent', `<div class="po-indent-picker" data-order-indents="${esc(JSON.stringify(indentChoices))}" data-indent-site="${esc(selectedSite)}">
      <label for="order-indent-search"><span>Indent No.${star}</span></label><div class="po-search-control">
        <input id="order-indent-search" type="search" role="combobox" data-search-for="indent" data-field-picker data-required="true" aria-autocomplete="list" aria-expanded="false" aria-controls="order-indent-options" autocomplete="off" placeholder="${selectedSite ? 'Search approved indent number' : 'Select a site first'}" value="${esc(selectedIndent?.label ?? '')}"${selectedSite ? '' : ' disabled'}>
        <button type="button" data-indent-toggle tabindex="-1" aria-label="Show approved indents" aria-controls="order-indent-options"${selectedSite ? '' : ' disabled'}>${icon('<path d="m6 9 6 6 6-6"/>')}</button></div>
      <input type="hidden" name="indent" value="${esc(selectedIndent?.value ?? '')}" data-remaining="${esc(selectedIndent?.remaining ?? '')}">
      <ul id="order-indent-options" role="listbox" aria-label="Approved indents" hidden></ul>
      <p class="po-indent-status" data-indent-status role="status">${selectedSite ? 'Approved indents for ' + esc(directory.find(row => row.site === selectedSite)?.name ?? selectedSite) + ' only' : 'Choose a site in Purchase Order Details to see its approved indents.'}</p>
      <div class="vendor-contact po-indent-box">${icon('<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9z"/>')}
        <div><strong>Indent Details</strong><p data-indent-detail>Select an indent to see its sanctioned quantity.</p></div></div></div>`, 'layers')}
    ${card('vendor', 'Vendor Details', `${search('supplier', 'Party / Vendor Name', vendorChoices, d.supplier, 'Search the Account Master')}
      <div class="vendor-contact" data-accounts="${esc(JSON.stringify(vendorDetails))}">${icon('<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.800 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>')}
        <div><strong>Vendor's Address &amp; Contact</strong><p data-vendor-address>${esc(vendorAddress)}</p><p data-vendor-contact>${esc(vendorContact)}</p></div></div>
      <div class="order-grid two po-vendor-grid">${field('depot').options ? select('depot', 'Lifting Location', { required: !field('depot').optional }) : `<label class="po-lifting"><span>Lifting Location${star}</span>
        <select data-lifting-pick data-required="true" data-fill-after="[data-search-for=supplier]" aria-label="Lifting Location" data-depots="${esc(JSON.stringify(actor.supplierDepots ?? []))}"><option value="">${d.supplier ? 'Select lifting location' : 'Select a vendor first'}</option>${savedDepot ? `<option value="${esc(savedDepot)}" selected>${esc(savedDepot)}</option>` : ''}</select>
        <input type="text" data-lifting-type data-fill-after="[data-search-for=supplier]" maxlength="200" autocomplete="off" aria-label="Lifting Location" placeholder="Enter lifting location" hidden></label>`}
      <label><span>Expected Delivery Date</span><input name="deliveryDate" type="date" readonly tabindex="-1" class="from-master" title="PO Date plus the Expected delivery days of the chosen supplier and lifting depot in the Depot Master" value="${esc(d.deliveryDate || (savedDays ? addDays(doc.day, savedDays) : ''))}" data-delivery-window="${esc(JSON.stringify(deliveryWindow))}" data-saved-location="${esc(doc.rev ? locationName(doc.site) : '')}"><small class="po-delivery-note" data-delivery-note>${savedDays ? 'PO Date + ' + savedDays + ' days' : ''}</small></label></div>`)}
    ${card('tax', 'Tax &amp; Supply', `<div class="order-grid two">${select('transactionType', 'Transaction Type', { required: true })}${select('supplyNature', 'Supply Nature', { required: true, offer: ['Non-GST Supplies', 'Taxable Supplies'] })}</div>`)}
    </div>
    ${card('material', 'Material Details', `<div class="order-table"><table><thead><tr><th>#</th><th>Particular (Material Name)</th><th>HSN Code</th><th>Diesel Qty (L)${star}</th>
      <th>Basic Rate</th><th>Basic Amount</th><th>GRN No.</th></tr></thead>
      <tbody><tr><td>1</td><td><input type="text" readonly tabindex="-1" aria-label="Particular" value="${esc(itemName)}"></td>
      <td><input type="text" readonly tabindex="-1" aria-label="HSN Code" value="${esc(item?.hsn ?? '—')}"></td>
      <td><input name="litres" type="number" step="any" min="0" inputmode="decimal" data-required="true" aria-label="Diesel Qty (L)" value="${esc(d.litres ?? '')}"></td>
      <td><output class="po-basic" data-order="basicRate" title="Basic rate from the Rate Master">${esc(rate5(basic))}</output></td>
      <td><output class="po-amount" data-order="amount">${esc(basic !== undefined && Number(d.litres) > 0 ? money(Number(d.litres) * basic) : '')}</output></td><td>—</td></tr></tbody></table></div>
      <p class="order-hint" data-rate-note data-rates="${esc(JSON.stringify(actor.dieselRates ?? []))}" data-location="${esc(locationName(doc.site) ?? '')}" hidden></p>`, 'layers')}
    <div class="order-calc">
    <input type="hidden" name="footerRows" value="${esc(JSON.stringify(saved.filter(row => row.head)))}">
    <div class="order-table po-breakup" data-breakup${breakupOf(d.rateBreakup).length ? '' : ' hidden'}><table><caption>Breakup of the P.O. Amount</caption>
      <thead><tr><th scope="col">Component</th><th scope="col">Rate</th><th scope="col">₹ per litre</th><th scope="col">Amount (₹)</th></tr></thead>
      <tbody>${breakupRows(d.rateBreakup, d.litres, totals.total, totals.roundOff)}</tbody></table>
      <input type="hidden" name="rateBreakup" value="${esc(JSON.stringify(breakupOf(d.rateBreakup)))}"></div>
    <div class="order-totals po-total"><div class="grand"><span>P.O. Amount</span><output data-order="total">${rupee(totals.total)}</output></div>
      <label class="po-landed"><span>Gross Invoice Rate (₹/L)${star}</span><input name="rateAfter" type="number" step="any" min="0" inputmode="decimal" data-required="true" aria-label="Landed Rate" value="${esc(d.rateAfter ?? '')}"><input type="hidden" name="landedRate" value="${esc(d.landedRate ?? '')}"></label>
      <div class="words"><span>PO Amount in Words</span><output data-order="words">${esc(rupeesInWords(totals.total))}</output></div></div>
    </div>
    <div class="po-commercial">
    ${card('freight', 'Freight &amp; Logistics', `<div class="order-grid two">${field('depot').options ? '' : `<input type="hidden" name="depot" value="${esc(d.depot === review.depot ? '' : d.depot ?? '')}">`}
      ${freightTypeBox()}
      ${select('transporter', 'Transporter Name', { required: true, offer: transporterOffer, attrs: 'data-smart data-typed="120" data-smart-placeholder="Pick or type the transporter name"' })}
      <label><span>Vehicle No.${star}</span><input name="vehicleNo" type="text" data-required="true" maxlength="20" autocomplete="off" list="order-vehicle-list" placeholder="Type or pick vehicle no." value="${esc(d.vehicleNo ?? '')}" data-vehicles="${esc(JSON.stringify(vehicles))}">
        <datalist id="order-vehicle-list"></datalist><small class="po-field-note">Shows the selected transporter’s vehicles</small></label>
      ${input('freightRate', 'Freight Rate (₹/L)')}
      <label class="order-check"><input type="checkbox" data-loading-gross${d.loadingOnGross === 'No' ? '' : ' checked'}><input type="hidden" name="loadingOnGross" value="${d.loadingOnGross === 'No' ? 'No' : 'Yes'}">Landing on Gross</label></div>`)}
    </div>
    <div class="order-terms">
    ${card('tolerance', 'Tolerance &amp; Shortage', `<div class="order-grid two">${input('tolerance', 'Tolerance (%)', { required: true })}
      ${select('shortageFrom', 'Shortage Deduction From', { required: true })}${select('shortageMethod', 'Shortage Deduction Method', { required: true, offer: ['None', 'Fixed'] })}
      ${input('freightDeductionRate', 'Freight Deduction Rate', { attrs: 'placeholder="Not required"' })}</div>
      <p class="order-hint">For a Fixed deduction the rate is the Gross Invoice Rate from the Rate Master; for Percent, type the percent.</p>`, 'truck')}
    ${card('payment', 'Payment', `<p class="po-pay-link">${doc.rev ? `<a href="${esc(paymentPath(doc))}">Open the payment section →</a>` : '<a aria-disabled="true">Payment section</a> <span>Save the purchase order first. Its payment section then opens from this link.</span>'}</p>
      ${paymentKeys.map(key => `<input type="hidden" name="${key}" value="${esc(d[key] ?? '')}">`).join('')}`, 'pay')}
    </div>
<input type="hidden" name="deliveries" value="${esc(JSON.stringify(deliveries))}">
    <dialog class="po-preview" data-po-preview-dialog aria-labelledby="po-preview-title">
      <div class="po-preview-head"><strong id="po-preview-title">Preview the purchase order</strong><span>Check every detail before saving. Nothing is saved until you press Save PO. Changing anything afterwards needs a new preview.</span></div>
      <div class="po-preview-body" data-po-preview-body></div>
      <div class="po-preview-actions"><button type="button" class="secondary" data-po-preview-close>Back to edit</button><button type="button" class="primary" data-po-preview-save>Save PO</button></div>
    </dialog></div>`;
}
