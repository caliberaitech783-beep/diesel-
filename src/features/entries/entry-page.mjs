import { treasuryRefusal, treasuryStep } from '../payment-advice/treasury-people.mjs';
import { orderPaymentSummary } from '../payment-advice/payment-references.mjs';
import { page, esc, option } from './entry-shell.mjs';
import { newEntryLink, indentEntryActions } from './entry-actions.mjs';
import { letterheadHtml } from './letterhead.mjs';
import { byId, entries } from './catalog.mjs';
import { bulkBar, mayBulkDelete } from './bulk-delete.mjs';
import { entryRole,roleKey,otherSite,review } from './review-masters.mjs';
import { businessDay, money, entryDayMin } from './entry-rules.mjs';
import { sourceChoices } from './entry-choices.mjs';
import { canChooseRole, pilotEntry } from './entry-access.mjs';
import { mayApproveEntry } from './approval-roles.mjs';
import { approvalCard } from './approval-inbox.mjs';
import { decisionForm } from '../indent-approval/approver-page.mjs';
import { paymentKind, grnKind } from '../indent-approval/approval-kinds.mjs';
import { orderKind } from '../indent-approval/approval-kinds.mjs';
import { waiting, waitingStates, filterRegister, registerFilters, traceEntries, isRegisterRecord } from './entry-register.mjs';
import { locations, locationName } from './site-locations.mjs';
import { entrySiteDirectory } from './entry-sites.mjs';
import { formSteps } from './phone-form-steps.mjs';
import { transferLabel } from './transfer-destination.mjs';
import { localReadingTime } from './entry-calendar.mjs';
import { mayViewEntry, mayViewEntryType } from './entry-visibility.mjs';
import { indentFields, indentReadDetails, indentHeading } from './indent-fields.mjs';
import { purchaseOrderFields, purchaseOrderHeading } from './purchase-order-fields.mjs';
import { dispatchFields, dispatchHeading, dispatchView } from './dispatch-fields.mjs';
import { materialInFields, materialInHeading, materialInView } from './material-in-fields.mjs';
import { grnFields, grnHeading } from './grn-fields.mjs';
import { supplierBillFields, supplierBillHeading } from './supplier-bill-fields.mjs';
import { debitNoteHeading, freightAdviceFields, freightAdviceHeading } from './freight-advice-fields.mjs';
import { isFreightAdvice } from './freight-advice.mjs';
import { voucherFields, voucherHeading } from './voucher-fields.mjs';
import { manualVoucherFields, manualVoucherHeading } from './manual-voucher-fields.mjs';
import { freightDebitNote, debitNoteMail } from './freight-debit-note.mjs';
import { debitNoteFields, debitNoteHeading as debitNoteFormHeading } from './debit-note-fields.mjs';
import { withDocStrip } from './doc-strip.mjs';
// The Inter Unit Transfer carries its challan and receive numbers beside its request number.
const stripOptions=d=>d.type==='E23'&&d.result?.voucher?{extra:[['Voucher No.',d.result.voucher.number,'Debit Note · Party Dr']]}:d.type==='E9'&&d.status==='Posted'&&(d.result?.voucher||d.result?.debitNote)?{extra:[...(d.result.voucher?[['Freight Voucher No.',d.result.voucher.number,'Journal · Transporter Cr']]:[]),...(d.result.debitNote?[['Debit Note No.',d.result.debitNote.number,'Journal · Shortage recovery']]:[])]}:d.type==='E7'&&d.result?.voucher?{extra:[['Purchase Voucher No.',d.result.voucher.number,'Journal · GR/IR']]}:d.type==='E11'&&(d.result?.voucher||d.result?.voucherNote)?{extra:[['Consumption Voucher No.',d.result.voucher?.number,d.result.voucher?'Consumption · Inventory Cr':d.result.voucherNote]]}:d.type==='E22'&&d.result?.voucher?{extra:[['Voucher No.',d.result.voucher.number,'Journal · Inventory / Consumption']]}:d.type==='E8'&&d.status==='Posted'&&(d.result?.voucher||d.result?.voucherNote)?{extra:[['Purchase Voucher No.',d.result.voucher?.number,d.result.voucher?'Journal · Supplier Cr':d.result.voucherNote],...(d.result.tdsVoucher?[['TDS Voucher No.',d.result.tdsVoucher.number,'Journal · TDS payable']]:[])]}:d.type==='E19'?{extra:[['Transfer Challan No.',d.result?.dispatch?.challanNo,d.result?.dispatch?.voucher?'Sale voucher '+d.result.dispatch.voucher.number:''],['Receive No.',d.result?.receipt?.receiveNo,d.result?.receipt?.voucher?'Journal voucher '+d.result.receipt.voucher.number:'']]}:{};
import { purchaseOrderView } from './purchase-order-view.mjs';
import { closedText, closedDetail } from './indent-close.mjs';
import { indentStatus, formatIndentNumber, formatIndentDate, indentFormData } from './indent-details.mjs';
import { statusTone, approvalTones } from './status-tone.mjs';
import { siteTransferFields, internalTransferFields, siteTransferHeading, internalTransferHeading, transferButtons } from './transfer-fields.mjs';
import { stockJournalFields, stockJournalHeading } from './stock-journal-fields.mjs';
import { paymentAdviceFields, paymentHeading } from '../payment-advice/payment-fields.mjs';
import { fuelIssueHeading, fuelIssuePage, fuelIssueView } from './fuel-issue-fields.mjs';
import { isFuelIssue } from './fuel-issue-masters.mjs';
import { chargeableFields, chargeableHeading } from './chargeable-issue-fields.mjs';
import { scheduleHeading, scheduleView } from './delivery-schedule-view.mjs';
import { dmy, isoDay, istDate, istDateTime } from '../date-format/date-format.mjs';

const recordPath=d=>'/entries/record/'+d.id;
// The link back to a module's list names the list: "All Purchase Orders", "All GRNs" …
const allNames={E1:'All Indents',E2:'All Purchase Orders',E3:'All Payment Advices',E4:'All Delivery / Diversion Schedules',E7:'All GRNs',E8:'All Purchase Bills',
  E9:'All Freight Bills',E23:'All Debit Notes',E11:'All Fuel Issues',E25:'All Chargeable Issues',E18:'All Material In Entries',E19:'All Inter Unit Transfers',E20:'All Internal Transfers',E21:'All Vouchers',E24:'All Manual Vouchers',E22:'All Stock Journals'};
export const allOf=meta=>allNames[meta.id]??'All '+meta.name+' entries';
function switchTo(role,site,path,label) {
  return `<form method="post" action="/workspace/role"><input type="hidden" name="role" value="${esc(role)}"><input type="hidden" name="site" value="${esc(site)}"><input type="hidden" name="returnTo" value="${esc(path)}"><button>${esc(label)}</button></form>`;
}
const formatDay = { format: istDate };
function traceLinks({truck, vehicle}) {
  return Object.entries({truck, vehicle}).filter(([, value]) => value).map(([key, value]) =>
    `<a href="/entries?${key}=${encodeURIComponent(value)}">${esc(value)}</a>`).join(' · ');
}
// An indent sent for approval shows the outcome and who decided, with a way back in to edit it.
function statusCell(r) {
  // A payment with no bill or purchase order stands out in every list.
  const onAccount=r.type==='E3'&&r.result?.onAccount?' <span class="status-pill waiting">On account</span>':'';
  if (r.closed) return `<span class="status-pill draft">Closed</span><small class="approval-detail">${esc(closedDetail(r))}</small>`;
  if (!r.approval) return `<span class="status-pill ${statusTone(r.status)}">${esc(indentStatus(r))}</span>${onAccount}`;
  return `<span class="status-pill ${approvalTones[r.approval.status]}">${esc(r.approval.label)}</span>
    <small class="approval-detail">${esc(r.approval.detail)}</small>${r.decide?` <a class="approval-edit" href="${recordPath(r)}#indent-decision">Approve / decline</a>`:''}${r.canEdit?` <a class="approval-edit" href="${recordPath(r)}">Edit</a>`:''}`;
}
// How far a posted purchase order is paid, from the payment advices against it.
function paymentCell(order, sources) {
  if (order.status !== 'Posted') return '—';
  const total = Number(order.result?.value) || 0, summary = orderPaymentSummary(order, sources, total);
  const [label, tone] = summary.paid >= total - 0.005 && total > 0 ? ['Paid', 'posted'] : summary.pending > 0 ? ['In advice', 'waiting']
    : summary.paid > 0 ? ['Part paid', 'waiting'] : ['Unpaid', 'draft'];
  return `<span class="status-pill ${tone}">${label}</span>${summary.paid > 0 && label !== 'Paid' ? `<small class="approval-detail">₹ ${figure(summary.paid)} paid</small>` : ''}`;
}
// Quantity and amount as saved on the entry, where it has them.
const quantityOf = r => [r.result?.accepted, r.result?.litres, r.data?.litres].find(value => typeof value === 'number');
const amountOf = r => [r.result?.value, r.result?.amount].find(value => typeof value === 'number');
const figure = value => typeof value === 'number' ? value.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '—';
// Vehicle No. of a record: its own, else the vehicle in the transporter details of the purchase order it comes from.
function vehicleNumbers(sources) {
  const byId = new Map(sources.map(row => [row.id, row]));
  const own = row => row?.data?.vehicleNo ?? row?.data?.vehicle ?? row?.result?.vehicle ?? row?.data?.truck;
  return row => {
    let at = row, seen = 0;
    while (at && seen++ < 4) {
      const plate = own(at);
      if (plate) return String(plate);
      at = byId.get(at.data?.po ?? at.result?.orderId ?? at.data?.gate ?? at.data?.grn);
    }
    return '';
  };
}
// Edit and Delete at the end of each row of a module's records: both open the document, Edit ready to change and save,
// Delete asking first whether to delete it.
const rowButtons = r => `<a class="row-action" href="${recordPath(r)}#edit">Edit</a><a class="row-action danger" href="${recordPath(r)}#delete">Delete</a>`;
function table(rows, sources = rows, transport = true, figures = false, listed = rows, sites = false, actions = false) {
  if (!rows.length) return '<p class="empty">No entries match this view.</p>';
  const trace = traceEntries(sources), vehicleOf = vehicleNumbers(sources);
  // A register of one entry type also shows quantity and amount, with a total of the records listed.
  // listed: the records drawn on this page. The total always covers every record that matches, drawn or not.
  const quantity = figures && rows.some(r => quantityOf(r) !== undefined), amount = figures && rows.some(r => amountOf(r) !== undefined);
  // A purchase order register says how far each order is paid: Unpaid, In advice, Part paid or Paid.
  const payments = figures && rows.every(r => r.type === 'E2');
  // A Delivery / Diversion Schedule register names the purchase order each schedule delivers, with a link to open it.
  const orders = figures && rows.every(r => r.type === 'E4');
  // A module's records open from the document number, so they have no Entry column; a purchase order has no vehicle.
  const entryCol = !figures; if (payments) transport = false; actions = actions || figures;
  const sum = pick => rows.filter(r => !['Draft', 'Returned'].includes(r.status)).reduce((total, r) => total + (pick(r) ?? 0), 0);
  const totals = quantity || amount ? `<tfoot><tr><th scope="row" colspan="${(transport ? 2 : 1) + (entryCol ? 1 : 0) + (sites ? 1 : 0) + (orders ? 1 : 0)}">Total · ${rows.length} record${rows.length === 1 ? '' : 's'} <small>drafts and returned entries not added</small></th>${quantity ? `<td class="number">${figure(sum(quantityOf))}</td>` : ''}${amount ? `<td class="number">${figure(sum(amountOf))}</td>` : ''}<td colspan="${(actions ? 3 : 2) + (payments ? 1 : 0)}"></td></tr></tfoot>` : '';
  return `<div class="scroll" role="region" aria-label="Entry records" tabindex="0"><table class="register-table"><thead><tr>${entryCol?'<th>Entry</th>':''}<th>Document</th>${orders?'<th>Purchase Order</th>':''}${sites?'<th>Site</th>':''}${transport?'<th>Vehicle No.</th>':''}${quantity?'<th class="number">Quantity (L)</th>':''}${amount?'<th class="number">Amount (₹)</th>':''}<th>Posting Date</th><th>Status</th>${payments?'<th>Payment</th>':''}${actions?'<th class="row-actions-head">Actions</th>':''}</tr></thead>${totals}<tbody>${listed.map(r=>
    `<tr data-record="${esc(r.id)}" data-kind="${esc(r.type)}" data-number="${esc(formatIndentNumber(r.number||'Draft'))}">${entryCol?`<td><a class="record-link" href="${recordPath(r)}"><span>${esc(byId[r.type].name)}</span></a></td>`:''}
    <td class="doc-number">${entryCol?esc(formatIndentNumber(r.number||'Draft')):`<a class="record-link" href="${recordPath(r)}" title="Open ${esc(byId[r.type].name)} ${esc(formatIndentNumber(r.number||'Draft'))}">${esc(formatIndentNumber(r.number||'Draft'))}</a>`}${Number(r.amendmentNo)>0&&!r.data?.amendOf?` <span class="po-amended-tag" title="Amended ${Number(r.amendmentNo)} time${Number(r.amendmentNo)===1?'':'s'}. Open the PO to see what changed.">A${Number(r.amendmentNo)}</span>`:''}${r.legacyNumbers?.length?`<small>Former: ${r.legacyNumbers.map(number=>esc(formatIndentNumber(number))).join(', ')}</small>`:''}</td>${orders?`<td class="doc-number">${r.data?.po?`<a href="/entries/record/${esc(r.data.po)}" title="Open the purchase order">${esc(r.result?.order||'Purchase order')}</a>`:'—'}</td>`:''}${sites?`<td>${esc(r.site)}</td>`:''}${transport?`<td>${esc(vehicleOf(r)) || traceLinks(trace(r)) || '—'}</td>`:''}${quantity?`<td class="number">${figure(quantityOf(r))}</td>`:''}${amount?`<td class="number">${figure(amountOf(r))}</td>`:''}<td><time datetime="${esc(r.day)}">${formatDay.format(new Date(r.day+'T00:00:00Z'))}</time></td><td>${statusCell(r)}</td>${payments?`<td>${paymentCell(r, sources)}</td>`:''}${actions?`<td class="row-actions">${r.type==='E4'?scheduleButtons:rowButtons(r)}</td>`:''}</tr>`).join('')}</tbody></table></div>`;
}
// Edit and Delete sit at the end of each Delivery / Diversion Schedule row, and at the foot of a saved schedule.
// Delete asks once in a small window over the page; that window also says why an edit or delete was refused.
const scheduleButtons='<button type="button" class="row-action" data-schedule-edit>Edit</button><button type="button" class="row-action danger" data-schedule-delete>Delete</button>';
const scheduleActions=`<dialog class="ds-actions" id="schedule-actions" aria-labelledby="schedule-actions-title">
    <div class="ds-actions-head"><strong id="schedule-actions-title">Delete Delivery / Diversion Schedule</strong><button type="button" data-schedule-close aria-label="Close">×</button></div>
    <p class="ds-actions-number" data-schedule-number></p>
    <div class="ds-actions-confirm" data-schedule-confirm><p><strong>Are you sure you want to delete the document?</strong> It is removed completely and cannot be brought back.</p>
      <div class="ds-actions-buttons"><button type="button" class="secondary" data-schedule-delete-no>No</button><button type="button" class="danger" data-schedule-delete-yes>Yes</button></div></div>
    <output data-schedule-message role="status"></output></dialog>`;
export function approvalsPage(actor, rows, type, notices = []) {
  const module=typeof type==='string'&&Object.hasOwn(byId,type)?byId[type]:null;
  const waiting = rows.filter(doc => doc.type!=='E1'&&(!module||doc.type===type)&&mayApproveEntry(doc, actor));
  // Inter Unit Transfers that need this person: a request to approve, diesel to receive, or a request of theirs that was rejected.
  const titles={approve:'Approve & dispatch',receive:'Receive',rejected:'Rejected'};
  // Each notice: what it is and its number on the left, the detail (who did what, and the reason) on the right.
  const transfers=!module&&notices.length?`<section class="transfer-notices"><h2>Inter Unit Transfers <small>${notices.length}</small></h2><ul>${notices.map(notice=>
    `<li class="${notice.kind}"><a href="/entries/record/${esc(notice.id)}"><strong>${esc(titles[notice.kind])} · ${esc(notice.number)}</strong><span>${esc(notice.text)}</span></a></li>`).join('')}</ul></section>`:'';
  return page(module?module.name+' · Approval':'My approvals', actor, 'approvals', '/entries/approvals'+(module?'?type='+type:''), transfers+(waiting.length
    ? `<p class="inbox-count">${waiting.length} waiting for you as ${esc(entryRole(actor))}</p><div class="approval-list">${waiting.map(doc => approvalCard(doc, rows)).join('')}</div>`
    : transfers?'':'<p class="empty">Nothing is waiting for your approval.</p>'));
}
export function alertsPage(actor, alerts) {
  const list = alerts.map(alert => `<li><strong>${esc(alert.label)}</strong> · ${esc(alert.detail)}
    ${alert.id ? `· <a href="/entries/record/${esc(alert.id)}">${esc(formatIndentNumber(alert.number || 'Open entry'))}</a>` : ''}
    ${alert.escalation ? `· Escalated to ${esc(alert.escalation)}` : ''}</li>`).join('');
  return page('My alerts', actor, 'alerts', '/entries/alerts', list ? `<section><ul>${list}</ul></section>` : '<p>No alerts for this role and site.</p>');
}
export function roleHomePage(actor, rows, alerts, today = {}) {
  const role = entryRole(actor);
  const tasks = entries.filter(entry => (entry.maker === role || (entry.id === 'E15' && role === 'Site Store'))
    && (actor.siteEntryTypes ? actor.siteEntryTypes.includes(entry.id) : !actor.assignments || pilotEntry(entry.id)));
  if (role === 'Bowser operator') tasks.sort((a, b) => Number(b.id === 'E11') - Number(a.id === 'E11'));
  const approvals = rows.filter(doc => doc.type!=='E1'&&mayApproveEntry(doc, actor)).length;
  const links = [
    ...tasks.filter(entry => entry.id !== 'E4').map(entry => [entry.name, '/entries/new/' + entry.id]),
    ['My approvals (' + approvals + ')', '/entries/approvals'],
    ['My alerts (' + alerts.length + ')', '/entries/alerts'],
  ];
  const day = actor.businessDay ?? businessDay();
  const todays = rows.filter(doc => doc.site === actor.site && doc.day === day);
  const litres = value => value === undefined || value === null ? '—' : Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 }) + ' L';
  const stock = today.stock;
  const tiles = [
    ['Shift', today.shift ?? 'No shift set', formatDay.format(new Date(day + 'T00:00:00Z'))],
    ['Stock now', stock ? litres(stock['Tank and bowser stock (L)']) : 'Not set up',
      stock ? (stock['Days of stock'] !== null && Number.isFinite(Number(stock['Days of stock'])) ? Number(stock['Days of stock']).toLocaleString('en-IN', { maximumFractionDigits: 1 }) + ' days of stock' : '')
        + (Number(stock['In transit (L)']) > 0 ? ' · ' + litres(stock['In transit (L)']) + ' in transit' : '') : 'Opening stock pending'],
    [esc(actor.site) + ' today', todays.length + (todays.length === 1 ? ' entry' : ' entries'),
      todays.filter(doc => doc.status === 'Posted').length + ' posted · ' + todays.filter(doc => doc.status === 'Awaiting approval').length + ' awaiting approval'],
  ];
  const [lead, ...rest] = approvals ? [links.at(-2), ...links.filter(link => link !== links.at(-2))] : links;
  return page('My work', actor, 'home', '/entries/home',
    `<div class="today">${tiles.map(([label, main, note]) => `<div><span>${label}</span><strong>${esc(main)}</strong>${note ? `<small>${esc(note)}</small>` : ''}</div>`).join('')}</div>
    <div class="phone-tasks">${lead ? `<a class="lead" href="${lead[1]}">${esc(lead[0])}</a>` : ''}${rest.map(([label, href]) => `<a href="${href}">${esc(label)}</a>`).join('')}</div>`);
}

// An empty register says why it is empty and what to do next: clear the filters, or make the first entry.
function emptyRegister(actor,meta,path,filtered) {
  const name=meta?.name??'entry';
  const [headline,next]=filtered
    ? ['No entries match this view.','Nothing matches the search, status, location or dates chosen. Clear the filters to see every record.']
    : ['No entries match this view.',meta?.maker?'No '+name+' has been saved yet. Press New entry to make the first one.':'No '+name+' has been made yet. It is made by Pulse when the step before it is done.'];
  const actions=filtered?`<a class="secondary" href="${esc(path)}?clear=1" data-clear-filters>Clear filters</a>`:meta?.maker&&meta.id!=='E1'?newEntryLink(actor,meta):'';
  return `<div class="empty empty-state"><p><strong>${esc(headline)}</strong><span>${esc(next)}</span></p>${actions?`<div class="empty-actions">${actions}</div>`:''}</div>`;
}
export function registerPage(actor,rows,type,query={},sources=rows) {
  rows=rows.filter(row=>isRegisterRecord(row,{status:typeof query.status==='string'?query.status:''}));
  const meta=byId[type], path=meta?'/entries/type/'+type:'/entries';
  const filters=registerFilters(query);
  const { q: text, status, from, to, truck, vehicle } = filters, location = [filters.location, filters.site].filter(Boolean).join(',');
  // All entries carries a tab for each kind of entry that has records; kind is the tab chosen.
  const matching=filterRegister(rows, type, filters,sources);
  const kind=!type&&byId[query.kind]&&matching.some(r=>r.type===query.kind)?query.kind:'';
  const relevant=kind?matching.filter(r=>r.type===kind):matching;
  const title = meta?.name ?? 'All entries';
  const heading = `<div class="register-heading"><div><p class="heading-meta">${meta ? esc(meta.group) : esc(actor.site)+' <span> / </span> '+formatDay.format(new Date((actor.businessDay??businessDay())+'T00:00:00Z'))}</p><h1>${esc(title)}</h1></div></div>`;
  // sites: the register was opened across sites, from a Dashboard card. The choice travels with every link on the page.
  const wide=typeof query.sites==='string'&&query.sites&&query.sites!==actor.site?query.sites:'';
  const exportQuery=new URLSearchParams({type:type??kind,...filters,...(wide?{sites:wide}:{})});
  // A long register opens with its newest 100 records so the page loads quickly; the rest are one click away.
  const limit=query.rows==='all'?Infinity:Math.min(5000,Math.max(100,Number.parseInt(query.rows,10)||100));
  const rowsLink=rows=>esc(path+'?'+new URLSearchParams({...Object.fromEntries(Object.entries(filters).filter(([,value])=>value)),...(wide?{sites:wide}:{}),...(kind?{kind}:{}),rows}));
  const tabLink=to=>esc(path+'?'+new URLSearchParams({...Object.fromEntries(Object.entries(filters).filter(([,value])=>value)),...(wide?{sites:wide}:{}),...(to?{kind:to}:{})}));
  const kinds=type?[]:entries.filter(entry=>matching.some(r=>r.type===entry.id));
  // One row of tabs, largest first; past seven, the rest sit under More (the tab in view always stays in the row).
  const sized=kinds.map(entry=>[entry,matching.filter(r=>r.type===entry.id).length]).sort((a,b)=>b[1]-a[1]);
  const inRow=sized.length>7?[...sized.slice(0,6),...sized.slice(6).filter(([entry])=>entry.id===kind)]:sized, under=sized.filter(item=>!inRow.includes(item));
  const tabOf=([entry,count])=>`<a href="${tabLink(entry.id)}"${kind===entry.id?' aria-current="page"':''}>${esc(entry.name)}<small>${count}</small></a>`;
  const tabs=kinds.length>1?`<nav class="entry-tabs" aria-label="Kinds of entry"><a href="${tabLink('')}"${kind?'':' aria-current="page"'}>All<small>${matching.length}</small></a>${inRow.map(tabOf).join('')}${under.length?`<details class="tab-more"><summary>More <small>${under.length}</small></summary><div>${under.map(tabOf).join('')}</div></details>`:''}</nav>`:'';
  const more=relevant.length>limit?`<p class="register-more">Showing ${limit} of ${relevant.length} records · <a href="${rowsLink(limit+100)}">Show 100 more</a> · <a href="${rowsLink('all')}">Show all</a></p>`:'';
  // The three cards count the tab in view. On the All tab each also says which kinds of entry those records are, so a
  // draft or a waiting approval can be found in one click. An indent waiting for its sanction counts as awaiting approval.
  const inState={Draft:r=>r.status==='Draft','Awaiting approval':r=>waitingStates.includes(r.status),Posted:r=>r.status==='Posted'};
  const scope=kind?rows.filter(r=>r.type===kind):rows;
  // The status a card's link filters by: every kind of waiting together.
  const stateFor=value=>value==='Awaiting approval'?waiting:value;
  const cardLink=(value,entry)=>esc('/entries?'+new URLSearchParams({status:stateFor(value,entry),...(entry?{kind:entry}:{})}));
  const cards=[['Draft','Drafts','draft'],['Awaiting approval','Awaiting approval','waiting'],['Posted','Posted','posted']];
  // Each card carries its total and, on the All tab, small chips for the kinds of entry in it (largest first); a long
  // list keeps its three largest in view and the rest behind "+ N more".
  const chipsOf=(value,label)=>{
    const tally=new Map(); for (const r of rows) if (inState[value](r)) tally.set(r.type,(tally.get(r.type)??0)+1);
    const found=entries.map(entry=>[entry,tally.get(entry.id)??0]).filter(([,count])=>count).sort((a,b)=>b[1]-a[1]);
    const chip=([entry,count])=>`<a href="${cardLink(value,entry.id)}">${esc(entry.name)} <b>${count}</b></a>`;
    const shown=found.length>4?found.slice(0,3):found, rest=found.length>4?found.slice(3):[];
    return `<p aria-label="${label} by entry">${shown.map(chip).join('')}${rest.length?`<details class="chip-more"><summary>+ ${rest.length} more</summary><span>${rest.map(chip).join('')}</span></details>`:''}</p>`;
  };
  const counts=`<div class="counts">${cards.map(([value,label,tone])=>
      `<div class="count-card ${tone}"${status===stateFor(value,kind)?' aria-current="true"':''}><a class="${tone}" href="${cardLink(value,kind)}" ${status===stateFor(value,kind)?'aria-current="true"':''}><span class="count-label">${label}${kind?' · '+esc(byId[kind].name):''}</span><strong>${scope.filter(inState[value]).length}</strong><i class="metric-symbol" aria-hidden="true"></i></a>${kind?'':chipsOf(value,label)}</div>`).join('')}</div>`;
  return page(title,actor,type,path,`${meta?`<div class="bar register-bar">
    ${meta.maker ? (type==='E1'?indentEntryActions(actor,meta):newEntryLink(actor,meta)+(type==='E3'?' <a class="secondary-link to-pay-link" href="/entries/payment-advice/to-pay">Advance POs &amp; bills to pay →</a>':''))
      : '<span>Generated after an accepted tank inspection or approved empty confirmation.</span>'}</div>`:''}
    ${!meta?counts:''}
    <section class="register-panel"><div class="panel-head"><h2>Records <small>${relevant.length}</small></h2><div class="actions">
    <details class="export-menu"><summary>Export</summary><div>
    <a class="export" href="${esc('/entries/export.xlsx?'+exportQuery)}">Excel (.xlsx)</a>
    <a class="export" href="${esc('/entries/export.pdf?'+exportQuery)}">PDF</a></div></details></div></div>
    ${tabs}<form class="filters"><label class="search-field"><span>Search</span><input type="search" name="q" value="${esc(text)}" placeholder="${type==='E1'?'Search indent number':'Search number, party or vehicle'}"></label><label><span>Status</span><select name="status">${(type==='E1'?['','Draft','Open','Close']:type==='E2'||!type?['','Draft','Awaiting approval','Posted']:['','Draft','Posted']).map(s=>option(s,s===waiting?'Waiting (all kinds)':type==='E1'?({'':'All',Draft:'Draft · not approved yet',Open:'Open · approved, no PO yet',Close:'Close · PO made or closed'}[s]):s||'All',s===status)).join('')}</select></label>
    <label><span>Location</span><select name="location" aria-label="Location" multiple data-ticks="All locations">${locationChoices(actor,location)}</select></label>
    <label>From <input name="from" type="date" value="${esc(from)}"></label><label>To <input name="to" type="date" value="${esc(to)}"></label>
    ${truck ? `<input type="hidden" name="truck" value="${esc(truck)}"><span>Truck · ${esc(truck)}</span>` : ''}
    ${vehicle ? `<input type="hidden" name="vehicle" value="${esc(vehicle)}"><span>Vehicle · ${esc(vehicle)}</span>` : ''}
    <button>Filter</button>${Object.values(filters).some(Boolean)?`<a href="${path}?clear=1" data-clear-filters>Clear filters</a>`:''}${wide?`<input type="hidden" name="sites" value="${esc(wide)}">`:''}${kind?`<input type="hidden" name="kind" value="${esc(kind)}">`:''}</form>${wide?`<p class="register-wide">Showing ${wide==='all'?'every site you can open':esc(wide)} · <a href="${esc(path+'?'+new URLSearchParams({sites:actor.site}))}">Show only ${esc(actor.site)}</a></p>`:''}${relevant.length?table(relevant,sources,(type??kind)!=='E1',Boolean(type??kind),relevant.slice(0,limit),Boolean(wide)||new Set(relevant.map(r=>r.site)).size>1,type==='E4'):emptyRegister(actor,meta,path,Object.values(filters).some(Boolean))}${more}</section>
    ${type==='E4'?scheduleActions:''}${relevant.length&&mayBulkDelete(actor.login)?bulkBar:''}
    ${!meta&&!actor.hosted&&!actor.siteEntryTypes?'<a class="legacy-link" href="/entries/indents">Open existing master-linked indent drafts <span aria-hidden="true">→</span></a>':''}`,heading);
}
function fieldControl(f,d,rows,actor) {
  const raw=d.data[f.key]??'',value=f.oldOptions?.get(raw)??raw,opts=f.type==='link'?sourceChoices(f,d,rows,actor)
    .map(r=>[r.id,formatIndentNumber(r.number)+' · '+byId[r.type].name]):f.options?.map(v=>[v,v]);
  // A saved choice that is no longer on offer (an order since fully received, say) still shows in its box.
  if (opts&&value&&!opts.some(([v])=>v===value)) { const source=rows.find(row=>row.id===value); opts.push([value,source?formatIndentNumber(source.number)+' · '+byId[source.type].name:String(value)]); }
  const label=esc(f.label);
  const fuelIssues = d.type==='E11' && actor.siteEntryTypes && ['vehicle','bowser'].includes(f.key)
    ? rows.filter(row=>row.type==='E11'&&row.status==='Posted'&&row.day<=d.day) : [];
  const required=f.optional?'':' data-required="true"';
  // A new entry opens with nothing chosen, even where a list offers one choice; a saved one keeps the single choice.
  const single=d.rev>0&&!value&&opts?.length===1;
  if (opts) return `<label>${label}<select name="${f.key}"${required}>${option('','Select…',!value&&!single)}${opts.map(([v,n])=>{
    const tag=f.optionTags?.get(v);
    const vehicle=f.vehicleDetails?.get(v);
    const reading=vehicle ? fuelIssues.find(row=>row.data.vehicle===v)?.data.reading??vehicle.firstReading : null;
    const meterEnd=f.key==='bowser' ? fuelIssues.find(row=>row.data.bowser===v)?.data.end : undefined;
    const context = vehicle ? ` data-capacity="${esc(vehicle.capacity)}" data-vehicle-type="${esc(vehicle.vehicleType)}"
      data-owner="${esc(vehicle.owner)}" data-cost-centre="${esc(vehicle.costCentre)}" data-last-reading="${esc(reading)}"` : '';
    const homeTank=f.homeTanks?.get(v);
    return `<option value="${esc(v)}"${tag?` data-tag="${esc(tag)}"`:''}${homeTank?` data-home-tank="${esc(homeTank)}"`:''}${context}${meterEnd===undefined?'':` data-last-end="${esc(meterEnd)}"`}${v===value || (single&&!f.optional)?' selected':''}>${esc(f.optionLabels?.get(v)??n)}</option>`;
  }).join('')}</select>${f.vehicleDetails ? '<output data-vehicle-info aria-live="polite"></output>' : ''}</label>`;
  if (f.type==='file') return `<label>${label}<input type="file" name="${f.key}" accept="image/png,image/jpeg,application/pdf" multiple data-saved="${esc(JSON.stringify(Array.isArray(value)?value:[]))}">${Array.isArray(value)?value.map(file=>esc(file.name)).join(', '):''}</label>
    ${f.key==='billPhoto' ? '<button type="button" id="read-invoice">Read invoice photo</button>' : ''}`;
  return `<label>${label}<input name="${f.key}" type="${f.type}"${required} ${f.type==='number'?`step="${f.step??'any'}"${f.min===undefined?'':` min="${f.min}"`}${f.max===undefined?'':` max="${f.max}"`}`:''} value="${esc(value)}">${d.type==='E11'&&actor.siteEntryTypes&&f.key==='end'
    ? '<output data-fuel-preview aria-live="polite"></output>' : ''}</label>`;
}
function display(value) {
  if (Array.isArray(value)) return value.map(display).join(', ');
  // A document kept on another (a GRN's voucher) shows as its number.
  if (value && typeof value==='object' && value.id && typeof value.number==='string') return esc(formatIndentNumber(value.number));
  if (value && typeof value==='object') return value.id&&value.name?`<a href="/entries/file/${esc(value.id)}">${esc(value.name)}</a>`:Object.entries(value).map(([k,v])=>esc(k)+' · '+display(v)).join(', ');
  return typeof value==='number'?esc(value.toLocaleString('en-IN',{maximumFractionDigits:6})):isoDay(value)?esc(dmy(value)):esc(formatIndentNumber(value??'—'));
}
function editableFields(meta, doc, rows, actor) {
  if (doc.type==='E1') return indentFields(actor,doc,meta,(fields,d)=>fields.map(field=>fieldControl(field,d,rows,actor)).join(''));
  if (doc.type==='E2') return purchaseOrderFields(actor,doc,meta,rows);
  if (doc.type==='E4') return dispatchFields(actor,doc,meta,rows);
  if (doc.type==='E7') return grnFields(actor,doc,meta,rows);
  if (doc.type==='E8') return supplierBillFields(actor,doc,meta,rows);
  if (doc.type==='E9'&&(!doc.rev||isFreightAdvice(doc))) return freightAdviceFields(actor,doc,meta,rows);
  // An older one-GRN debit note shows only the boxes of its own form.
  if (doc.type==='E9') meta={...meta,fields:meta.fields.filter(field=>['grn','bill','billDate'].includes(field.key))};
  if (doc.type==='E18') return materialInFields(actor,doc,meta,rows);
  if (doc.type==='E21') return voucherFields(actor,doc,rows);
  if (doc.type==='E23') return debitNoteFields(actor,doc,rows);
  if (doc.type==='E24') return manualVoucherFields(actor,doc,rows);
  const readingControl = actor.siteEntryTypes && ['E11','E15'].includes(doc.type)
    ? `<label>Reading time (IST)<input name="readingTime" type="datetime-local" value="${localReadingTime(doc.readingAt)}"></label>` : '';
  const dateControl = `<label>Posting Date<input name="day" type="date" min="${entryDayMin(actor.businessDay??businessDay(),doc)}" max="${actor.businessDay??businessDay()}" value="${doc.day}"></label>`+readingControl;
  const render = fields => fields.map(field=>fieldControl(field,doc,rows,actor)).join('');
  const steps = formSteps(meta);
  if (!steps) return `<div class="fields">${dateControl}${render(meta.fields)}</div>`;
  return steps.map(({title,fields},index) => `<fieldset class="entry-step" data-step><legend>${esc(title)}</legend>
    <div class="fields">${index===0 ? dateControl : ''}${render(fields)}</div></fieldset>`).join('')
    + '<div class="actions" id="phone-step-navigation" hidden><button type="button" data-step-back>Back</button><span aria-live="polite" data-step-count></span><button type="button" data-step-next>Next</button></div>';
}
// OTP approval: the person who saved the entry types the OTP each approver gave them, one box per approver.
function otpPanel(d) {
  const o=d.otp, until=o.expires?new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).format(new Date(o.expires)):'';
  const rows=o.approvers.map(person=>`<div class="otp-row${person.done?' done':''}"><span>${esc(person.name)}</span>${person.done
    ?`<b class="otp-done">✓ ${esc(person.how==='OTP'?'OTP given':'Approved in Diesel')}</b>`
    :`<input form="otp-form" data-otp-key="${esc(person.key)}" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" placeholder="6-digit OTP" aria-label="OTP from ${esc(person.name)}"${person.locked?' disabled title="Typed wrong 3 times: press Resend OTP"':''}>`}</div>`).join('');
  return `<section class="otp-panel" id="otp-approval" data-otp-record="${esc(d.id)}"><h2>Enter an OTP to approve</h2>
    <p>Each approver got this ${esc(byId[d.type]?.name??'entry')} and their own OTP on Telegram${until?`, valid till ${esc(until)}`:''}. Ask any one of them for it and type it below: one approver's OTP approves it, as does one approver approving in Diesel.</p>
    <div class="otp-rows">${rows}</div><div class="otp-actions"><button type="button" class="primary" data-otp-confirm>Confirm OTP</button><button type="button" class="secondary" data-otp-resend>Resend OTP</button></div>
    <output class="otp-message" aria-live="polite"></output></section>`;
}
// The Location list of a register: each location, then the sites under it that this person may open.
function locationChoices(actor,chosen) {
  const sites=[...new Map(entrySiteDirectory(actor).filter(row=>row.allowed!==false).map(row=>[row.name,row])).values()];
  return locations.map(place=>{
    const under=sites.filter(row=>locationName(row.site)===place.name||locationName(row.name)===place.name);
    const ticked=String(chosen??'').split(',');
    return `<optgroup label="${esc(place.name)}">${option(place.name,'All of '+place.name,ticked.includes(place.name))}${under.map(row=>option(row.name,row.name,ticked.includes(row.name))).join('')}</optgroup>`;
  }).join('');
}
// A purchase order's amendments (each approved one, with what changed), and on an amendment, the order it amends.
function poAmendments(d) {
  if (d.type!=='E2') return '';
  const rupees=v=>'₹ '+Number(v||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}), litres=v=>Number(v||0).toLocaleString('en-IN')+' L', when=v=>v?String(v).slice(0,10).replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3-$2-$1'):'';
  if (d.data?.amendOf) {
    if (!d.rev) return '';
    const a=d.result?.amendment??{}, applied=d.result?.appliedTo;
    return `<section class="po-amendments"><h2>Amendment ${esc(a.no??'')} of purchase order <a href="/entries/record/${esc(d.data.amendOf)}">${esc(a.number??'')}</a></h2>
      <p>${applied?'Approved and applied to the order.':'Awaiting approval. The order stays as it is until this amendment is approved.'}${a.reason?' Reason: '+esc(a.reason)+'.':''}</p>
      ${a.before?`<p>PO amount ${rupees(a.before.value)} → ${rupees(d.result.value)} · quantity ${litres(a.before.litres)} → ${litres(d.result.litres)}</p>`:''}</section>`;
  }
  const list=d.amendments??[];
  if (!list.length) return '';
  return `<section class="po-amendments"><h2>Amendments (${list.length})</h2><table><thead><tr><th>No.</th><th>Amendment</th><th>Approved</th><th>PO amount</th><th>Quantity</th><th>Reason</th></tr></thead><tbody>
    ${list.map(row=>`<tr><td>${esc(row.no)}</td><td><a href="/entries/record/${esc(row.amendment)}">${esc(row.number)}</a></td><td>${esc(when(row.at))}</td>
      <td>${rupees(row.before?.result?.value)} → ${rupees(row.after?.value)}</td><td>${litres(row.before?.result?.litres)} → ${litres(row.after?.litres)}</td><td>${esc(row.reason??'')}</td></tr>`).join('')}</tbody></table></section>`;
}
// A passed Freight bill's debit note on the transporter (made on passing; older bills work it out from what was saved),
// and the email that takes it to the transporter, kept as a draft while Diesel does not send mail.
const transporterNote=d=>d.type==='E9'&&d.status==='Posted'&&isFreightAdvice(d)?freightDebitNote(d):null;
function transporterMail(d) {
  const note=transporterNote(d); if (!note) return '';
  const mail=debitNoteMail(note), rupees=v=>'₹ '+Number(v).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  return `<section class="fdn-mail" aria-label="Debit note email"><div class="fdn-head"><b>Debit Note ${esc(note.number)}</b><span>${rupees(note.amount)} on ${esc(note.party)}</span><span class="fdn-status${mail.to?'':' fdn-missing'}">${esc(mail.status)}</span></div>
    <dl><div><dt>To</dt><dd>${mail.to?esc(mail.to):'<i>No email ID in the Account Master</i>'}</dd></div><div><dt>Subject</dt><dd>${esc(mail.subject)}</dd></div><div><dt>Attachment</dt><dd><a href="${recordPath(d)}/debit-note.pdf">${esc(mail.attachment)}</a></dd></div></dl>
    <pre class="fdn-body">${esc(mail.body)}</pre><p class="fdn-note">${esc(mail.note)}</p></section>`;
}
export function detailPage(actor,d,rows,history,picture,meta=byId[d.type],remoteApproval=false) {
  // Vehicle fuel issue: a new entry opens the Diesel Issue Register form, and an entry made on it opens in that layout.
  if (d.type==='E11'&&actor.fuelIssue&&(!d.rev||d.editing)) return page(meta.name,actor,'E11','/entries/new/E11',fuelIssuePage(actor,actor.fuelIssue),fuelIssueHeading(d.editing?{...d,rev:0}:d));
  if (d.rev>0&&isFuelIssue(d)) return page(meta.name,actor,'E11',recordPath(d),`<p class="record-back"><a href="/entries/type/E11">← ${esc(allOf(meta))}</a></p>${fuelIssueView(d)}
    ${history.length?`<section class="record-history"><h2>History</h2><ol>${history.map(h=>`<li>${esc(h.action)} · ${esc(h.actor)} · <time datetime="${esc(h.stamp)}">${esc(istDateTime(h.stamp)||h.stamp)}</time></li>`).join('')}</ol></section>`:''}`,withDocStrip(fuelIssueHeading({...d,rev:0}),d,stripOptions(d)));
  // A Delivery / Diversion Schedule made by Pulse from an approved PO opens in its own layout: details, route and route history.
  if (d.type==='E4'&&d.rev>0&&d.result?.auto) {
    const po=rows.find(row=>row.id===d.data?.po);
    const mayRoute=Boolean(d.route?.may), body=scheduleView(d,{po,mayRoute,routeRefusal:d.route?.refusal,sites:d.route?.sites});
    return page(meta.name,actor,'E4',recordPath(d),`<link rel="stylesheet" href="/entries/assets/delivery-schedule-auto.css">${body}<script type="module" src="/entries/assets/delivery-schedule-route.js"></script>
    ${history.length?`<section class="record-history"><h2>History</h2><ol>${history.map(h=>`<li>${esc(h.action)} · ${esc(h.actor)} · <time datetime="${esc(h.stamp)}">${esc(istDateTime(h.stamp)||h.stamp)}</time></li>`).join('')}</ol></section>`:''}`,scheduleHeading(d));
  }
  const indent=d.type==='E1', payment=d.type==='E3';
  if(indent) d={...d,data:indentFormData(d)};
  if (indent) remoteApproval=false;
  const role=entryRole(actor);
  // An approved indent opened with Edit shows its form; nothing changes until Save indent, which sends it for approval again.
  const editable=((indent||d.type==='E25')&&d.editing)||(['Draft','Returned'].includes(d.status)||(indent&&['Saved','Awaiting approval'].includes(d.status)))&&d.maker===actor.id&&(meta.maker===role||d.type==='E16'||(d.type==='E15'&&role==='Site Store'));
  const back=d.rev?recordPath(d):'/entries/new/'+d.type, next=indent?undefined:d.result.approvals?.[d.stage];
  // A purchase order sent to the listed approvers is decided by them, so the review roles get no Approve or Return here.
  const listed=d.type==='E2'&&Boolean(d.approval);
  const reviewable=!indent&&!listed&&mayApproveEntry(d,actor);
  const receipt=d.type==='E12'&&actor.site===d.result.destination;
  const pending=d.type==='E8'&&d.status==='Posted' ? Number(d.result.expectedPostSaleDiscount??0)-Number(d.result.creditReceived??0) : 0;
  const creditOpen=pending>0.004 && d.site===actor.site && ['Accounts Executive','Head – Accounts'].includes(role);
  let switchForm='';
  if (!indent&&!listed&&d.status==='Awaiting approval'&&!reviewable) {
    const profile=next==='Site In-charge'&&d.maker===d.site+'-'+roleKey(next)?'entry-deputy':roleKey(next);
    if ((!actor.assignments || d.maker!==actor.id) && canChooseRole(actor,d.site,profile)) {
      switchForm=switchTo(profile,d.site,back,'Review as '+(profile==='entry-deputy'?'Deputy Site In-charge':next));
    }
  }
  // A purchase order still awaiting approval can be taken back and edited by the role that made it. Once approved it is final.
  const reopen=d.type==='E2'&&d.status==='Awaiting approval';
  const mayReopen=reopen&&d.maker===actor.id&&meta.maker===role;
  if (reopen&&!mayReopen&&(!actor.assignments||d.maker===actor.id)&&canChooseRole(actor,d.site,roleKey(meta.maker))) {
    switchForm+=switchTo(roleKey(meta.maker),d.site,back,'Edit as '+meta.maker);
  }
  const release=payment&&actor.treasuryPeople?treasuryRefusal(d,actor)?null:treasuryStep(d):null;
  if (!actor.treasuryPeople&&d.status==='Awaiting Treasury'&&role!=='Treasury') switchForm=switchTo(roleKey('Treasury'),d.site,back,'Open as Treasury');
  if (d.type==='E12'&&['In transit','Receipt review'].includes(d.status)) {
    const needed=d.status==='In transit'?'Site Store':'Project Manager';
    if(!receipt||role!==needed) switchForm=switchTo(roleKey(needed),d.result.destination,back,'Open at '+d.result.destination+' as '+needed);
  }
  // The purchase order and the delivery / diversion schedule have their own one-page forms.
  // The two transfers draw their own page in every state, like the payment advice.
  const transfer=['E19','E20','E22','E25'].includes(d.type);
  const freightAdvice=d.type==='E9'&&(!d.rev||isFreightAdvice(d));
  const order=(['E2','E4','E7','E8','E18','E21','E23','E24'].includes(d.type)||freightAdvice)&&editable;
  const orderLabels=freightAdvice?{'Save draft':'Save',Submit:'✓ Save &amp; Pass'}:{'Save draft':d.type==='E8'?'Save Bill':'Save as Draft',Submit:d.type==='E24'?'✓ Save &amp; Post':['E4','E18','E21','E23'].includes(d.type)?'Save':d.type==='E7'?'✓ Save &amp; Submit':d.type==='E8'?(d.rev>0?'✓ Pass Bill':'Save &amp; Pass'):'Save PO',Edit:'Edit PO'};
  // A saved indent shows no Update indent button: it is kept as saved and goes on for sanction.
  const submitButton=name=>`<button class="${(indent||order)&&name==='Save draft'?'secondary':'primary'}" type="submit" value="${name}"${indent&&name==='Save draft'?' formnovalidate':''}>${order||name==='Edit'?orderLabels[name]??name:name==='Save indent'&&d.rev>0&&d.status==='Saved'?'Update indent':name}</button>`;
  const displayValue=v=>{
    const source = typeof v==='string' && rows.find(row=>row.id===v);
    if (!source) return display(v);
    return actor.siteEntryTypes && actor.assignments && !mayViewEntry(source,actor) ? esc(formatIndentNumber(source.number))
      : `<a href="/entries/record/${source.id}">${esc(formatIndentNumber(source.number))}</a>`;
  };
  const inputRows=(d.type==='E1'?indentReadDetails(d,meta,actor):'')+meta.fields.filter(f=>d.data[f.key]!==undefined||(indent&&f.default!==undefined)).map(f=>{
    const value = d.data[f.key]??f.default;
    const label = actor.siteEntryTypes&&d.type==='E12'&&f.key==='to'
      ? f.optionLabels?.get(value) ?? transferLabel(value, d.result.destination)
      : f.key==='routeStandard' ? f.optionLabels?.get(value)??d.result.routeStandard??value : value;
    const fieldLabel=d.type==='E1'&&f.key==='requiredBy'&&typeof value==='string'&&value.includes('-')?'Required by (date)':f.label;
    return indent?`<div><span>${esc(fieldLabel)}</span><strong>${displayValue(label)}</strong></div>`:`<dt>${esc(fieldLabel)}</dt><dd>${displayValue(label)}</dd>`;
  }).join('');
  // A saved record opens in the layout of the form it was entered on, with every box locked. Attached files are
  // listed as links, and anything saved that the form has no box for is listed below it, so nothing is hidden.
  let lockedForm='';
  if (!editable&&!payment&&!indent&&!transfer&&d.rev>0&&!['E4','E18'].includes(d.type)) { try {
    // Dates on a saved record read as DD/MM/YY, whatever the browser's own date style.
    const boxes=editableFields(meta,d,rows,actor).replace(/<input\b[^>]*\btype="date"[^>]*>/g,tag=>tag.replace('type="date"','type="text"')
      .replace(/\bvalue="(\d{4})-(\d{2})-(\d{2})"/,'value="$3-$2-$1"').replace(/\s(?:min|max)="[^"]*"/g,''));
    const kept=meta.fields.filter(f=>d.data[f.key]!==undefined&&d.data[f.key]!=='');
    const pair=f=>`<dt>${esc(f.label)}</dt><dd>${displayValue(d.data[f.key])}</dd>`;
    const files=kept.filter(f=>Array.isArray(d.data[f.key])&&d.data[f.key].some(item=>item?.id&&item?.name)), other=kept.filter(f=>!files.includes(f)&&!boxes.includes('name="'+f.key+'"'));
    lockedForm=`<section class="${['E2','E7','E8','E21','E23','E24'].includes(d.type)||freightAdvice?'order-form-panel ':''}record-locked-panel"><h2 class="sr-only">Entry details</h2><fieldset class="record-locked" data-locked disabled>${boxes}</fieldset>
      ${files.length?`<div class="record-locked-extra"><h3>Attached files</h3><dl>${files.map(pair).join('')}</dl></div>`:''}
      ${other.length?`<div class="record-locked-extra"><h3>Other saved details</h3><dl>${other.map(pair).join('')}</dl></div>`:''}</section>
      <section class="print-only"><h2>Entry details</h2><dl>${inputRows}</dl></section>`;
  // A record must always open: if its form cannot be drawn for an old record, the plain list is shown instead.
  } catch (error) { if (process.env.DEBUG_LOCKED) console.error(error); lockedForm=''; } }
  const resultRows=Object.entries(d.result).filter(([k])=>!['moves','approvals','generateGRN','telegramAllowed'].includes(k)).map(([k,v])=>
    `<dt>${esc(k.replace(/([a-z])([A-Z])/g,'$1 $2'))}</dt><dd>${displayValue(indent&&k==='requiredDate'?formatIndentDate(v):v)}</dd>`).join('');
  const state=indentStatus(d);
  const stock=picture?`<dl>${Object.entries(picture).map(([name,value])=>`<dt>${esc(name)}</dt><dd>${display(value)}</dd>`).join('')}</dl>`:'';
  const recordDetails=indent?`<div class="indent-record-fields">${inputRows}</div>`:`<dl>${inputRows}</dl>`;
  const recordHeading=indent?`<div class="entry-record-heading"><a href="/entries/type/E1">← All Indents</a><span class="indent-state ${d.closed?'draft':statusTone(d.status)}${state==='Saved'?' is-saved':''}">${esc(state)}</span>${d.approval?`<span class="indent-approval is-${d.approval.status}"><strong>${esc(d.approval.label)}</strong> ${esc(d.approval.detail)}</span>`:''}${d.closed?`<span class="indent-approval is-declined" role="status"><strong>Closed</strong> ${esc(closedText(d))}</span>`:''}${d.rev>0?indentEntryActions(actor,meta):''}</div>`
    : `<p class="record-back"><a href="/entries/type/${d.type}">← ${esc(allOf(meta))}</a>${payment&&d.status==='Posted'&&(d.result?.utr||d.result?.confirmedAt)?` <a class="export pdf-button" href="${recordPath(d)}/payment-advice.pdf" title="The paid Payment Advice in the company layout">⬇ Download PDF</a>`:''}${d.type==='E2'&&d.rev>0?` <a class="export pdf-button" href="${recordPath(d)}/purchase-order.pdf">⬇ Download PDF</a>`:''}${d.type==='E2'&&d.status==='Posted'&&!d.data?.amendOf?` <a class="export pdf-button po-amend-button" href="/entries/new/E2?amend=${encodeURIComponent(d.id)}" title="Change this purchase order: the amendment goes for approval and applies when approved">✎ Amend PO</a>`:''}${transporterNote(d)?` <a class="export pdf-button" href="${recordPath(d)}/debit-note.pdf" title="The debit note on the transporter, as a PDF">⬇ Debit Note PDF</a>`:''}</p>${transporterMail(d)}${poAmendments(d)}
      <div class="bar${lockedForm?' record-bar':''}"><strong><span class="status-pill ${listed&&d.approval.status!=='pending'?approvalTones[d.approval.status]:statusTone(d.status)}">${esc(listed&&d.approval.status!=='pending'?d.approval.label:(d.type==='E8'||freightAdvice)&&d.status==='Posted'?'Passed':d.status)}</span></strong>${listed&&indent?`<span class="indent-approval is-${d.approval.status}"><strong>${esc(d.approval.label)}</strong> ${esc(d.approval.detail)}</span>`:''}${d.rev>0?`<span>${esc(d.site)} · ${esc(String(d.day).replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3-$2-$1'))}${d.shift ? ' · '+esc(d.shift.name) : ''}</span>`:''}</div>`;
  // On paper a record is one page: its form's details, when it was made, and who approved it. The page's heading, status
  // badges, site stock, worked-out figures and history are for the screen only.
  const stamp=value=>value?istDateTime(value)+' IST':'';
  const approvedBy=d.approval&&d.approval.status!=='pending'?d.approval.label+' '+d.approval.detail
    : (found=>found?'Approved by '+found.actor+' · '+stamp(found.stamp):'')(history.findLast?.(h=>/^approve/i.test(h.action)));
  const printHead=d.rev>0?`${letterheadHtml()}<div class="print-only print-head"><h1>${esc(meta.name)}${d.number?' · '+esc(formatIndentNumber(d.number)):''}</h1>
    <p>Created on ${esc(stamp(d.created))}${d.createdBy?' by '+esc(d.createdBy):''}</p>
    ${approvedBy?`<p class="print-approval">${esc(approvedBy)}</p>`:''}</div>`:'';
  // The approval prints in the head, beside when the entry was made, so it is always on the first page.
  // On screen the approval reads as a large banner under the heading: green approved, amber waiting, red declined.
  // An indent shows it in its own heading.
  const approvalTone=d.approval?.status==='approved'?'approved':d.approval?.status==='pending'?'pending':d.approval?'declined':'approved';
  const approvalText=d.approval&&d.approval.status==='pending'?'Waiting for approval'+(d.approval.detail?' · '+d.approval.detail:''):approvedBy;
  const approvalBanner=!indent&&approvalText?`<p class="approval-banner is-${approvalTone}" role="status"><span class="approval-mark" aria-hidden="true">${approvalTone==='approved'?'✓':approvalTone==='pending'?'⧗':'✕'}</span><span>${esc(approvalText)}</span></p>`:'';
  const previousNumbers=d.legacyNumbers?.length?`<p class="legacy-document-number">Previous document number${d.legacyNumbers.length===1?'':'s'}: ${d.legacyNumbers.map(number=>esc(formatIndentNumber(number))).join(', ')}</p>`:'';
  return page(meta.name,actor,d.type,back,`${printHead}${payment?'':recordHeading}${approvalBanner}${previousNumbers}
    <form id="entry-form" data-id="${d.id}" data-type="${d.type}" data-rev="${d.rev}"${(indent||d.type==='E25')&&d.editing?' data-reopen="true"':''} data-site="${esc(actor.site)}" autocomplete="off">
    ${picture&&!indent&&!order?`<section class="site-stock"><h2>Site stock</h2>${stock}</section>`:''}
    ${payment?paymentAdviceFields(actor,d,meta,rows,{editable,treasury:actor.treasuryPeople?release==='pay':d.status==='Awaiting Treasury'&&role==='Treasury',approving:release==='approve'}):transfer?`<section class="order-form-panel"><h2 class="sr-only">Entry details</h2>${(d.type==='E19'?siteTransferFields:d.type==='E22'?stockJournalFields:d.type==='E25'?chargeableFields:internalTransferFields)(actor,d,meta,rows,{editable})}</section>`:editable?`<section${indent?' class="indent-form-panel"':order?' class="order-form-panel"':''}><h2${indent||order?' class="sr-only"':''}>Entry details</h2>${editableFields(meta,d,rows,actor)}
    ${d.type==='E12'&&!actor.siteEntryTypes?`<p>Receiving site · ${otherSite(d.site)}</p>`:''}
    ${['E5','E6','E10A','E10B','E10C','E11','E12','E14','E15'].includes(d.type)?'<div class="actions gps"><output id="gps-status" aria-live="polite">GPS is stamped automatically when location is allowed.</output><button type="button" id="record-position">Refresh GPS</button></div>':''}
    ${meta.fields.some(f=>['bowser','vehicle','tank'].includes(f.key))?'<details><summary>Scan storage or vehicle tag</summary><div class="camera-scan"><button type="button" id="scan-camera" hidden>Scan with camera</button><video id="scan-video" playsinline muted hidden></video></div><label>Take a QR photo or choose an image<input id="tag-photo" type="file" accept="image/*" capture="environment"></label><label>QR / barcode scanner input<input id="tag-input" autocomplete="off"></label><button type="button" id="use-tag">Use scanned tag</button></details>':''}</section>`:d.type==='E2'&&d.rev>0?(lockedForm||purchaseOrderView(d,rows)):d.type==='E4'&&d.rev>0?dispatchView(d,d.data.po?displayValue(d.data.po):''):d.type==='E18'&&d.rev>0?materialInView(d,id=>id&&rows.some(row=>row.id===id)?displayValue(id):''):lockedForm?lockedForm:inputRows?`<section><h2>Entry details</h2>${recordDetails}</section>`:''}
    ${resultRows&&!indent&&!order&&!payment&&!transfer&&!['E2','E4','E7','E8','E18','E21','E23','E24'].includes(d.type)&&!freightAdvice?`<section class="worked-out"><h2>Calculated and carried forward</h2><dl>${resultRows}</dl></section>`:''}
    ${d.type==='E17'&&d.status==='Posted'&&['Head – Accounts','CFO'].includes(role)?`<p><a href="/entries/accounting/${d.id}.xls">Download month-end journal (Excel)</a></p>`:''}
    ${next&&d.status==='Awaiting approval'&&!listed?`<p>Awaiting ${esc(next)} · step ${d.stage+1} of ${d.result.approvals.length}</p>`:''}
    ${reviewable?'<label>Reason for return<input name="reason"></label>':''}
    ${(d.status==='Awaiting Treasury'||payment&&d.status==='Posted')&&role==='Treasury'?`${payment?'':'<label>Bank UTR<input name="utr"></label><label>Payment date<input type="date" name="paymentDate"></label>'}`:''}
    ${creditOpen?`<section><h2>Post-sale discount credit note</h2><p>₹${esc(money(pending))} of ₹${esc(money(d.result.expectedPostSaleDiscount))} is still awaiting a credit note.</p>
      <div class="fields"><label>Credit note number<input name="creditNote" autocomplete="off"></label><label>Amount (₹)<input type="number" step="0.01" min="0.01" name="creditAmount"></label><label>Credit note date<input type="date" name="creditDate"></label></div></section>`:''}
    ${receipt&&d.status==='In transit'&&role==='Site Store'?`<div class="fields"><label>Received litres<input type="number" step="any" name="received"></label><label>Receipt evidence<input type="file" name="evidence" multiple accept="image/jpeg,image/png,application/pdf"></label><label>Variance reason<select name="reason">${option('','Select…',true)}${(meta.receiptReasons??review.reasons.map(value=>[value,value])).map(([value,label])=>option(value,label,false)).join('')}</select></label></div>`:''}
    <div class="actions form-actions${order||transfer?' order-actions':''}">${order||transfer&&transferButtons(actor,d,editable)?`<a class="order-cancel" href="/entries/type/${d.type}">${transfer?'Cancel':['E4','E18'].includes(d.type)?'Cancel':'✕ Cancel'}</a>`:''}${transfer?transferButtons(actor,d,editable):editable?(['Draft','Returned'].includes(d.status)&&!['E4','E18'].includes(d.type)?submitButton('Save draft'):'')+(d.type==='E2'?'<button class="secondary" type="button" data-po-preview>Preview</button>':'')+(indent&&d.rev>0&&d.status==='Saved'?'':submitButton(indent?'Save indent':'Submit')):''}${mayReopen?submitButton('Edit'):''}${reviewable?submitButton('Approve')+submitButton('Return'):''}${release==='approve'?'<button class="primary" type="submit" value="Treasury approve">✓ Approve payment</button>':''}${release==='pay'?'<button class="primary" type="submit" value="Confirm UTR">Save payment</button>':''}${!actor.treasuryPeople&&d.status==='Awaiting Treasury'&&role==='Treasury'?submitButton('Confirm UTR'):''}${creditOpen?submitButton('Record credit note'):''}${receipt&&d.status==='In transit'&&role==='Site Store'?submitButton('Confirm receipt'):''}${receipt&&d.status==='Receipt review'&&role==='Project Manager'?submitButton('Approve transfer variance'):''}</div>
    ${release||!actor.treasuryPeople&&payment&&d.status==='Awaiting Treasury'&&role==='Treasury'?`<div class="actions"><button type="submit" value="Return to Accounts" formnovalidate>${release?'Send back to '+esc(d.createdBy||'its maker'):'Return to Accounts'}</button></div>`:''}
    <output id="entry-message" role="status"></output></form>${d.type==='E4'&&d.rev>0&&!editable?`<div class="actions ds-record-actions" data-record="${esc(d.id)}" data-number="${esc(formatIndentNumber(d.number||'Draft'))}">${scheduleButtons}</div>${scheduleActions}`:''}${switchForm}
    ${d.otp?otpPanel(d):''}
    ${d.type==='E7'&&d.decide?`<section class="indent-decision-panel" id="indent-decision"><h2>Approve this GRN</h2><p>You are on the GRN approver list. Approve here counts as your OTP and posts the diesel into stock. Decline, with a reason, returns it to the person who saved it.</p>${decisionForm(d.decide,recordPath(d),grnKind)}</section>`:''}
    ${d.type==='E3'&&d.decide?`<section class="indent-decision-panel" id="indent-decision"><h2>Approve this payment advice</h2><p>You are on the Payment approver list. Approve here counts as your OTP and sends the advice to Treasury. Decline, with a reason, returns it to the person who saved it.</p>${decisionForm(d.decide,recordPath(d),paymentKind)}</section>`:''}
    ${d.type==='E2'&&d.decide?`<section class="indent-decision-panel" id="indent-decision"><h2>Approve this purchase order</h2><p>Approve here counts as your OTP and approves the order at once. Decline, with a reason, returns it to the person who saved it.</p>${decisionForm(d.decide,recordPath(d),orderKind)}</section>`:''}
    ${indent&&d.decide?`<section class="indent-decision-panel" id="indent-decision"><h2>Approve this indent</h2><p>Requested ${esc(d.data.litres??'')} litres. Enter the sanction quantity and select Approve, or select Decline.</p>${decisionForm(d.decide,recordPath(d))}</section>`:''}
    ${remoteApproval?'<div class="actions"><button type="button" id="send-telegram-approval">Review via Telegram</button><output id="telegram-approval-status" role="status"></output></div>':''}
    ${reviewable&&!actor.assignments&&!actor.siteEntryTypes&&d.result.telegramAllowed!==false?`<details class="inbox"><summary>Test Telegram approval locally</summary><button type="button" id="request-otp">Request test SMS</button><output id="sms-code"></output><label>Six-digit code<input id="otp" inputmode="numeric" maxlength="6"></label><button type="button" id="confirm-otp">Confirm approval</button></details>`:''}
    ${!indent&&history.length?`<section class="record-history"><h2>History</h2><ol>${history.map(h=>`<li>${esc(h.action)} · ${esc(h.actor)} · <time datetime="${esc(h.stamp)}">${esc(istDateTime(h.stamp)||h.stamp)}</time>
      ${h.meta ? `<details><summary>Action details</summary><dl>${Object.entries(h.meta).map(([key,value])=>`<dt>${esc(key)}</dt><dd>${display(value)}</dd>`).join('')}</dl></details>` : ''}
      </li>`).join('')}</ol></section>`:''}`, withDocStrip((payment?paymentHeading():d.type==='E19'?siteTransferHeading(d):d.type==='E20'?internalTransferHeading(d):d.type==='E22'?stockJournalHeading(d):d.type==='E25'?chargeableHeading(d):freightAdvice?freightAdviceHeading(d):d.type==='E9'?debitNoteHeading(d,meta.name):d.type==='E21'?voucherHeading(d):d.type==='E24'?manualVoucherHeading(d):d.type==='E23'?debitNoteFormHeading(d):indent?indentHeading(d):['E2','E4','E7','E8','E18'].includes(d.type)?(d.type==='E4'?dispatchHeading(d):d.type==='E18'?materialInHeading(d):d.type==='E7'?grnHeading(d):d.type==='E8'?supplierBillHeading(d,actor):purchaseOrderHeading(d,actor)):undefined)??`<h1>${esc(meta.name)}</h1>`,d,stripOptions(d)), remoteApproval,indent&&editable);
}
