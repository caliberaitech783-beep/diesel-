// The Material In (E18) form: what arrived against a Delivery Schedule — invoice, transport and the quantity received.
// Party, material, scheduled quantity and purchase order come from the schedule and are never typed.
import { entryDayMin } from './entry-rules.mjs';
import { materialInFreightTypes, materialInLocations, scheduleDetails } from './material-in-schedules.mjs';
import { scheduleLocation } from './delivery-schedule-orders.mjs';
import { accountVendors } from './account-vendors.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const star = ' <b class="req" aria-hidden="true">*</b>';
const inward = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7v10l8 4 8-4V7z"/><path d="m4 7 8 4 8-4M12 11v10"/></svg>';
const figure = value => typeof value === 'number' ? value.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : value;
const clock = value => value ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(value)) : '';

export function materialInHeading(doc) {
  return `<div class="order-heading"><span class="order-heading-icon" aria-hidden="true">${inward}</span>
    <div><h1>Material In</h1><p>${doc.rev ? 'Edit this Material In' : 'Record delivery, invoice, transport and the diesel quantity received'}</p></div></div>`;
}

export function materialInFields(actor, doc, _meta, rows) {
  const d = doc.data, saved = rows.find(row => row.id === d.ds && row.type === 'E4');
  const ds = saved ? scheduleDetails(saved, rows) : null;
  const places = materialInLocations(actor), location = d.location ?? (doc.rev ? scheduleLocation(doc.site) : '');
  const head = (number, title) => `<h2 class="ds-head mi-head"><span class="mi-num">${number}</span>${title}</h2>`;
  const text = (key, label, placeholder, attrs = '') => `<label><span>${esc(label)}</span><input name="${key}" type="text" autocomplete="off" placeholder="${esc(placeholder)}" value="${esc(d[key] ?? '')}" ${attrs}></label>`;
  const day = (key, label) => `<label><span>${esc(label)}</span><input name="${key}" type="date" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(d[key] ?? '')}"><small class="ds-helper">Type the date as DD-MM-YYYY, or pick it.</small></label>`;
  const shown = (name, label, value, placeholder) => `<label><span>${esc(label)}</span><input type="text" readonly tabindex="-1" data-mi="${name}" placeholder="${esc(placeholder)}" value="${esc(value ?? '')}"></label>`;
  const invoice = Array.isArray(d.invoiceFile) ? d.invoiceFile : [];
  return `<div class="ds-shell order-dispatch mi-shell"><div class="ds-top"><strong>${doc.rev ? 'Material In' : 'New Material In'}</strong>
      <div class="mi-meta"><p><span>Material In No.</span><strong>${esc(doc.number || 'Generated on save')}</strong></p><p><span>Material In Time</span><strong data-mi-time>${esc(clock(doc.rev ? doc.created : '') || 'System time')}</strong></p></div></div><div class="ds-body">
    <section class="ds-section">${head('01', 'Delivery reference')}<div class="order-grid three">
      <div class="mi-location"><label for="mi-location"><span>Location${star}</span></label><div class="mi-location-row">
        <select id="mi-location" name="location" data-mi-location data-required="true"><option value="">Select location</option>${places.map(place => `<option value="${esc(place)}"${place === location ? ' selected' : ''}>${esc(place)}</option>`).join('')}</select>
        <button type="button" class="mi-next" data-mi-open>Next →</button></div>
        <small class="ds-helper">Choose the location, then Next to pick its Delivery Schedule.</small></div>
      <label><span>Date${star}</span><input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}"${ds ? '' : ' disabled'}>
        <small class="ds-helper" data-mi-date-hint>${ds ? 'Type the date as DD-MM-YYYY, or pick it.' : 'Select a Delivery Schedule to enable the date.'}</small></label>
      <label><span>Selected Delivery Schedule${star}</span><input type="text" readonly tabindex="-1" data-mi="number" data-required="true" placeholder="Selected DS No. will appear here" value="${esc(ds?.number ?? '')}">
        <small class="ds-helper" data-mi-summary>${ds ? 'DS Date: ' + esc(String(ds.day).split('-').reverse().join('-')) : 'No Delivery Schedule selected.'}</small></label>
      <input type="hidden" name="ds" value="${esc(d.ds ?? '')}">
      ${shown('litres', 'Scheduled Quantity (L)', ds ? figure(ds.litres) : '', '—')}
      ${shown('party', 'Party Name', ds?.party, 'Fetched from the DS / PO')}
      ${shown('order', 'Purchase Order No.', ds?.order, 'Fetched from the DS')}
    </div></section>
    <section class="ds-section">${head('02', 'Invoice details')}
      <div class="mi-scan"><div class="mi-scan-row"><div><strong>Invoice document / QR scanning</strong><small>Attach the invoice PDF or photo, or scan its QR code.</small></div>
        <div class="mi-scan-buttons"><label class="mi-upload"><input type="file" name="invoiceFile" accept="image/png,image/jpeg,application/pdf" data-saved="${esc(JSON.stringify(invoice))}"><span>＋ Upload PDF / Image</span></label>
          <button type="button" data-mi-scan>Scan QR Code</button><button type="button" data-mi-scan-stop hidden>Stop Camera</button></div></div>
        <p class="mi-file" data-mi-file${invoice.length ? '' : ' hidden'}>${esc(invoice.map(item => item.name).join(', '))}</p>
        <div class="mi-camera" data-mi-camera hidden><video playsinline muted></video></div>
        <p class="mi-scan-note" data-mi-scan-note role="status">PDF, JPG or PNG up to 5 MB. Check the invoice details after a QR scan.</p></div>
      <div class="order-grid three mi-gap">
        ${text('invoiceNo', 'Invoice No.', 'Enter or scan the invoice number', 'maxlength="60"')}${day('invoiceDate', 'Invoice Date')}
        <label><span>Invoice Amount (₹)</span><input name="invoiceAmount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(d.invoiceAmount ?? '')}"></label>
      </div></section>
    <section class="ds-section">${head('03', 'Transport details')}<div class="order-grid three">
      ${text('vehicleNo', 'Vehicle No.', 'Enter vehicle registration number', 'maxlength="13" autocapitalize="characters"')}
      <label><span>Freight Type</span><select name="freightType"><option value="">Select freight type</option>${materialInFreightTypes.map(type => `<option${type === d.freightType ? ' selected' : ''}>${esc(type)}</option>`).join('')}</select></label>
      ${text('transporter', 'Transporter', 'Enter / select transporter', 'list="mi-transporters" maxlength="120"')}
      <datalist id="mi-transporters">${accountVendors.map(vendor => `<option value="${esc(vendor.name)}">`).join('')}</datalist>
      ${text('lrNo', 'LR No.', 'Enter LR number', 'maxlength="60"')}${day('lrDate', 'LR Date')}
    </div></section>
    <section class="ds-section">${head('04', 'Material received')}<div class="order-grid three">
      <label class="span-two"><span>Material Name</span><input type="text" readonly tabindex="-1" data-mi="material" placeholder="Fetched from the selected DS / PO" value="${esc(ds?.material ?? '')}"></label>
      <label><span>Diesel Qty (L)${star}</span><input name="litres" type="number" data-required="true" min="0.01" step="0.01" inputmode="decimal" placeholder="Enter received quantity" value="${esc(d.litres ?? '')}">
        <small class="ds-helper" data-mi-qty-hint>${ds ? 'Scheduled quantity: ' + esc(figure(ds.litres)) + ' L · enter the quantity actually received.' : 'Enter the quantity actually received.'}</small></label>
    </div></section></div></div>
    <dialog class="mi-dialog" data-mi-dialog aria-labelledby="mi-dialog-title"><div class="mi-dialog-head"><strong id="mi-dialog-title">Delivery Schedule Selection</strong><button type="button" data-mi-close aria-label="Close">×</button></div>
      <div class="mi-dialog-tools"><label><span>Search DS No., party or vehicle</span><input type="search" form="mi-picker" data-mi-search autocomplete="off" placeholder="Enter Delivery Schedule number"></label></div>
      <div class="mi-dialog-table"><table><thead><tr><th>Select</th><th>DS No.</th><th>Delivery Date</th><th>Party</th><th>Vehicle</th><th class="num">Qty (L)</th></tr></thead><tbody data-mi-rows></tbody></table>
        <p class="mi-empty" data-mi-empty hidden></p></div>
      <div class="mi-dialog-foot"><small>Only posted Delivery Schedules of the selected location that are not yet received are shown.</small>
        <div><button type="button" data-mi-close>Cancel</button><button type="button" class="primary" data-mi-apply>Select DS</button></div></div></dialog>`;
}

// A saved Material In laid out like its form.
export function materialInView(doc, link) {
  const d = doc.data, r = doc.result ?? {};
  const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value.split('-').reverse().join('-') : value;
  const shown = value => value === undefined || value === null || value === '' ? '—' : esc(figure(value));
  const list = rows => `<dl class="order-view-list">${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
  const files = (Array.isArray(d.invoiceFile) ? d.invoiceFile : []).map(file => `<a href="/entries/file/${esc(file.id)}">${esc(file.name)}</a>`).join(', ');
  return `<div class="order-view"><div class="ds-shell order-dispatch order-view-record"><div class="ds-top"><strong>Material In</strong><span class="ds-number-inline">${shown(doc.number)}</span></div><div class="ds-body">
    <section class="ds-section"><h2 class="ds-head">Delivery reference</h2>${list([['Location', shown(d.location ?? scheduleLocation(doc.site))], ['Date', shown(date(doc.day))], ['Material In No.', shown(doc.number)],
      ['Material In Time', shown(clock(doc.created))], ['Delivery Schedule No.', link(d.ds) || shown(r.schedule)], ['Scheduled Quantity (L)', shown(r.scheduled)], ['Party Name', shown(r.party)], ['Purchase Order No.', link(r.orderId) || shown(r.order)]])}</section>
    <section class="ds-section"><h2 class="ds-head">Invoice details</h2>${list([['Invoice No.', shown(d.invoiceNo)], ['Invoice Date', shown(date(d.invoiceDate))], ['Invoice Amount (₹)', shown(d.invoiceAmount)], ['Invoice document', files || '—']])}</section>
    <section class="ds-section"><h2 class="ds-head">Transport details</h2>${list([['Vehicle No.', shown(r.vehicle ?? d.vehicleNo)], ['Freight Type', shown(d.freightType)], ['Transporter', shown(d.transporter)], ['LR No.', shown(d.lrNo)], ['LR Date', shown(date(d.lrDate))]])}</section>
    <section class="ds-section"><h2 class="ds-head">Material received</h2>${list([['Material Name', shown(r.material)], ['Diesel Qty (L)', shown(d.litres)],
      ['Difference from schedule (L)', shown(r.difference)]])}</section></div></div></div>`;
}
