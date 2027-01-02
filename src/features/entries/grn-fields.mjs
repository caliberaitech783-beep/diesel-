// The GRN & Department Inspection (E7) form: goods receipt, tanker inspection and storage in one page.
import { freightChoices, withTypedCarriers } from './freight-modes.mjs';
import { entryDayMin } from './entry-rules.mjs';
import { sourceChoices } from './entry-choices.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySites } from './entry-sites.mjs';
import { masterRows } from './live-masters.mjs';
import { documentTypeOptions } from './document-types.mjs';
import { transferStock, siteKey } from './transfer-stock.mjs';
import { review } from './review-masters.mjs';
import { materialInSiteNames, orderLandedRate } from './material-in-schedules.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const star = ' <b class="req" aria-hidden="true">*</b>';
// Storage locations of the site, from the Storage Location Master; every storage when the site has none listed.
export function grnStorages(site) {
  const key = canonicalSite(entrySites.find(row => row.site === site)?.name ?? site);
  const active = masterRows('storage-location-master').filter(row => row.Status !== 'Inactive' && row['Storage Loc Code']);
  const here = active.filter(row => canonicalSite(row.Location) === key);
  return (here.length ? here : active).map(row => ({ code: String(row['Storage Loc Code']), name: String(row['Storage Loc. Name'] ?? ''), capacity: Number(String(row['Capacity (L)'] ?? '').replace(/,/g, '')) || 0 }));
}

export function grnHeading(doc) {
  return `<div class="order-heading grn-heading"><span class="grn-mark" aria-hidden="true">GRN</span>
    <div><p class="grn-eyebrow">Diesel Department · Goods Receipt</p><h1>GRN &amp; Department Inspection</h1></div></div>`;
}

const rowsOf = value => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) { try { const rows = JSON.parse(value); return Array.isArray(rows) ? rows : []; } catch { return []; } }
  return [];
};

export function grnFields(actor, doc, meta, rows) {
  const d = doc.data, field = key => meta.fields.find(f => f.key === key);
  const select = (key, label, placeholder, { required = false, choices } = {}) => {
    const value = d[key] ?? field(key).default ?? '', options = [...(choices ?? field(key).options.map(option => [option, option]))];
    // A saved choice that is no longer on offer still shows in its box.
    if (value && !options.some(([v]) => v === value)) { const source = rows.find(row => row.id === value); options.push([value, source ? formatIndentNumber(source.number) : String(value)]); }
    return `<label><span>${esc(label)}${required ? star : ''}</span><select name="${key}"${required ? ' data-required="true"' : ''}><option value=""${value ? '' : ' selected'}>${esc(placeholder)}</option>${
      options.map(([v, n]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
  };
  const input = (key, label, placeholder, { required = false, type = 'text', attrs = '' } = {}) =>
    `<label><span>${esc(label)}${required ? star : ''}</span><input name="${key}" type="${type}"${required ? ' data-required="true"' : ''}${type === 'number' ? ' min="0" step="any" inputmode="decimal"' : ''} ${attrs} placeholder="${esc(placeholder)}" value="${esc(d[key] ?? '')}"></label>`;
  const linked = key => sourceChoices(field(key), doc, rows, actor).map(row => [row.id, formatIndentNumber(row.number) + (row.data.supplier ? ' · ' + row.data.supplier : '')]);
  const file = (key, label, required = false) => {
    const saved = Array.isArray(d[key]) ? d[key] : [];
    return `<label class="grn-upload"><span>${esc(label)}${required ? star : ''}</span><input type="file" name="${key}" accept="image/png,image/jpeg,application/pdf" multiple data-saved="${esc(JSON.stringify(saved))}">
      <small>${saved.length ? esc(saved.map(item => item.name).join(', ')) : 'PDF, JPG, PNG · up to 5 MB each'}</small></label>`;
  };
  // Storage Allocation lists the storage locations of the Site chosen at the top: the site that receives the diesel
  // and whose stock the GRN adds to. A purchase order of one site diverted to another is received into the other
  // site's storages, whichever site the GRN is filed under. Every site's list travels with the page, so the choice
  // follows the Site box as it is changed; nothing is listed until a site is chosen.
  const receiving = d.receivingSite ?? (doc.rev ? entrySites.find(row => row.site === doc.site)?.name ?? doc.site : '');
  const stockNow = transferStock(rows ?? [], { exclude: doc.id });
  const placesOf = site => { const room = storageRoom(site, rows, doc.id, stockNow);
    return grnStorages(site).map(place => ({ code: place.code, label: place.code + (place.name && place.name !== place.code ? ' · ' + place.name : ''),
      ...(room.get(place.code) && room.get(place.code).room !== null ? room.get(place.code) : {}) })); };
  const siteStorages = Object.fromEntries([...new Set([...materialInSiteNames(actor), ...(receiving ? [receiving] : [])])].map(name => [name, placesOf(name)]));
  const storages = receiving ? siteStorages[receiving] : [];
  const materials = rowsOf(d.materials), allocations = rowsOf(d.storage);
  const materialRow = (row = {}) => `<tr><td class="num"></td>
      <td><select data-col="material"><option${row.material && row.material !== review.item ? '' : ' selected'}>${esc(review.item)}</option>${row.material && row.material !== review.item ? `<option selected>${esc(row.material)}</option>` : ''}</select></td>
      <td><input data-col="invoiceQty" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00" value="${esc(row.invoiceQty ?? '')}"></td>
      <td><input data-col="receivedQty" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00" value="${esc(row.receivedQty ?? '')}"></td>
      <td><output data-col="discrepancy"></output></td>
      <td><input data-col="rate" type="number" min="0" step="any" readonly tabindex="-1" placeholder="0.00" title="Fetched from the Landed Rate of the purchase order" value="${esc(row.rate ?? '')}"></td>
      <td><output data-col="amount"></output></td><td><button type="button" class="grn-remove" data-remove-row aria-label="Delete row">×</button></td></tr>`;
  const storageRow = (row = {}) => `<tr><td class="num"></td>
      <td><select data-col="storage"><option value="">${receiving ? 'Select Storage Location' : 'Select a site first'}</option>${storages.map(place =>
        `<option value="${esc(place.code)}"${place.code === row.storage ? ' selected' : ''}${place.room === undefined ? '' : ` data-room="${place.room}" data-capacity="${place.capacity}" data-held="${place.held}"`}>${esc(place.label)}</option>`).join('')}${
        row.storage && !storages.some(place => place.code === row.storage) ? `<option selected>${esc(row.storage)}</option>` : ''}</select></td>
      <td><input data-col="litres" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00" value="${esc(row.litres ?? '')}"><small class="grn-room" data-col="room"></small></td>
      <td><button type="button" class="grn-remove" data-remove-row aria-label="Delete row">×</button></td></tr>`;

  const panel = (number, title, note, body, action = '') => `<section class="grn-panel"><div class="grn-panel-head"><span class="grn-num">${number}</span><h2>${title}</h2>
      <div class="grn-head-actions"><span class="grn-sub">${note}</span>${action}</div></div><div class="grn-panel-body">${body}</div></section>`;
  // A new receipt opens with no site chosen; a saved one shows its own.
  const sites = materialInSiteNames(actor), place = d.receivingSite ?? (doc.rev ? entrySites.find(row => row.site === doc.site)?.name ?? doc.site : '');
  // Unloaded By lists the Employee Master's people of the chosen site: names by site, for the sites this person may receive at.
  const open = new Set([...sites, ...(place ? [place] : [])].map(canonicalSite)), crew = {};
  for (const person of actor.siteEmployees ?? []) {
    const at = canonicalSite(person.site), name = String(person.name ?? '').trim();
    if (name && open.has(at)) (crew[at] ??= []).push(name);
  }
  for (const at of Object.keys(crew)) crew[at] = [...new Set(crew[at])].sort((first, second) => first.localeCompare(second));
  // The number of a saved Material In or purchase order, for a box that still holds it after it is no longer on offer.
  const numberOf = id => { const source = rows.find(row => row.id === id); return source?.number ? formatIndentNumber(source.number) : String(id); };
  const plain = (key, type, label, attrs = '') => `<input name="${key}" type="${type}" data-required="true" aria-label="${esc(label)}" ${attrs} value="${esc(d[key] ?? '')}">`;

  return `<div class="grn-sheet">
    ${panel('01', 'GRN &amp; Document Details', 'Document identification and purchase references', `<div class="grn-grid grn-doc">
      <label><span>Site${star}</span><select name="receivingSite" data-grn-site data-required="true"><option value=""${place ? '' : ' selected'}>Select site</option>${[...new Set([...sites, ...(place ? [place] : [])])].map(name => `<option${name === place ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>
      <label><span>Document Type${star}</span><select name="docType" data-required="true" data-smart data-smart-placeholder="Type or pick the document type">${documentTypeOptions('E7', d.docType)}</select></label>
      <label><span>Posting Date${star}</span><input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}"></label>
      <label><span>Material In No.</span><select name="materialIn" data-grn-material-in data-record="${esc(doc.id)}"><option value="">${doc.status === 'Posted' ? '' : place ? 'Select Material In No.' : 'Select a site first'}</option>${d.materialIn ? `<option value="${esc(d.materialIn)}" selected>${esc(numberOf(d.materialIn))}</option>` : ''}</select></label>
      <label><span>Purchase Order No.${star}</span><select name="po" data-grn-order data-required="true"><option value=""${d.po ? '' : ' selected'}>Select PO No.</option>${sourceChoices(field('po'), doc, rows, actor).map(row =>
        `<option value="${esc(row.id)}" data-rate="${esc(orderLandedRate(row))}"${row.id === d.po ? ' selected' : ''}>${esc(formatIndentNumber(row.number))}</option>`).join('')}${d.po && !sourceChoices(field('po'), doc, rows, actor).some(row => row.id === d.po) ? `<option value="${esc(d.po)}" selected>${esc(numberOf(d.po))}</option>` : ''}</select></label></div>
      <p class="grn-fetch-note" data-grn-fetch-note role="status" hidden></p>`)}
    ${panel('02', 'Supplier &amp; Vehicle Details', 'Supplier, tanker and unloading information', `<div class="grn-grid">
      ${select('supplier', 'Party Name', 'Select party / vendor', { required: true })}${select('transporter', 'Transporter Name', 'Select transporter', { required: true, choices: withTypedCarriers(field('transporter').options.map(name => [name, field('transporter').optionLabels?.get(name) ?? name]), rows, d.transporter) })}
      ${input('vehicleNo', 'Vehicle No.', 'e.g. MH34BZ4428', { required: true, attrs: 'maxlength="13" autocomplete="off" autocapitalize="characters"' })}
      ${input('driverName', 'Driver Name', 'Driver name', { required: true, attrs: 'maxlength="120" autocomplete="off"' })}
      ${input('lrNo', 'LR No.', 'LR number', { required: true, attrs: 'maxlength="100" autocomplete="off"' })}${input('lrDate', 'LR Date', '', { required: true, type: 'date' })}
      ${select('freightType', 'Freight Type', 'Select', { choices: freightChoices(d.freightType).map(type => [type, type]) })}
      ${input('freightRate', 'Freight Rate', '0.00', { type: 'number' })}
      <label><span>Unloaded By</span><select name="unloadedBy" data-grn-unloaded data-employees="${esc(JSON.stringify(crew))}"><option value="">${place ? 'Select employee' : 'Select a site first'}</option>${
        [...new Set([...(crew[canonicalSite(place)] ?? []), ...(d.unloadedBy ? [d.unloadedBy] : [])])].map(name => `<option${name === d.unloadedBy ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label></div>`)}
    ${panel('03', 'Invoice &amp; Reference Details', 'Single invoice reference to avoid duplicate entries', `<div class="grn-grid grn-g4">
      ${input('refDocNo', 'Invoice / Reference Document No.', 'Invoice / reference no.', { required: true, attrs: 'maxlength="100" autocomplete="off"' })}
      ${input('refDocDate', 'Invoice / Reference Date', '', { required: true, type: 'date' })}${input('refAmount', 'Invoice / Reference Amount (₹)', '0.00', { required: true, type: 'number' })}
      ${input('freightVoucherNo', 'Freight Voucher No.', 'Freight voucher no.', { attrs: 'maxlength="60" autocomplete="off"' })}</div>`)}
    ${panel('04', 'Inspection &amp; Measurement Details', 'Density, temperature and unloading checks', `<div class="grn-matrix">
      <span></span><span class="grn-mh">Date${star}</span><span class="grn-mh">Time${star}</span><span class="grn-mh">Density${star}</span><span class="grn-mh">Temperature (°C)${star}</span>
      <div class="grn-rl">Loading<small>At supplier depot</small></div>${plain('loadingDate', 'date', 'Loading date')}${plain('loadingTime', 'time', 'Loading time')}
      ${plain('loadingDensity', 'number', 'Loading density', 'min="0" step="any" inputmode="decimal" placeholder="0.000"')}${plain('loadingTemperature', 'number', 'Loading temperature', 'min="0" step="any" inputmode="decimal" placeholder="0.0"')}
      <div class="grn-rl">Receiving<small>Unloading at site</small></div>${plain('receiveDate', 'date', 'Receiving date')}${plain('receiveTime', 'time', 'Receiving time')}
      ${plain('unloadingDensity', 'number', 'Receiving density', 'min="0" step="any" inputmode="decimal" placeholder="0.000"')}${plain('unloadingTemperature', 'number', 'Receiving temperature', 'min="0" step="any" inputmode="decimal" placeholder="0.0"')}</div>`)}
    ${panel('05', 'Material Details', 'Diesel rate is the Landed Rate of the purchase order', `<div class="grn-table"><table data-grn-rows="materials"><thead><tr><th>#</th><th>Material Name${star}</th><th class="n">Diesel Invoice Qty (L)${star}</th>
      <th class="n">Diesel Received Qty (L)${star}</th><th>Discrepancy Type</th><th class="n">Diesel Rate (₹/L)${star}</th><th class="n">Amount (₹)</th><th></th></tr></thead>
      <tbody>${(materials.length ? materials : [{}]).map(materialRow).join('')}</tbody>
      <tfoot><tr><td></td><td>Total</td><td class="n" data-grn="invoiceTotal">0.00</td><td class="n" data-grn="totalQty">0.00</td><td></td><td></td><td class="n" data-grn="totalAmount">0.00</td><td></td></tr></tfoot>
      </table><template>${materialRow()}</template></div>
      <div class="grn-landed" aria-live="polite">
        <span>Freight Rate (₹/L)</span><output data-grn-rate="freightRateShown">0.00</output><span>Freight Cost (₹)</span><output data-grn="freightCost">0.00</output>
        <span>Landed Rate (₹/L)</span><output data-grn-rate="landedRate">0.00</output><span>Landed Cost (₹)</span><output class="grn-landed-total" data-grn="landedCost">0.00</output></div>
      <input type="hidden" name="materials" value="${esc(JSON.stringify(materials))}">`, '<button type="button" class="grn-btn" data-add-row="materials">＋ Add Material</button>')}
    <div class="grn-two">
    ${panel('06', 'Storage Allocation', 'Where the received diesel is stored', `<div class="grn-table"><table data-grn-rows="storage" data-site-storages="${esc(JSON.stringify(siteStorages))}"><thead><tr><th>#</th><th>Storage Location${star}</th><th class="n">Diesel Qty (L)${star}</th><th></th></tr></thead>
      <tbody>${(allocations.length ? allocations : [{}]).map(storageRow).join('')}</tbody></table><template>${storageRow()}</template></div>
      <div class="grn-tbl-foot"><button type="button" class="grn-btn" data-add-row="storage">＋ Add Allocation</button>
        <output class="grn-alloc">Allocated <b data-grn="allocatedQty">0.00</b> of <b data-grn="allocNeed">0.00</b> L <span class="grn-st" data-grn-status></span></output></div>
      <input type="hidden" name="storage" value="${esc(JSON.stringify(allocations))}">`)}
    ${panel('07', 'Attachments', 'PDF, JPG, PNG · up to 5 MB each', `<div class="grn-drops">${file('unloadingSlip', 'Unloading Slip', true)}${file('invoiceFile', 'Invoice')}</div>`)}
    </div><p class="grn-hint">Fields marked ${star} are required</p></div>`;
}

// What a storage location can still take: its capacity in the Storage Location Master less the diesel in it now.
export function storageRoom(site, all, exclude, stockNow) {
  const stock = (stockNow ?? transferStock(all ?? [], { exclude }))[siteKey(site)] ?? {};
  return new Map(grnStorages(site).map(place => {
    const held = (stock[place.code] ?? []).reduce((sum, lot) => sum + (Number(lot.qty) || 0), 0);
    return [place.code, { capacity: place.capacity, held: Math.round(held * 100) / 100, room: place.capacity > 0 ? Math.max(0, Math.round((place.capacity - held) * 100) / 100) : null }];
  }));
}
