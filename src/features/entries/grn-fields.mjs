// The GRN & Department Inspection (E7) form: goods receipt, tanker inspection and storage in one page.
import { entryDayMin } from './entry-rules.mjs';
import { sourceChoices } from './entry-choices.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySites } from './entry-sites.mjs';
import storageLocations from '../company-records/storage-location-master-data.mjs';
import { review } from './review-masters.mjs';
import { materialInSiteNames } from './material-in-schedules.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const star = ' <b class="req" aria-hidden="true">*</b>';
// Storage locations of the site, from the Storage Location Master; every storage when the site has none listed.
export function grnStorages(site) {
  const key = canonicalSite(entrySites.find(row => row.site === site)?.name ?? site);
  const active = storageLocations.filter(row => row.Status !== 'Inactive' && row['Storage Loc Code']);
  const here = active.filter(row => canonicalSite(row.Location) === key);
  return (here.length ? here : active).map(row => ({ code: String(row['Storage Loc Code']), name: String(row['Storage Loc. Name'] ?? '') }));
}

// The GRN No. sits at the top right of the heading, numbered like the purchase order: CMLL/GRN/<site>/<year>/<sequence>.
export function grnHeading(doc = {}) {
  return `<div class="order-heading grn-heading"><span class="grn-mark" aria-hidden="true">GRN</span>
    <div><p class="grn-eyebrow">Diesel Department · Goods Receipt</p><h1>GRN &amp; Department Inspection</h1></div>
    <p class="grn-number"><span>GRN No.</span><strong>${esc(doc.number || 'Auto-generated on save')}</strong></p></div>`;
}

// Material In/Gate Entries a GRN can be made against: posted, on or before the GRN date, and not on another GRN.
export function grnMaterialIns(doc, rows) {
  const used = new Set(rows.filter(row => row.type === 'E7' && row.id !== doc.id && !['Draft', 'Returned', 'Superseded'].includes(row.status)).map(row => row.data.materialIn).filter(Boolean));
  return rows.filter(row => row.type === 'E18' && row.status === 'Posted' && row.day <= doc.day && (!used.has(row.id) || row.id === doc.data.materialIn))
    .map(row => ({ id: row.id, number: row.number, site: row.data.receivingSite ?? row.result?.site ?? '', party: row.result?.party ?? '', vehicle: row.result?.vehicle ?? '' }));
}

const rowsOf = value => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) { try { const rows = JSON.parse(value); return Array.isArray(rows) ? rows : []; } catch { return []; } }
  return [];
};

export function grnFields(actor, doc, meta, rows) {
  const d = doc.data, field = key => meta.fields.find(f => f.key === key);
  const select = (key, label, placeholder, { required = false, choices } = {}) => {
    const value = d[key] ?? field(key).default ?? '', options = choices ?? field(key).options.map(option => [option, option]);
    return `<label><span>${esc(label)}${required ? star : ''}</span><select name="${key}"${required ? ' data-required="true"' : ''}><option value=""${value ? '' : ' selected'}>${esc(placeholder)}</option>${
      options.map(([v, n]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
  };
  const input = (key, label, placeholder, { required = false, type = 'text', attrs = '' } = {}) =>
    `<label><span>${esc(label)}${required ? star : ''}</span><input name="${key}" type="${type}"${required ? ' data-required="true"' : ''}${type === 'number' ? ' min="0" step="0.01" inputmode="decimal"' : ''} ${attrs} placeholder="${esc(placeholder)}" value="${esc(d[key] ?? '')}"></label>`;
  const linked = key => sourceChoices(field(key), doc, rows, actor).map(row => [row.id, formatIndentNumber(row.number) + (row.data.supplier ? ' · ' + row.data.supplier : '')]);
  const file = (key, label) => {
    const saved = Array.isArray(d[key]) ? d[key] : [];
    return `<label class="grn-upload"><span>${esc(label)}${star}</span><input type="file" name="${key}" accept="image/png,image/jpeg,application/pdf" multiple data-saved="${esc(JSON.stringify(saved))}">
      <small>${saved.length ? esc(saved.map(item => item.name).join(', ')) : 'PDF, JPG, PNG · up to 5 MB each'}</small></label>`;
  };
  const storages = grnStorages(doc.site);
  const materials = rowsOf(d.materials), allocations = rowsOf(d.storage);
  const materialRow = (row = {}) => `<tr><td class="num"></td>
      <td><select data-col="material"><option${row.material && row.material !== review.item ? '' : ' selected'}>${esc(review.item)}</option>${row.material && row.material !== review.item ? `<option selected>${esc(row.material)}</option>` : ''}</select></td>
      <td><input data-col="invoiceQty" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(row.invoiceQty ?? '')}"></td>
      <td><input data-col="receivedQty" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(row.receivedQty ?? '')}"></td>
      <td><output data-col="discrepancy"></output></td>
      <td><input data-col="rate" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(row.rate ?? '')}"></td>
      <td><output data-col="amount"></output></td><td><button type="button" class="grn-remove" data-remove-row aria-label="Delete row">×</button></td></tr>`;
  const storageRow = (row = {}) => `<tr><td class="num"></td>
      <td><select data-col="storage"><option value="">Select Storage Location</option>${storages.map(place =>
        `<option value="${esc(place.code)}"${place.code === row.storage ? ' selected' : ''}>${esc(place.code + (place.name && place.name !== place.code ? ' · ' + place.name : ''))}</option>`).join('')}${
        row.storage && !storages.some(place => place.code === row.storage) ? `<option selected>${esc(row.storage)}</option>` : ''}</select></td>
      <td><input data-col="litres" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(row.litres ?? '')}"></td>
      <td><button type="button" class="grn-remove" data-remove-row aria-label="Delete row">×</button></td></tr>`;

  const panel = (number, title, note, body, action = '') => `<section class="grn-panel"><div class="grn-panel-head"><span class="grn-num">${number}</span><h2>${title}</h2>
      <div class="grn-head-actions"><span class="grn-sub">${note}</span>${action}</div></div><div class="grn-panel-body">${body}</div></section>`;
  // A new receipt opens with no site chosen; a saved one shows its own, including an older receipt saved with a location name.
  const sites = materialInSiteNames(actor), place = d.location ?? '';
  const siteOptions = place && !sites.includes(place) ? [...sites, place] : sites;
  const materialIns = grnMaterialIns(doc, rows), chosenIn = materialIns.find(row => row.id === d.materialIn);
  const inLabel = row => row.number + (row.party ? ' · ' + row.party : '') + (row.vehicle ? ' · ' + row.vehicle : '');
  const plain = (key, type, label, attrs = '') => `<input name="${key}" type="${type}" data-required="true" aria-label="${esc(label)}" ${attrs} value="${esc(d[key] ?? '')}">`;
  const tanks = rowsOf(d.compartments);
  const tankRow = (row = {}) => `<tr><td class="num"></td>
      <td><input data-col="compartment" maxlength="60" placeholder="Compartment" aria-label="Compartment" value="${esc(row.compartment ?? '')}"></td>
      <td><input data-col="loadQty" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" aria-label="Loading quantity" value="${esc(row.loadQty ?? '')}"></td>
      <td><input data-col="recvQty" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" aria-label="Received quantity" value="${esc(row.recvQty ?? '')}"></td>
      <td><select data-col="dipLevel" aria-label="Dip level"><option value="">Select</option>${['OK', 'Not OK', 'Not Applicable'].map(level => `<option${level === row.dipLevel ? ' selected' : ''}>${level}</option>`).join('')}</select></td>
      <td><input data-col="shortMm" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" aria-label="Shortage in millimetres" value="${esc(row.shortMm ?? '')}"></td>
      <td><input data-col="shortLitres" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" aria-label="Shortage in litres" value="${esc(row.shortLitres ?? '')}"></td>
      <td><input data-col="remark" maxlength="200" placeholder="Remark" aria-label="Remark" value="${esc(row.remark ?? '')}"></td>
      <td><button type="button" class="grn-remove" data-remove-row aria-label="Delete compartment">×</button></td></tr>`;
  const total = (name, label) => `<div><span>${label}</span><strong data-grn="${name}">0.00</strong></div>`;

  return `<div class="grn-sheet">
    ${panel('01', 'GRN &amp; Document Details', 'Document identification and purchase references', `<div class="grn-grid">
      <label><span>Site Name${star}</span><select name="location" data-required="true" data-grn-site><option value=""${place ? '' : ' selected'}>Select site</option>${siteOptions.map(name => `<option${name === place ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>
      <label><span>Document Type${star}</span><select name="docType" data-required="true"><option value=""${d.docType ? '' : ' selected'}>Select type</option>${[...new Set(['Purchase', 'Other', ...(d.docType ? [d.docType] : [])])].map(kind => `<option${kind === d.docType ? ' selected' : ''}>${esc(kind)}</option>`).join('')}</select></label>
      <label><span>GRN Date${star}</span><input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}"></label>
      <label><span>Material In No.</span><select name="materialIn" data-grn-material-in><option value=""${chosenIn ? '' : ' selected'}>Select Material In No.</option>${
        materialIns.map(row => `<option value="${esc(row.id)}" data-site="${esc(row.site)}"${row.id === d.materialIn ? ' selected' : ''}${place && row.site !== place ? ' hidden disabled' : ''}>${esc(inLabel(row))}</option>`).join('')}</select></label>
      ${select('po', 'Purchase Order No.', 'Select PO No.', { choices: linked('po') })}</div>`)}
    ${panel('02', 'Supplier &amp; Vehicle Details', 'Supplier, tanker and unloading information', `<div class="grn-grid">
      ${select('supplier', 'Party Name', 'Select party / vendor', { required: true })}${select('transporter', 'Transporter Name', 'Select transporter', { required: true })}
      ${input('vehicleNo', 'Vehicle No.', 'e.g. MH34BZ4428', { required: true, attrs: 'maxlength="13" autocomplete="off" autocapitalize="characters"' })}
      ${input('driverName', 'Driver Name', 'Driver name', { required: true, attrs: 'maxlength="120" autocomplete="off"' })}
      ${input('lrNo', 'LR No.', 'LR number', { required: true, attrs: 'maxlength="100" autocomplete="off"' })}${input('lrDate', 'LR Date', '', { required: true, type: 'date' })}
      ${select('freightType', 'Freight Type', 'Select')}${input('freightContract', 'Freight Contract', 'Freight contract', { attrs: 'maxlength="100" autocomplete="off"' })}
      ${input('freightRate', 'Freight Rate', '0.00', { type: 'number' })}
      <div class="grn-field"><span>Freight Include in Bill</span><label class="grn-check"><input type="checkbox" data-grn-freight-bill${d.freightInBill === 'Yes' ? ' checked' : ''}>Include in bill</label><input type="hidden" name="freightInBill" value="${d.freightInBill === 'Yes' ? 'Yes' : ''}"></div>
      ${select('unloadedBy', 'Unloaded By', 'Select')}${input('unloader', 'Unloader', 'Unloader name', { attrs: 'maxlength="120" autocomplete="off"' })}</div>`)}
    ${panel('03', 'Invoice &amp; Reference Details', 'Single invoice reference to avoid duplicate entries', `<div class="grn-grid grn-g4">
      <label><span>Reference Document Type${star}</span><select name="refDocType" data-required="true"><option value=""${d.refDocType ? '' : ' selected'}>Select type</option>${[...new Set(['Bill', 'Purchase Order', ...(d.refDocType ? [d.refDocType] : [])])].map(kind => `<option${kind === d.refDocType ? ' selected' : ''}>${esc(kind)}</option>`).join('')}</select></label>
      ${input('refDocNo', 'Invoice / Reference Document No.', 'Invoice / reference no.', { required: true, attrs: 'maxlength="100" autocomplete="off"' })}
      ${input('refDocDate', 'Invoice / Reference Date', '', { required: true, type: 'date' })}${input('refAmount', 'Invoice / Reference Amount (₹)', '0.00', { required: true, type: 'number' })}
      ${input('freightEntryNo', 'Freight Entry No.', 'Freight entry no.', { attrs: 'maxlength="60" autocomplete="off"' })}${input('freightVoucherNo', 'Freight Voucher No.', 'Freight voucher no.', { attrs: 'maxlength="60" autocomplete="off"' })}
      ${select('otherSubstance', 'Other Substance', 'Select', { required: true })}</div>`)}
    ${panel('04', 'Inspection &amp; Measurement Details', 'Density, temperature and unloading checks', `<div class="grn-matrix">
      <span></span><span class="grn-mh">Date${star}</span><span class="grn-mh">Time${star}</span><span class="grn-mh">Density${star}</span><span class="grn-mh">Temperature (°C)${star}</span><span class="grn-mh">Dip Time${star}</span>
      <div class="grn-rl">Loading<small>At supplier depot</small></div>${plain('loadingDate', 'date', 'Loading date')}${plain('loadingTime', 'time', 'Loading time')}
      ${plain('loadingDensity', 'number', 'Loading density', 'min="0" step="0.001" inputmode="decimal" placeholder="0.000"')}${plain('loadingTemperature', 'number', 'Loading temperature', 'min="0" step="0.1" inputmode="decimal" placeholder="0.0"')}<div class="grn-na">—</div>
      <div class="grn-rl">Receiving<small>Unloading at site</small></div>${plain('receiveDate', 'date', 'Receiving date')}${plain('receiveTime', 'time', 'Receiving time')}
      ${plain('unloadingDensity', 'number', 'Receiving density', 'min="0" step="0.001" inputmode="decimal" placeholder="0.000"')}${plain('unloadingTemperature', 'number', 'Receiving temperature', 'min="0" step="0.1" inputmode="decimal" placeholder="0.0"')}${plain('dipTime', 'time', 'Dip time')}</div>`)}
    ${panel('05', 'Diesel Compartment Details', 'Diesel quantity is calculated from compartment entries', `<div class="grn-totals"><div><span>Material</span><strong>Diesel</strong></div>
      ${total('totalLoading', 'Total Loading Qty (LTR)')}${total('totalReceived', 'Total Received Qty (LTR)')}${total('totalShortage', 'Total Shortage (LTR)')}${total('totalMM', 'Total Shortage (MM)')}
      <div><span>Final Diesel Qty Received</span><strong><b data-grn="finalDieselQty">0.00</b> LTR</strong></div></div>
      <div class="grn-table"><table data-grn-rows="compartments"><thead><tr><th>#</th><th>Compartment</th><th class="n">Loading Qty (LTR)${star}</th><th class="n">Received Qty (LTR)${star}</th><th>Dip Level${star}</th>
        <th class="n">Shortage (MM)</th><th class="n">Shortage (LTR)</th><th>Remark</th><th></th></tr></thead>
      <tbody>${(tanks.length ? tanks : Array.from({ length: 6 }, () => ({}))).map(tankRow).join('')}</tbody>
      <tfoot><tr><td></td><td>Total</td><td class="n" data-grn="loadingTotal">0.00</td><td class="n" data-grn="receivedTotal">0.00</td><td>—</td><td class="n" data-grn="mmTotal">0.00</td><td class="n" data-grn="ltrTotal">0.00</td><td colspan="2"></td></tr></tfoot>
      </table><template>${tankRow()}</template></div>
      <input type="hidden" name="compartments" value="${esc(JSON.stringify(tanks))}">`, '<button type="button" class="grn-btn" data-add-row="compartments">＋ Add Compartment</button>')}
    ${panel('06', 'Material Details', 'Received quantity is taken from the compartment total', `<div class="grn-table"><table data-grn-rows="materials"><thead><tr><th>#</th><th>Material Name${star}</th><th class="n">Diesel Invoice Qty (L)${star}</th>
      <th class="n">Diesel Received Qty (L)${star}</th><th>Discrepancy Type</th><th class="n">Diesel Rate (₹/L)${star}</th><th class="n">Amount (₹)</th><th></th></tr></thead>
      <tbody>${(materials.length ? materials : [{}]).map(materialRow).join('')}</tbody>
      <tfoot><tr><td></td><td>Total</td><td class="n" data-grn="invoiceTotal">0.00</td><td class="n" data-grn="totalQty">0.00</td><td></td><td></td><td class="n" data-grn="totalAmount">0.00</td><td></td></tr></tfoot>
      </table><template>${materialRow()}</template></div>
      <input type="hidden" name="materials" value="${esc(JSON.stringify(materials))}">`, '<button type="button" class="grn-btn" data-add-row="materials">＋ Add Material</button>')}
    <div class="grn-two">
    ${panel('07', 'Storage Allocation', 'Where the received diesel is stored', `<div class="grn-table"><table data-grn-rows="storage"><thead><tr><th>#</th><th>Storage Location${star}</th><th class="n">Diesel Qty (L)${star}</th><th></th></tr></thead>
      <tbody>${(allocations.length ? allocations : [{}]).map(storageRow).join('')}</tbody></table><template>${storageRow()}</template></div>
      <div class="grn-tbl-foot"><button type="button" class="grn-btn" data-add-row="storage">＋ Add Allocation</button>
        <output class="grn-alloc">Allocated <b data-grn="allocatedQty">0.00</b> of <b data-grn="allocNeed">0.00</b> L <span class="grn-st" data-grn-status></span></output></div>
      <input type="hidden" name="storage" value="${esc(JSON.stringify(allocations))}">`)}
    ${panel('08', 'Attachments', 'PDF, JPG, PNG · up to 5 MB each', `<div class="grn-drops">${file('unloadingSlip', 'Unloading Slip')}${file('invoiceFile', 'Invoice')}</div>`)}
    </div><p class="grn-hint">Fields marked ${star} are required</p></div>`;
}
