// The Inter Unit Transfer (E19) and Internal Transfer (E20) forms.
import { freightChoices } from './freight-modes.mjs';
import { review } from './review-masters.mjs';
import { entrySiteDirectory } from './entry-sites.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { entryDayMin, businessDay } from './entry-rules.mjs';
import { grnStorages } from './grn-fields.mjs';
import { lotsAt, available } from './transfer-stock.mjs';
import { mayDispatchTransfer, mayReceiveTransfer, vehicleTypes, receiptReasons, chargedTo, transitTolerancePercent } from './site-transfer.mjs';
import { siteGst, transferGstProblem } from './transfer-gst.mjs';
import { documentTypeOptions } from './document-types.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const star = '<b class="req" aria-hidden="true">*</b>';
const fmt = (value, digits = 2) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const dmy = value => /^\d{4}-\d{2}-\d{2}/.test(value ?? '') ? value.slice(0, 10).split('-').reverse().join('-') : '—';
const rowsOf = value => { if (Array.isArray(value)) return value; try { const rows = JSON.parse(value || '[]'); return Array.isArray(rows) ? rows : []; } catch { return []; } };
const choices = (list, chosen, first) => (first === undefined ? '' : `<option value="">${esc(first)}</option>`)
  + [...new Set([...list, ...(chosen && !list.includes(chosen) ? [chosen] : [])])].map(value => `<option${value === chosen ? ' selected' : ''}>${esc(value)}</option>`).join('');
// Site options carrying the GST No. of their office, so To Site can offer only sites of From Site's GST No.
const siteChoices = (list, chosen, first) => choices(list, chosen, first).replace(/<option(?: selected)?>([^<]*)<\/option>/g, (whole, name) => {
  const { office, gst } = siteGst(name.replace(/&amp;/g, '&'));
  return whole.replace('<option', `<option data-gst="${esc(gst)}" data-office="${esc(office)}"`);
});
const field = (label, control, required = false, extra = '') => `<div class="tr-field"${extra}><label><span>${label}${required ? star : ''}</span>${control}</label></div>`;
const shown = (label, value) => `<div class="tr-field"><span class="tr-lbl">${label}</span><div class="tr-ro">${esc(value ?? '') || '—'}</div></div>`;
const panel = (title, body, sub = '') => `<section class="tr-panel"><div class="tr-panel-head"><h2>${title}</h2>${sub ? `<span class="tr-sub">${sub}</span>` : ''}</div><div class="tr-panel-body">${body}</div></section>`;
export const siteNames = actor => entrySiteDirectory(actor).map(row => row.name);
// Names of the Employee Master's people, by their site.
const crewOf = actor => {
  const crew = {};
  for (const person of actor.siteEmployees ?? []) if (person?.name && person?.site) (crew[person.site] ??= []).push(person.name);
  for (const names of Object.values(crew)) names.sort((a, b) => a.localeCompare(b));
  return crew;
};
// A person is chosen from the Employee Master when it lists people, and typed otherwise.
const person = (name, value, crew, attrs = '') => Object.keys(crew).length
  ? `<select name="${name}" ${attrs}>${choices([], value, 'Select employee')}</select>`
  : `<input name="${name}" value="${esc(value ?? '')}" placeholder="Employee name" maxlength="200" ${attrs}>`;
const lotTable = (lots, empty) => {
  const quantity = lots.reduce((sum, lot) => sum + lot.take, 0), value = lots.reduce((sum, lot) => sum + lot.take * lot.rate, 0);
  return `<div class="tr-table"><table><thead><tr><th>Material Ref.</th><th>GRN Date</th><th class="n">Diesel Qty (L)</th><th class="n">Rate (₹/L)</th><th class="n">Value (₹)</th></tr></thead>
    <tbody data-tr-lots>${lots.length ? lots.map(lot => `<tr><td>${esc(lot.ref)}</td><td>${dmy(lot.date)}</td><td class="n"><b>${fmt(lot.take)}</b></td><td class="n">${fmt(lot.rate)}</td><td class="n">${fmt(lot.take * lot.rate)}</td></tr>`).join('') : `<tr class="empty"><td colspan="5">${empty}</td></tr>`}</tbody>
    <tfoot><tr><td colspan="2">Total</td><td class="n" data-tr-lot-qty>${fmt(quantity)}</td><td class="n" data-tr-lot-rate>${fmt(quantity ? value / quantity : 0)}</td><td class="n" data-tr-lot-value>${fmt(value)}</td></tr></tfoot></table></div>`;
};
// Storage locations of a site with the stock lots in each, for the page's own arithmetic.
export const stores = (stock, site) => grnStorages(site).map(place => ({ code: place.code, name: place.name && place.name !== place.code ? place.code + ' · ' + place.name : place.code, lots: lotsAt(stock, site, place.code) }));
const heading = (mark, title) => `<div class="order-heading tr-heading"><span class="tr-mark" aria-hidden="true">${mark}</span>
    <div><p class="tr-eyebrow">Diesel Department · Stock Storage Management</p><h1>${title}</h1></div></div>`;

export function siteTransferHeading(doc) {
  // The numbers, dates and maker show in the document strip beside this heading, as on every form.
  return heading('IUT', 'Inter Unit Transfer');
}
export function internalTransferHeading(doc) {
  return heading('IT', 'Internal Transfer');
}

// The buttons a person may press on a transfer now, for the bar at the bottom of the page.
export function transferButtons(actor, doc, editable) {
  const button = (value, label, kind = 'primary', extra = '') => `<button class="${kind}" type="submit" value="${value}"${extra}>${label}</button>`;
  if (editable && doc.type === 'E25') return button('Submit', 'Save');
  if (editable) return button('Save draft', 'Save as Draft', 'secondary', ' formnovalidate') + button('Submit', doc.type === 'E19' ? 'Send Request' : doc.type === 'E22' ? 'Save Journal' : 'Post Transfer');
  if (doc.type !== 'E19') return '';
  if (doc.status === 'Requested' && mayDispatchTransfer(actor, doc) && transferGstProblem(doc.data.fromSite, doc.data.toSite)) return button('Reject request', 'Reject Request', 'secondary tr-danger');
  if (doc.status === 'Requested' && mayDispatchTransfer(actor, doc)) return button('Reject request', 'Reject Request', 'secondary tr-danger', ' data-tr-reject hidden') + button('Dispatch transfer', 'Approve &amp; Dispatch', 'primary', ' data-tr-approve');
  if (doc.status === 'In transit' && mayReceiveTransfer(actor, doc)) return button('Post receipt', 'Post Receipt');
  return '';
}

export function siteTransferFields(actor, doc, meta, rows, { editable = false } = {}) {
  const d = doc.data, sent = doc.result?.dispatch, got = doc.result?.receipt, status = doc.status, rejected = status === 'Rejected';
  const stage = !doc.rev || ['Draft', 'Returned'].includes(status) ? 1 : status === 'Requested' || rejected ? 2 : status === 'In transit' ? 3 : 4;
  const stock = actor.transferStock ?? {}, crew = crewOf(actor), today = actor.businessDay ?? businessDay(), names = siteNames(actor);
  // From Site asks for the diesel and receives it; To Site is asked, and gives it from its own stock.
  const giver = d.toSite, receiver = d.fromSite, listed = actor.approverLogins?.(giver) ?? [];
  const mayDispatch = status === 'Requested' && mayDispatchTransfer(actor, doc), mayReceive = status === 'In transit' && mayReceiveTransfer(actor, doc);
  const lock = !editable ? ' disabled' : '';
  const step = (n, title, small) => `<button class="tr-step${Math.min(stage, 3) === n ? ' on' : ''}${n < stage && !(rejected && n === 3) ? ' done' : ''}${n === stage ? ' ready' : ''}" data-tr-step="${n}" type="button"${n > stage || (rejected && n === 3) ? ' disabled' : ''}><span class="dot">${n}</span><span><b>${title}</b><small>${esc(small)}</small></span></button>`;
  const tracker = `<nav class="tr-track" aria-label="Transfer steps">${step(1, 'Request', stage > 1 ? 'Sent · ' + (d.requestedBy ?? '') : 'From Site · fill & send')}
    ${step(2, 'Approve &amp; Dispatch', rejected ? 'Rejected · request closed' : sent ? 'Dispatched · ' + fmt(sent.qty, 0) + ' L · ' + sent.vehicleNo : stage === 2 ? giver + ' · awaiting approval' : 'To Site · waiting for request')}
    ${step(3, 'Receive', got ? 'Received · ' + fmt(got.qty) + ' L' : stage === 3 ? 'Bowser in transit · receive at ' + receiver : 'From Site · receive the bowser')}</nav>`;
  const tile = (label, value, cls = '') => `<div${cls ? ` class="${cls}"` : ''}><span>${label}</span><strong>${esc(value)}</strong></div>`;
  const strip = `<div class="tr-strip">${tile('Route', (giver || '—') + ' → ' + (receiver || '—'), 'route')}${tile('Requested (L)', stage > 1 ? fmt(d.litres, 0) : '—')}
    ${tile('Approved / Dispatched (L)', rejected ? 'Rejected' : sent ? fmt(sent.qty, 0) : '—')}${tile('Received (L)', got ? fmt(got.qty) : '—')}
    ${tile('Difference (L)', got ? (got.difference > 0 ? '+' : '') + fmt(got.difference) : '—')}${tile('Transfer Value (₹)', sent && !rejected ? fmt(sent.value) : '—')}</div>`;

  const request = panel('Transfer Request', `<div class="tr-grid">
      ${field('Request Date', `<input name="day" type="date" required min="${entryDayMin(today, doc)}" max="${today}" value="${esc(doc.day)}"${lock}>`, true)}
      ${field('Document Type', `<select name="documentType" required data-smart data-smart-placeholder="Type or pick the document type"${lock}>${documentTypeOptions('E19', d.documentType)}</select>`, true)}
      ${field('Requested Site', `<select name="fromSite" required data-tr-from${lock}>${siteChoices(names, d.fromSite, 'Select site')}</select>`, true)}
      ${field('Receiving Site', `<select name="toSite" required data-tr-to${lock}>${siteChoices(names, d.toSite, 'Select site')}</select>`, true)}
      ${field('Item', `<select name="item" required${lock}>${choices([review.item], d.item ?? review.item)}</select>`, true)}
      ${field('Qty Requested (L)', `<input name="litres" type="number" required min="1" step="1" placeholder="0" value="${esc(d.litres ?? '')}"${lock}>`, true)}
      ${field('Requested By', person('requestedBy', d.requestedBy, crew, 'required data-tr-crew="from"' + lock), true)}
      ${field('Dispatch Category', `<select name="dispatchCategory"${lock}>${choices(['GST Intra State', 'GST Inter State'], d.dispatchCategory ?? 'GST Intra State')}</select>`)}
      ${field('Supply Nature', `<select name="supplyNature"${lock}>${choices(['Non-GST supplies'], d.supplyNature ?? 'Non-GST supplies')}</select>`)}
    </div>`);

  let dispatch;
  // A request between two GST numbers (saved before the rule) cannot be dispatched: it offers only Reject, with the reason.
  const gstBlock = status === 'Requested' ? transferGstProblem(receiver, giver) : undefined;
  if (mayDispatch && gstBlock) {
    dispatch = panel('Approve &amp; Dispatch', `<p class="tr-notice tr-gst-block"><b>This request cannot be approved.</b> ${esc(gstBlock)} Reject it below; nothing is dispatched and no stock or voucher is booked.</p>
      <div class="tr-grid g3">${field('Reject Reason', `<input name="rejectReason" required maxlength="2000" value="Different GST No.: ${esc(receiver)} (${esc(siteGst(receiver).gst || 'no GST No.')}) and ${esc(giver)} (${esc(siteGst(giver).gst || 'no GST No.')})">`, true, ' style="grid-column:1/-1"')}</div>`);
  } else if (mayDispatch) {
    const places = stores(stock, giver);
    dispatch = panel('Approve &amp; Dispatch', `<div class="tr-split"><div class="tr-grid g3">
        <div class="tr-field"><span class="tr-lbl">Decision${star}</span><div class="tr-decide"><label><input type="radio" data-tr-decision value="approve" checked>Approve</label><label class="rj"><input type="radio" data-tr-decision value="reject">Reject</label></div></div>
        ${field('Approved Qty (L)', `<input name="approvedQty" type="number" min="1" step="1" value="${esc(d.litres)}" data-tr-approved>`, true, ' data-tr-when="approve"')}
        ${field('Reject Reason', '<input name="rejectReason" placeholder="Why the request is rejected" maxlength="2000">', true, ' data-tr-when="reject" hidden')}
        ${field('Dispatch Date', `<input name="dispatchDate" type="date" min="${esc(doc.day)}" max="${today}" value="${today}">`, true, ' data-tr-when="approve"')}
        ${field('Employee', person('dispatchEmployee', '', crew, 'data-tr-crew="to"'), true, ' data-tr-when="approve"')}
        ${field('Vehicle Type', `<select name="vehicleType">${choices(vehicleTypes, vehicleTypes[0])}</select>`, true, ' data-tr-when="approve"')}
        ${field('Vehicle No.', '<input name="vehicleNo" placeholder="e.g. T04" maxlength="40">', true, ' data-tr-when="approve"')}
        ${field('Driver Name', '<input name="driverName" placeholder="Optional" maxlength="200">', false, ' data-tr-when="approve"')}
        ${field('Loading Date &amp; Time', '<input name="loadingAt" type="datetime-local" data-tr-now>', true, ' data-tr-when="approve"')}
        ${field('Storage Location', `<select name="dispatchStorage" data-tr-store>${places.length === 1 ? '' : '<option value="">Select storage location</option>'}${places.map(place => `<option value="${esc(place.code)}">${esc(place.name)} · ${fmt(available(place.lots))} L</option>`).join('')}</select>`, true, ' data-tr-when="approve"')}
      </div><div class="tr-lotbox" data-tr-when="approve" data-tr-stores="${esc(JSON.stringify(places))}"><div class="tr-lbl">Stock taken</div>${lotTable([], 'Select a storage location')}<p class="tr-note" data-tr-stock-note></p></div></div>`);
  } else if (sent?.decision === 'approve') {
    dispatch = panel('Approve &amp; Dispatch', `<div class="tr-split"><div class="tr-grid g3">${shown('Decision', 'Approved')}${shown('Approved Qty (L)', fmt(sent.qty, 0))}${shown('Dispatch Date', dmy(sent.date))}
        ${shown('Employee', sent.employee)}${shown('Vehicle Type', sent.vehicleType)}${shown('Vehicle No.', sent.vehicleNo)}${shown('Driver Name', sent.driver)}${shown('Loading Date &amp; Time', dmy(sent.loadingAt) + ' ' + sent.loadingAt.slice(11, 16))}${shown('Storage Location', sent.storage)}
      </div><div class="tr-lotbox"><div class="tr-lbl">Stock taken</div>${lotTable(sent.lots, 'No stock taken')}</div></div>`);
  } else if (rejected) {
    dispatch = panel('Approve &amp; Dispatch', `<div class="tr-grid g3">${shown('Decision', 'Rejected')}${shown('Reject Reason', sent?.reason)}${shown('Rejected By', sent?.by)}</div>`);
  } else {
    dispatch = panel('Approve &amp; Dispatch', `<p class="tr-notice">${status === 'Requested' ? 'This request is waiting for <b>' + esc(giver) + '</b>, the site that gives the diesel, to approve and dispatch it. ' + (listed.length ? 'Only the people on the Inter Unit Transfer approver list for ' + esc(giver) + ' can open the dispatch boxes, and you are not on it.' : 'You are working at ' + esc(actor.site) + ', so the dispatch boxes are not open to you.') : 'The request has not been sent yet.'}</p>`);
  }

  let receive = '';
  if (sent?.decision === 'approve') {
    const carry = `<p class="tr-notice"><b>From dispatch:</b> ${fmt(sent.qty, 0)} L from ${esc(giver)} (${esc(sent.storage)}) · Vehicle <b>${esc(sent.vehicleNo)}</b> ${sent.driver ? '· Driver ' + esc(sent.driver) + ' ' : ''}· Loaded ${dmy(sent.loadingAt)} ${esc(sent.loadingAt.slice(11, 16))}</p>`;
    if (mayReceive) {
      const places = stores(stock, receiver), option = `<option value="">Select storage location</option>${places.map(place => `<option value="${esc(place.code)}">${esc(place.name)}</option>`).join('')}`;
      const row = `<tr><td class="idx"></td><td><select data-tr-alloc-store>${option}</select></td><td><input data-tr-alloc-qty type="number" min="0" step="0.01" placeholder="0.00"></td><td class="del"><button type="button" data-tr-del aria-label="Delete this row">×</button></td></tr>`;
      const drop = (name, label, required = false) => `<label class="tr-drop"><span class="dt">${label}${required ? star : ''}</span><input name="${name}" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"${required ? ' required data-required="true"' : ''}></label>`;
      receive = carry + panel('Receive', `<div class="tr-grid">${field('Arrival Date &amp; Time', '<input name="arrivalAt" type="datetime-local" data-tr-now>', true)}</div>
        <div class="tr-table" data-tr-receive data-dispatched="${sent.qty}" data-rate="${sent.rate}" data-value="${sent.value ?? ""}" data-lots="${esc(JSON.stringify(sent.lots ?? []))}" data-tolerance="${transitTolerancePercent}"><table><thead><tr><th class="idx">#</th><th>Material Name</th><th class="n">Dispatched Qty (L)</th><th class="n">Received Qty (L)${star}</th><th>Discrepancy Type</th><th class="n">Diesel Rate (₹/L)</th><th class="n">Amount (₹)</th></tr></thead>
          <tbody><tr><td class="idx">1</td><td>${esc(d.item)}</td><td class="n">${fmt(sent.qty)}</td><td><input name="receivedQty" type="number" min="0" step="0.01" placeholder="0.00" data-tr-received></td><td><span class="tr-tag none" data-tr-tag>—</span></td><td class="n">${fmt(sent.rate)}</td><td class="n"><b data-tr-amount>0.00</b></td></tr></tbody></table></div>
        <div class="tr-grid tr-reason" data-tr-reason hidden>${field('Reason Code', `<select name="receiptReason">${choices(receiptReasons, '', 'Select reason')}</select>`, true)}
          ${field('Shortage Charged To', `<select name="chargedTo">${choices(chargedTo, '', 'Select')}</select>`)}<div class="tr-field"><span class="tr-lbl">Difference Value (₹)</span><div class="tr-ro n" data-tr-diff-value>0.00</div></div></div>`)
        + `<div class="tr-row2">${panel('Storage Allocation', `<div class="tr-table"><table><thead><tr><th class="idx">#</th><th>Storage Location${star}</th><th class="n">Qty (L)${star}</th><th class="del"></th></tr></thead><tbody data-tr-alloc>${row}</tbody></table><template data-tr-alloc-row>${row}</template></div>
          <div class="tr-foot"><button class="tr-btn" type="button" data-tr-add>＋ Add Location</button><span>Allocated <b data-tr-alloc-total>0.00</b> of <b data-tr-alloc-need>0.00</b> L <span class="tr-tag none" data-tr-alloc-tag>—</span></span></div><input type="hidden" name="allocations" value="[]">`)}
          ${panel('Attachments', `<div class="tr-drops">${drop('challanCopy', 'Transfer Challan Copy', true)}${drop('unloadingSlip', 'Unloading Slip')}</div>`, 'Transfer Challan Copy required · Unloading Slip optional · PDF, JPG, PNG · up to 5 MB')}</div>`;
    } else if (got) {
      const tag = Math.abs(got.difference) < 0.005 ? ['ok', 'No Discrepancy'] : got.difference < 0 ? [got.reason ? 'short' : 'ok', 'Shortage · ' + fmt(-got.difference) + ' L'] : [got.reason ? 'excess' : 'ok', 'Excess · ' + fmt(got.difference) + ' L'];
      const file = list => (list ?? []).map(item => `<a href="/entries/file/${esc(item.id)}">${esc(item.name)}</a>`).join(', ') || 'No file';
      receive = carry + panel('Receive', `<div class="tr-grid">${shown('Arrival Date &amp; Time', dmy(got.arrivalAt) + ' ' + got.arrivalAt.slice(11, 16))}${shown('Received By', got.by)}</div>
        <div class="tr-table"><table><thead><tr><th class="idx">#</th><th>Material Name</th><th class="n">Dispatched Qty (L)</th><th class="n">Received Qty (L)</th><th>Discrepancy Type</th><th class="n">Diesel Rate (₹/L)</th><th class="n">Amount (₹)</th></tr></thead>
          <tbody><tr><td class="idx">1</td><td>${esc(d.item)}</td><td class="n">${fmt(sent.qty)}</td><td class="n"><b>${fmt(got.qty)}</b></td><td><span class="tr-tag ${tag[0]}">${tag[1]}</span></td><td class="n">${fmt(sent.rate)}</td><td class="n"><b>${fmt(got.amount)}</b></td></tr></tbody></table></div>
        ${got.reason ? `<div class="tr-grid tr-reason">${shown('Reason Code', got.reason)}${shown('Shortage Charged To', got.chargedTo)}${shown('Difference Value (₹)', fmt(got.differenceValue))}</div>` : ''}`)
        + `<div class="tr-row2">${panel('Storage Allocation', `<div class="tr-table"><table><thead><tr><th class="idx">#</th><th>Storage Location</th><th class="n">Qty (L)</th></tr></thead><tbody>${got.allocations.map((row, index) => `<tr><td class="idx">${index + 1}</td><td>${esc(row.storage)}</td><td class="n">${fmt(row.litres)}</td></tr>`).join('') || '<tr class="empty"><td colspan="3">Nothing was received, so nothing was stored.</td></tr>'}</tbody></table></div>`)}
          ${panel('Attachments', `<div class="tr-grid">${`<div class="tr-field"><span class="tr-lbl">Transfer Challan Copy</span><div class="tr-ro">${file(got.challan)}</div></div><div class="tr-field"><span class="tr-lbl">Unloading Slip</span><div class="tr-ro">${file(got.slip)}</div></div>`}</div>`)}</div>`;
    } else {
      receive = carry + `<p class="tr-notice">The diesel is in transit. It is received by <b>${esc(receiver)}</b>, the site that asked for it. You are working at ${esc(actor.site)}, so the receipt boxes are not open to you.</p>`;
    }
  }
  const pane = (n, body) => `<section class="tr-pane${Math.min(stage, 3) === n ? ' on' : ''}" data-tr-pane="${n}">${body}</section>`;
  return `<div class="tr-sheet" data-tr-sheet data-crew="${esc(JSON.stringify(crew))}">${tracker}${strip}${pane(1, request)}${pane(2, dispatch)}${pane(3, receive || '<p class="tr-notice">Nothing has been dispatched yet.</p>')}</div>`;
}

export function internalTransferFields(actor, doc, meta, rows, { editable = false } = {}) {
  const d = doc.data, stock = actor.transferStock ?? {}, crew = crewOf(actor), today = actor.businessDay ?? businessDay(), names = siteNames(actor);
  const transfers = rowsOf(d.transfers), lock = editable ? '' : ' disabled';
  const all = Object.fromEntries([...new Set([...names, ...(d.place ? [d.place] : [])])].map(name => [name, stores(stock, name)]));
  const here = d.place ? all[d.place] ?? [] : [], label = code => here.find(place => place.code === code)?.name ?? code;
  const toRow = (row = {}) => `<tr><td class="idx"></td><td><select data-tr-to-store${lock}><option value="">Select bowser / tanker</option>${here.filter(place => place.code !== d.fromStorage).map(place => `<option value="${esc(place.code)}"${place.code === row.to ? ' selected' : ''}>${esc(place.name)}</option>`).join('')}${
    row.to && !here.some(place => place.code === row.to) ? `<option selected>${esc(row.to)}</option>` : ''}</select></td><td><input data-tr-to-qty type="number" min="0" step="0.01" placeholder="0.00" value="${esc(row.litres ?? '')}"${lock}></td><td class="del">${editable ? '<button type="button" data-tr-del aria-label="Delete this row">×</button>' : ''}</td></tr>`;
  const saved = doc.result?.lots ?? [];
  return `<div class="tr-sheet" data-tr-internal data-crew="${esc(JSON.stringify(crew))}" data-stores="${esc(JSON.stringify(all))}">${panel('Transfer Details', `<div class="tr-split"><div>
      <div class="tr-grid g3">
        ${field('Location', `<select name="place" required data-tr-place${lock}>${choices(names, d.place, 'Select location')}</select>`, true)}
        ${field('Transfer Posting Date', `<input name="day" type="date" required min="${entryDayMin(today, doc)}" max="${today}" value="${esc(doc.day)}"${lock}>`, true)}
        ${field('Item', `<select name="item" required${lock}>${choices([review.item], d.item ?? review.item)}</select>`, true)}
        ${field('From (Bowser / Tanker)', `<select name="fromStorage" required data-tr-from-store${lock}><option value="">Select bowser / tanker</option>${here.map(place => `<option value="${esc(place.code)}"${place.code === d.fromStorage ? ' selected' : ''}>${esc(place.name)}</option>`).join('')}${
          d.fromStorage && !here.some(place => place.code === d.fromStorage) ? `<option selected>${esc(d.fromStorage)}</option>` : ''}</select>`, true)}
        ${field('Transferred By', person('transferredBy', d.transferredBy, crew, 'required data-tr-crew="place"' + lock), true)}
        ${field('Remark', `<input name="remarks" placeholder="Optional" maxlength="2000" value="${esc(d.remarks ?? '')}"${lock}>`)}
      </div>
      <div class="tr-to"><div class="tr-lbl">Transfer To${star}</div>
        <div class="tr-table"><table><thead><tr><th class="idx">#</th><th>To (Bowser / Tanker)</th><th class="n tr-qty">Diesel Qty (L)</th><th class="del"></th></tr></thead>
          <tbody data-tr-to>${(transfers.length ? transfers : [{}]).map(toRow).join('')}</tbody><tfoot><tr><td></td><td>Total</td><td class="n" data-tr-to-total>${fmt(transfers.reduce((sum, row) => sum + Number(row.litres || 0), 0))}</td><td></td></tr></tfoot></table><template data-tr-to-row>${toRow()}</template></div>
        <div class="tr-foot">${editable ? '<button class="tr-btn" type="button" data-tr-add>＋ Add Row</button>' : '<span></span>'}${editable ? `<span>Available in <b data-tr-from-name>${esc(d.fromStorage ? label(d.fromStorage) : '—')}</b>: <b data-tr-available>${fmt(available(here.find(place => place.code === d.fromStorage)?.lots ?? []))}</b> L</span>` : ''}</div>
        <input type="hidden" name="transfers" value="${esc(JSON.stringify(transfers))}"${lock}></div>
    </div><div class="tr-lotbox"><div class="tr-lbl">Stock taken</div>${lotTable(editable ? [] : saved, 'Select From and enter qty')}<p class="tr-note" data-tr-stock-note></p></div></div>`)}</div>`;
}
