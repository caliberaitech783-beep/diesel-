// The Delivery / Diversion Schedule (E4) form: schedule information and delivery details, against an approved purchase order
// of the chosen location. A schedule is never made without one.
import { withTypedCarriers } from './freight-modes.mjs';
import { entryDayMin } from './entry-rules.mjs';
import { deliveryScheduleSites, scheduleLocation } from './delivery-schedule-orders.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { masterRows } from './live-masters.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const star = ' <b class="req" aria-hidden="true">*</b>';
const icon = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const truck = icon('<path d="M3 7h10v9H3zM13 11h4l4 3v2h-8zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/>');

// The company's own tank trucks and bowsers, from the Storage Location Master. Any other vehicle number can be typed.
export const dispatchVehicles = () => [...new Set(masterRows('storage-location-master').filter(row => row.Status !== 'Inactive' && row['Bowser registration No.'])
  .map(row => String(row['Bowser registration No.']).trim().toUpperCase()))].sort();

export function dispatchHeading(doc) {
  return `<div class="order-heading"><span class="order-heading-icon" aria-hidden="true">${truck}</span>
    <div><h1>Delivery / Diversion Schedule</h1><p>${doc.rev ? 'Edit this Diesel Delivery / Diversion Schedule' : 'Create a new Diesel Delivery / Diversion Schedule'}</p></div></div>`;
}

export function dispatchFields(actor, doc, meta, rows) {
  const d = doc.data, field = key => meta.fields.find(f => f.key === key);
  const select = (key, label, choices, placeholder) => {
    // A new schedule opens with nothing chosen, except the item: with one item to deliver it is already in the box.
    const value = d[key] ?? (doc.rev || key === 'item' ? field(key).default : undefined) ?? '', only = !value && choices.length === 1 && key === 'item';
    return `<label><span>${esc(label)}${star}</span><select name="${key}" data-required="true"${key === 'deliveryLocation' ? ' data-dispatch-delivery' : ''}><option value=""${value || only ? '' : ' selected'}>${esc(placeholder)}</option>${
      choices.map(([v, n]) => `<option value="${esc(v)}"${key === 'deliveryLocation' ? ` data-location="${esc(scheduleLocation(v))}"` : ''}${v === value || only ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
  };
  const places=[...new Set(deliveryScheduleSites(actor).map(scheduleLocation))];
  const selectedLocation=d.location??(doc.rev?scheduleLocation(doc.site):'');
  const order=rows.find(row=>row.id===d.po);
  const plain = key => field(key).options.map(value => [value, value]);
  // The Account Master's names, and any typed by hand on a purchase order.
  const carriers = withTypedCarriers(plain('transporter'), rows, d.transporter);
  const numbered = formatIndentNumber(doc.number ?? '');
  return `<div class="ds-shell order-dispatch"><div class="ds-top"><strong>${doc.rev ? 'Delivery / Diversion Schedule' : 'New Delivery / Diversion Schedule'}</strong></div><div class="ds-body">
    <section class="ds-section"><h2 class="ds-head">Schedule Information</h2><div class="order-grid three">
      <label><span>Location${star}</span><select name="location" data-dispatch-location data-required="true"><option value="">Select location</option>${places.map(place=>`<option value="${esc(place)}"${place===selectedLocation?' selected':''}>${esc(place)}</option>`).join('')}</select></label>
      <label><span>Posting Date${star}</span><input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}"><small class="ds-helper">Type the date as DD-MM-YYYY, or pick it.</small></label>
      <div class="dispatch-po-field ds-po"><label for="dispatch-po-search"><span>Purchase Order No.${star}</span></label>
        <div class="ds-po-picker"><div class="ds-po-control"><input id="dispatch-po-search" data-dispatch-po-number type="text" role="combobox" autocomplete="off" data-required="true" aria-autocomplete="list" aria-expanded="false" aria-controls="dispatch-po-list"
            placeholder="${selectedLocation ? 'Type or pick a PO' : 'Select a location first'}" value="${esc(order?.number??'')}"${selectedLocation ? '' : ' disabled'}>
          <button type="button" class="ds-po-chevron" data-dispatch-po-toggle tabindex="-1" aria-label="Show purchase orders"${selectedLocation ? '' : ' disabled'}>▾</button></div>
          <button type="button" class="ds-po-list" data-dispatch-po-open aria-controls="dispatch-po-list"${selectedLocation ? '' : ' disabled'}>☷&nbsp; List</button>
          <ul id="dispatch-po-list" class="ds-po-menu" role="listbox" aria-label="Purchase orders" data-dispatch-po-rows hidden></ul></div>
        <input type="hidden" name="po" value="${esc(d.po??'')}">
        <small class="ds-helper" data-dispatch-po-message role="status">${selectedLocation ? 'Search by PO number or vendor, or select from the list.' : 'Choose a location to see its purchase orders.'}</small></div>
      <label><span>Expected Delivery Date${star}</span><input name="deliveryDate" type="date" data-required="true" min="${esc(doc.day)}" value="${esc(d.deliveryDate ?? '')}"><small class="ds-helper">Type the date as DD-MM-YYYY, or pick it.</small></label>
    </div></section>
    <section class="ds-section"><h2 class="ds-head">Delivery Details</h2><div class="order-grid three">
      ${select('deliveryLocation', 'Delivery Location', plain('deliveryLocation'), 'Select delivery location')}
      ${select('item', 'Item Name', plain('item'), 'Select item')}
      <label><span>DSL Quantity (L)${star}</span><input name="litres" type="number" data-required="true" min="0.01" step="0.01" inputmode="decimal" placeholder="Enter quantity in litres" value="${esc(d.litres ?? '')}"><small class="ds-helper" data-dispatch-balance></small></label>
      <label><span>Vehicle No.${star}</span><input name="vehicleNo" type="text" data-required="true" maxlength="13" autocomplete="off" autocapitalize="characters" list="dispatch-vehicles" placeholder="Select or enter vehicle number" value="${esc(d.vehicleNo ?? '')}">
        <datalist id="dispatch-vehicles">${dispatchVehicles().map(number => `<option value="${esc(number)}">`).join('')}</datalist></label>
      ${select('transporter', 'Transporter', carriers, 'Select transporter')}
    </div></section></div></div>`;
}

// A saved Delivery / Diversion Schedule laid out like its form: the same card and the same order of fields, read rather than typed.
export function dispatchView(doc, orderLink) {
  const d = doc.data, r = doc.result ?? {};
  const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value.split('-').reverse().join('-') : value;
  const litres = value => typeof value === 'number' ? value.toLocaleString('en-IN') : value;
  const shown = value => value === undefined || value === null || value === '' ? '—' : esc(value);
  const list = rows => `<dl class="order-view-list">${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
  return `<div class="order-view"><div class="ds-shell order-dispatch order-view-record"><div class="ds-top"><strong>Delivery / Diversion Schedule</strong></div><div class="ds-body">
    <section class="ds-section"><h2 class="ds-head">Schedule Information</h2>${list([['Location', shown(d.location??scheduleLocation(doc.site))], ['Posting Date', shown(date(doc.day))],
      ['Purchase Order No.', orderLink || shown(r.order)], ['Supplier', shown(r.supplier)], ['Expected Delivery Date', shown(date(d.deliveryDate))]])}</section>
    <section class="ds-section"><h2 class="ds-head">Delivery Details</h2>${list([['Delivery Location', shown(d.deliveryLocation)], ['Item Name', shown(d.item)], ['DSL Quantity (L)', shown(litres(d.litres))],
      ['Vehicle No.', shown(r.vehicle ?? d.vehicleNo)], ['Transporter', shown(d.transporter)],
      ...(r.balance === undefined ? [] : [['PO Balance after this schedule (L)', shown(litres(r.balance))]])])}</section></div></div></div>`;
}
