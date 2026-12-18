// The Material In/Gate Entry (E18) form: what arrived against a Delivery / Diversion Schedule — its invoice and transport details.
// Party, material, scheduled quantity and purchase order come from the schedule and are never typed.
import { freightChoices } from './freight-modes.mjs';
import { entryDayMin } from './entry-rules.mjs';
import { materialInFreightTypes, materialInSiteNames, receivingSite, scheduleDetails } from './material-in-schedules.mjs';
import { accountVendors } from './account-vendors.mjs';
import { istDateTime } from '../date-format/date-format.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const star = ' <b class="req" aria-hidden="true">*</b>';
const inward = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7v10l8 4 8-4V7z"/><path d="m4 7 8 4 8-4M12 11v10"/></svg>';
const figure = value => typeof value === 'number' ? value.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : value;
const clock = value => value ? istDateTime(value) : '';

export function materialInHeading(doc) {
  return `<div class="order-heading"><span class="order-heading-icon" aria-hidden="true">${inward}</span>
    <div><h1>Material In/Gate Entry</h1><p>${doc.rev ? 'Edit this Material In/Gate Entry' : 'Record the delivery, invoice and transport details at the gate'}</p></div></div>`;
}

export function materialInFields(actor, doc, _meta, rows) {
  // Invoice quantity is in litres. A Material In saved earlier in kilolitres shows its quantity in litres.
  const d = { ...doc.data, ...(doc.data.invoiceQty === undefined && Number(doc.data.invoiceKl) > 0 ? { invoiceQty: Math.round(Number(doc.data.invoiceKl) * 100000) / 100 } : {}) }, saved = rows.find(row => row.id === d.ds && row.type === 'E4');
  const ds = saved ? scheduleDetails(saved, rows) : null;
  const places = materialInSiteNames(actor), location = d.receivingSite ?? (saved ? receivingSite(saved, actor) : '');
  const head = (number, title, note = '') => `<h2 class="ds-head mi-head"><span class="mi-num">${number}</span>${title}${note ? `<small class="mi-head-note">${note}</small>` : ''}</h2>`;
  const text = (key, label, placeholder, attrs = '') => `<label><span>${esc(label)}</span><input name="${key}" type="text" autocomplete="off" placeholder="${esc(placeholder)}" value="${esc(d[key] ?? '')}" ${attrs}></label>`;
  const day = (key, label) => `<label><span>${esc(label)}</span><input name="${key}" type="date" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(d[key] ?? '')}"></label>`;
  const shown = (name, label, value, placeholder) => `<label><span>${esc(label)}</span><input type="text" readonly tabindex="-1" data-mi="${name}" placeholder="${esc(placeholder)}" value="${esc(value ?? '')}"></label>`;
  const invoice = Array.isArray(d.invoiceFile) ? d.invoiceFile : [];
  const amount = (key, label, step = '0.00001', extra = '') => `<label><span>${esc(label)}</span><input name="${key}" type="number" min="0" step="${step}" inputmode="decimal" value="${esc(d[key] ?? '')}">${extra}</label>`;
  const rate = (key, label) => amount(key, label, '0.00001', `<small class="ds-helper mi-po-rate" data-mi-po="${key}"></small>`);
  // Whether the server holds a key for reading photos; the key itself never reaches the page.
  const reading = Boolean(String(process.env.INVOICE_READER_API_KEY ?? '').trim());
  // A new entry begins with how the invoice comes in; the form follows once that is chosen.
  const start = `<section class="mi-start" data-mi-start><h2>How do you want to start this entry?</h2><div class="mi-start-choices">
      <label class="mi-choice"><input type="file" form="mi-picker" data-mi-start-upload accept="application/pdf,image/png,image/jpeg"><strong>Upload invoice</strong><small>Choose the invoice PDF, JPG or PNG. Its details are read and filled in.</small></label>
      <label class="mi-choice"><input type="file" form="mi-picker" data-mi-start-camera accept="image/*" capture="environment"><strong>Scan live</strong><em class="mi-choice-note">(Mobile scanning)</em><small>${reading ? 'Open the camera and photograph the invoice. Its details are read and filled in.' : 'Open the camera and photograph the invoice. The photo is attached to the entry.'}</small></label>
      <button type="button" class="mi-choice" data-mi-start-manual><strong>Enter manually</strong><small>Open the empty form and type the details.</small></button></div>
      <p class="mi-scan-note" data-mi-start-note role="status"></p>
      <p class="ds-helper mi-reading">System PDFs are read by the built-in reader. Photo and scan reading by Gemini: <b>${reading ? 'on' : 'off'}</b></p></section>`;
  return `<div class="ds-shell order-dispatch mi-shell" data-mi-stage="${doc.rev ? 'form' : 'start'}" data-mi-order-rates="${esc(JSON.stringify(ds?.rates ?? null))}"><div class="ds-top"><strong>${doc.rev ? 'Material In/Gate Entry' : 'New Material In/Gate Entry'}</strong>
</div><div class="ds-body">${doc.rev ? '' : start}
    <p class="mi-scan-note mi-read-note" data-mi-read-note role="status"></p>
    <section class="ds-section">${head('01', 'Delivery reference')}<div class="order-grid mi-four">
      <div class="mi-location"><label for="mi-location"><span>Site${star}</span></label><div class="mi-location-row">
        <select id="mi-location" name="receivingSite" data-mi-location data-required="true"><option value="">Select site</option>${places.map(place => `<option value="${esc(place)}"${place === location ? ' selected' : ''}>${esc(place)}</option>`).join('')}</select>
        </div></div>
      <label><span>Posting Date${star}</span><input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}"${ds ? '' : ' disabled'}>
        <small class="ds-helper" data-mi-date-hint data-mi-po-delivery="${esc(ds?.poDelivery ?? '')}">${ds ? 'Type the date as DD-MM-YYYY, or pick it.' : 'Select a Delivery / Diversion Schedule to enable the date.'}</small></label>
      <label class="mi-time"><span>Gate Entry Time (IST)${star}</span><span class="mi-time-row"><input name="gateTime" type="text" inputmode="numeric" maxlength="5" placeholder="hh:mm" autocomplete="off" data-required="true" data-mi-time value="${esc(d.gateTime ?? '')}"><select name="gateAmPm" aria-label="AM or PM" data-required="true"><option value="">AM / PM</option>${['AM', 'PM'].map(part => `<option${d.gateAmPm === part ? ' selected' : ''}>${part}</option>`).join('')}</select></span></label>
      <label><span>Selected Delivery / Diversion Schedule${star}</span><input type="text" readonly tabindex="-1" data-mi="number" data-required="true" placeholder="Selected DS No. will appear here" value="${esc(ds?.number ?? '')}">
        <small class="ds-helper" data-mi-summary>${ds ? 'DS Date: ' + esc(String(ds.day).split('-').reverse().join('-')) : 'No Delivery / Diversion Schedule selected.'}</small></label>
      <input type="hidden" name="ds" value="${esc(d.ds ?? '')}">
      ${shown('litres', 'Dispatched Quantity (L)', ds ? figure(ds.litres) : '', '—')}
      ${shown('party', 'Party Name', ds?.party, 'Fetched from the DS / PO')}
      ${shown('order', 'Purchase Order No.', ds?.order, 'Fetched from the DS')}
      ${shown('material', 'Material Name', ds?.material, 'Fetched from the DS / PO')}
    </div></section>
    <section class="ds-section">${head('02', 'Invoice details')}
      <div class="order-grid mi-five">
        ${text('invoiceNo', 'Invoice No.', 'Enter or scan the invoice number', 'maxlength="60"')}${day('invoiceDate', 'Invoice Date')}
        <label><span>Invoice Amount (₹)</span><input name="invoiceAmount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(d.invoiceAmount ?? '')}"></label>
        ${text('supplierName', 'Supplier Name on the Invoice', 'As printed on the invoice', 'maxlength="160"')}${text('dcpiNo', 'DCPI No.', 'Enter DCPI number', 'maxlength="40"')}
        ${amount('invoiceQty', 'Invoice Quantity (L)', '0.01')}${text('dispatchAt', 'Dispatch date and time', 'DD-MM-YYYY HH:MM', 'maxlength="40"')}
        ${text('deliveryNo', 'Delivery No.', 'Enter delivery number', 'maxlength="40"')}${text('shipmentNo', 'Shipment No.', 'Enter shipment number', 'maxlength="40"')}
      </div></section>
    <section class="ds-section">${head('03', 'Transport details')}<div class="order-grid mi-five">
      ${text('vehicleNo', 'Vehicle No.', 'Enter vehicle registration number', 'maxlength="13" autocapitalize="characters"')}
      <label><span>Freight Type</span><select name="freightType"><option value="">Select freight type</option>${freightChoices(d.freightType).map(type => `<option${type === d.freightType ? ' selected' : ''}>${esc(type)}</option>`).join('')}</select></label>
      ${text('transporter', 'Transporter', 'Enter / select transporter', 'list="mi-transporters" maxlength="120"')}
      <datalist id="mi-transporters">${accountVendors.map(vendor => `<option value="${esc(vendor.name)}">`).join('')}</datalist>
      ${text('lrNo', 'LR No.', 'Enter LR number', 'maxlength="60"')}${day('lrDate', 'LR Date')}
      ${text('sealNos', 'Seal numbers', 'Seal numbers on the tanker', 'maxlength="120"')}${text('driverName', 'Driver name', 'Enter driver name', 'maxlength="120"')}${text('driverLicence', 'Driver licence No.', 'Enter licence number', 'maxlength="40"')}
    </div></section>
    <section class="ds-section">${head('04', 'Quality and rates on the invoice', 'Each invoice rate is compared with the purchase order. A difference is shown in red and does not stop the save.')}<div class="order-grid mi-five">
      ${amount('loadingDensity', 'Density at 15 °C', '0.01')}${amount('loadingTemperature', 'Loading temperature (°C)', '0.01')}
      ${rate('rateBasic', 'Basic rate (₹/L)')}${rate('rateExcise', 'Excise duty (₹/L)')}${rate('rateAddlExcise', 'Additional excise (₹/L)')}
      ${rate('rateSpecial', 'Special additional duty (₹/L)')}${rate('rateAid', 'AID cess (₹/L)')}${amount('rateCstPercent', 'CST (%)', '0.001')}${rate('rateCst', 'CST (₹/L)')}
    </div></section>
    <section class="ds-section mi-attachment">${head('05', 'Attachment')}
      <div class="mi-attach"><span class="mi-attach-label">Invoice document / QR<b class="mi-file" data-mi-file${invoice.length ? '' : ' hidden'}>${esc(invoice.map(item => item.name).join(', '))}</b></span>
        <div class="mi-scan-buttons"><label class="mi-upload" title="PDF, JPG or PNG up to 5 MB"><input type="file" name="invoiceFile" accept="image/png,image/jpeg,application/pdf" data-saved="${esc(JSON.stringify(invoice))}"><span>＋ Upload PDF / Image</span></label>
          <button type="button" data-mi-scan>Scan QR Code</button><button type="button" data-mi-scan-stop hidden>Stop Camera</button></div></div>
      <div class="mi-camera" data-mi-camera hidden><video playsinline muted></video></div>
      <p class="mi-scan-note" data-mi-scan-note role="status"></p></section></div></div>
    <dialog class="mi-dialog" data-mi-dialog aria-labelledby="mi-dialog-title"><div class="mi-dialog-head"><strong id="mi-dialog-title">Delivery / Diversion Schedule Selection</strong><button type="button" data-mi-close aria-label="Close">×</button></div>
      <div class="mi-dialog-tools"><label><span>Search DS No., party or vehicle</span><input type="search" form="mi-picker" data-mi-search autocomplete="off" placeholder="Enter Delivery / Diversion Schedule number"></label></div>
      <div class="mi-dialog-table"><table><thead><tr><th>Select</th><th>DS No.</th><th>Delivery Date</th><th>Party</th><th>Vehicle</th><th class="num">Qty (L)</th></tr></thead><tbody data-mi-rows></tbody></table>
        <p class="mi-empty" data-mi-empty hidden></p></div>
      <div class="mi-dialog-foot"><small>Only posted Delivery / Diversion Schedules for the selected site that are not yet received are shown.</small>
        <div><button type="button" data-mi-close>Cancel</button><button type="button" class="primary" data-mi-apply>Select DS</button></div></div></dialog>`;
}

// A saved Material In laid out like its form.
export function materialInView(doc, link) {
  const d = doc.data, r = doc.result ?? {};
  const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value.split('-').reverse().join('-') : value;
  const shown = value => value === undefined || value === null || value === '' ? '—' : esc(figure(value));
  const list = rows => `<dl class="order-view-list">${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
  const files = (Array.isArray(d.invoiceFile) ? d.invoiceFile : []).map(file => `<a href="/entries/file/${esc(file.id)}">${esc(file.name)}</a>`).join(', ');
  return `<div class="order-view mi-view"><div class="ds-shell order-dispatch order-view-record"><div class="ds-top"><strong>Material In/Gate Entry</strong></div><div class="ds-body">
    <section class="ds-section"><h2 class="ds-head">Delivery reference</h2>${list([['Site', shown(d.receivingSite ?? r.site ?? d.location ?? doc.site)], ['Posting Date', shown(date(doc.day))], ['Gate Entry Time (IST)', shown(d.gateTime ? d.gateTime + ' ' + (d.gateAmPm ?? '') : '')],
      ['Delivery / Diversion Schedule No.', link(d.ds) || shown(r.schedule)], ['Dispatched Quantity (L)', shown(r.scheduled)], ['Party Name', shown(r.party)], ['Purchase Order No.', link(r.orderId) || shown(r.order)], ['Material Name', shown(r.material)]])}</section>
    <section class="ds-section"><h2 class="ds-head">Invoice details</h2>${list([['Invoice No.', shown(d.invoiceNo)], ['Invoice Date', shown(date(d.invoiceDate))], ['Invoice Amount (₹)', shown(d.invoiceAmount)],
      ['Supplier Name on the Invoice', shown(d.supplierName)], ['DCPI No.', shown(d.dcpiNo)], ['Invoice Quantity (L)', shown(d.invoiceQty)], ['Dispatch date and time', shown(d.dispatchAt)], ['Delivery No.', shown(d.deliveryNo)], ['Shipment No.', shown(d.shipmentNo)]])}</section>
    <section class="ds-section"><h2 class="ds-head">Transport details</h2>${list([['Vehicle No.', shown(r.vehicle ?? d.vehicleNo)], ['Freight Type', shown(d.freightType)], ['Transporter', shown(d.transporter)], ['LR No.', shown(d.lrNo)], ['LR Date', shown(date(d.lrDate))],
      ['Seal numbers', shown(d.sealNos)], ['Driver name', shown(d.driverName)], ['Driver licence No.', shown(d.driverLicence)]])}</section>
    <section class="ds-section"><h2 class="ds-head">Quality and rates on the invoice</h2>${list([['Density at 15 °C', shown(d.loadingDensity)], ['Loading temperature (°C)', shown(d.loadingTemperature)], ['Basic rate (₹/L)', shown(d.rateBasic)], ['Excise duty (₹/L)', shown(d.rateExcise)],
      ['Additional excise (₹/L)', shown(d.rateAddlExcise)], ['Special additional duty (₹/L)', shown(d.rateSpecial)], ['AID cess (₹/L)', shown(d.rateAid)], ['CST (%)', shown(d.rateCstPercent)], ['CST (₹/L)', shown(d.rateCst)]])}</section>
    <section class="ds-section"><h2 class="ds-head">Attachment</h2>${list([['Invoice document', files || '—']])}</section></div></div></div>`;
}
