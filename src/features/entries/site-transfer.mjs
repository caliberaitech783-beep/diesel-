// Inter Unit Transfer (E19) and Internal Transfer (E20): what each step checks and records.
import { chargeableRule } from './chargeable-issue.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySiteDirectory } from './entry-sites.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { transferGstProblem } from './transfer-gst.mjs';
import { transferStock, lotsAt, takeLots, available, siteKey, transferDateProblem, receivedLots, lotsValue } from './transfer-stock.mjs';

const check = (test, message) => { if (!test) throw Error(message); };
const round = value => Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const litres = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' L';
const text = (value, label, max = 200) => { const kept = String(value ?? '').trim(); check(kept && kept.length <= max, 'Enter ' + label + '.'); return kept; };
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
const moment = (value, label) => { check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && Number.isFinite(Date.parse(value)), 'Enter ' + label + '.'); return value.slice(0, 16); };
const rowsOf = value => { if (Array.isArray(value)) return value; try { const rows = JSON.parse(value || '[]'); return Array.isArray(rows) ? rows : []; } catch { return []; } };

export const vehicleTypes = ['DIESEL BOWSER', 'TANKER'];
export const receiptReasons = ['Transit loss', 'Measurement difference', 'Seal tampered', 'Other'];
export const chargedTo = ['Transporter', 'Driver / Vehicle', 'Company (normal loss)'];
// A difference at receipt within this percentage of the dispatched quantity needs no reason.
export const transitTolerancePercent = 0.5;

// On the form, From Site is the site that asks for the diesel and receives it; To Site is the site the request goes to,
// which gives the diesel from its own stock.
export const givingSite = doc => doc.data?.toSite, receivingSite = doc => doc.data?.fromSite;
// A person takes a step for a site they work at, or one they are allowed to open.
export const transferParty = (actor, site) => siteKey(actor.site) === canonicalSite(site)
  || entrySiteDirectory(actor).some(row => row.allowed && canonicalSite(row.name) === canonicalSite(site));
// An Inter Unit Transfer needs no approval: anyone who works at the giving site dispatches it.
// People an administrator lists for the giving site may also dispatch it from wherever they work.
export function mayDispatchTransfer(actor, doc, approverLogins = actor.approverLogins) {
  // The person who raised the request does not dispatch it to themselves.
  if (doc.maker !== actor.id && transferParty(actor, givingSite(doc))) return true;
  const listed = approverLogins?.(givingSite(doc)) ?? [];
  return Boolean(actor.login) && listed.includes(String(actor.login).trim().toLowerCase());
}
// The receipt belongs to the person who raised the request and the others who work at that site.
export const mayReceiveTransfer = (actor, doc) => doc.maker === actor.id || transferParty(actor, receivingSite(doc));
// A request that has been sent is seen at both of its sites, and by the people listed to approve it wherever they work.
export const transferSeenAt = (doc, site) => doc.type === 'E19' && !['Draft', 'Returned'].includes(doc.status)
  && [doc.data?.fromSite, doc.data?.toSite].some(name => name && canonicalSite(name) === siteKey(site));
export const transferOpenTo = (doc, actor, approverLogins) => doc.type === 'E19' && !['Draft', 'Returned'].includes(doc.status)
  && (mayDispatchTransfer(actor, doc, approverLogins) || mayReceiveTransfer(actor, doc));

// What is waiting for a person on Inter Unit Transfers: requests to approve, diesel to receive, and their requests rejected in the last three days.
export function transferNotices(all, actor, approverLogins, now = new Date()) {
  const number = doc => formatIndentNumber(doc.number), quantity = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' L';
  return all.filter(doc => doc.type === 'E19').flatMap(doc => {
    const sent = doc.result?.dispatch;
    // Each notice carries its route, quantity and the one thing to read (message) for the card, besides a sentence (text).
    const route = { from: givingSite(doc), to: receivingSite(doc), day: doc.day };
    if (doc.status === 'Requested' && mayDispatchTransfer(actor, doc, approverLogins)) {
      const gst = transferGstProblem(receivingSite(doc), givingSite(doc));
      return [{ id: doc.id, kind: 'approve', number: number(doc), ...route, litres: doc.data.litres, by: doc.data.requestedBy ?? '', blocked: Boolean(gst),
        message: gst ? 'Different GST numbers — this request cannot be dispatched. Reject it.' : 'Approve and dispatch, or reject this request.',
        text: receivingSite(doc) + ' asks ' + givingSite(doc) + ' for ' + quantity(doc.data.litres) + '. '
          + (gst ? 'The two sites are under different GST numbers, so it cannot be dispatched. Reject it.' : 'Approve and dispatch it, or reject it.') }];
    }
    if (doc.status === 'In transit' && mayReceiveTransfer(actor, doc)) return [{ id: doc.id, kind: 'receive', number: number(doc), ...route, litres: sent.qty, vehicle: sent.vehicleNo, sentOn: sent.date,
      message: 'Post the receipt when the diesel arrives at ' + receivingSite(doc) + '.',
      text: givingSite(doc) + ' dispatched ' + quantity(sent.qty) + ' on vehicle ' + sent.vehicleNo + '. Post the receipt when it arrives at ' + receivingSite(doc) + '.' }];
    if (doc.status === 'Rejected' && mayReceiveTransfer(actor, doc) && now - new Date(sent?.at ?? 0) < 3 * 864e5) return [{ id: doc.id, kind: 'rejected', number: number(doc), ...route, litres: doc.data.litres,
      by: sent?.by ?? '', reason: sent?.reason ?? '', message: sent?.reason || 'No reason given',
      text: givingSite(doc) + ' rejected the request for ' + quantity(doc.data.litres) + ': ' + (sent?.reason ?? '') }];
    return [];
  });
}

export const transferRules = {
  E22: (d, c) => stockJournalRule(d, c),
  E25: (d, c) => chargeableRule(d, c),
  E19(d) {
    check(canonicalSite(d.fromSite) !== canonicalSite(d.toSite), 'From Site and To Site are the same (' + d.toSite + '). Choose two different sites.');
    const gst = transferGstProblem(d.fromSite, d.toSite);
    check(!gst, gst);
    return { litres: d.litres, giver: d.toSite, receiver: d.fromSite, item: d.item, approvals: [] };
  },
  E20(d, c) {
    const rows = d.transfers ?? [];
    for (const [index, row] of rows.entries()) check(row.to !== d.fromStorage, 'Transfer To row ' + (index + 1) + ': ' + row.to + ' is also the From bowser / tanker. Choose a different one.');
    check(new Set(rows.map(row => row.to)).size === rows.length, 'The same bowser / tanker appears twice in Transfer To. Keep one row for each.');
    const total = round(rows.reduce((sum, row) => sum + row.litres, 0));
    const lots = lotsAt(transferStock(c.all, { exclude: c.doc.id }), d.place, d.fromStorage), stock = available(lots);
    check(total <= stock, 'Not enough stock in ' + d.fromStorage + ': ' + litres(total) + ' is to be transferred but ' + litres(stock) + ' is available. Stock here is what GRNs and earlier transfers put into this storage.');
    const early = transferDateProblem(c.all, d.place, d.fromStorage, c.doc.day, total, c.doc.id);
    check(!early, early);
    const taken = takeLots(lots, total);
    return { litres: total, place: d.place, from: d.fromStorage, lots: taken.taken, value: taken.value, rate: taken.rate, approvals: [] };
  },
};

// Stock Journal: the storage rows must add up to the Diesel Qty. An Increase is valued at the typed rate; a Decrease
// takes each storage's oldest lots, so it is valued at the stock's own rate and cannot take more than is there.
export function stockJournalRule(d, c) {
  const rows = d.allocations ?? [], increase = d.adjustment === 'Increase';
  check(rows.length > 0, 'Add at least one Storage Location with its quantity.');
  check(new Set(rows.map(row => row.storage)).size === rows.length, 'The same storage location appears twice. Keep one row for each.');
  for (const [index, row] of rows.entries()) check(row.litres > 0, 'Storage row ' + (index + 1) + ': enter a quantity above 0.');
  const total = round(rows.reduce((sum, row) => sum + row.litres, 0));
  check(Math.abs(total - d.litres) < 0.001, 'The storage quantities add up to ' + litres(total) + ' but the Diesel Qty is ' + litres(d.litres) + '. Make them equal.');
  if (increase) {
    check(d.rate > 0, 'Enter the Rate (₹/L) for an Increase.');
    const allocations = rows.map(row => ({ storage: row.storage, litres: row.litres, rate: d.rate, amount: Math.round(row.litres * d.rate * 100) / 100 }));
    return { adjustment: 'Increase', litres: total, rate: d.rate, amount: Math.round(total * d.rate * 100) / 100, allocations, approvals: [] };
  }
  const stock = transferStock(c.all, { exclude: c.doc.id });
  const allocations = rows.map(row => {
    const lots = lotsAt(stock, d.location, row.storage), have = available(lots);
    check(row.litres <= have + 0.0005, 'Not enough stock in ' + row.storage + ': ' + litres(row.litres) + ' is to be decreased but ' + litres(have) + ' is available.');
    const taken = takeLots(lots, row.litres);
    return { storage: row.storage, litres: row.litres, lots: taken.taken, rate: taken.rate, amount: taken.value };
  });
  const amount = Math.round(allocations.reduce((sum, row) => sum + row.amount, 0) * 100) / 100;
  return { adjustment: 'Decrease', litres: total, rate: total ? Math.round(amount / total * 1e5) / 1e5 : 0, amount, allocations, approvals: [] };
}

// The second and third steps of a Inter Unit Transfer. Returns the line for the entry's history.
export function siteTransferStep({ doc, actor, body, action, all, files, today, now, approverLogins }) {
  const name = 'The Inter Unit Transfer ' + formatIndentNumber(doc.number), d = doc.data, giver = givingSite(doc), receiver = receivingSite(doc), by = actor.employee?.name ?? actor.requestedBy ?? actor.name ?? actor.id;
  if (action === 'Dispatch transfer' || action === 'Reject request') {
    check(doc.status === 'Requested', name + ' is ' + doc.status.toLowerCase() + ', so it cannot be ' + (action === 'Reject request' ? 'rejected' : 'dispatched') + ' now.');
    check(mayDispatchTransfer(actor, doc, approverLogins), name + ' is dispatched by ' + giver + ', the site that gives the diesel. You are working at ' + actor.site + '.');
    if (action === 'Reject request') {
      const reason = text(body.rejectReason, 'the reason the request is rejected', 2000);
      doc.result.dispatch = { decision: 'reject', reason, by, at: now.toISOString() };
      doc.status = 'Rejected';
      return 'Request rejected · ' + reason;
    }
    // A request raised before the GST rule, between two GST numbers, cannot be dispatched; it can still be rejected.
    const gst = transferGstProblem(receiver, giver);
    check(!gst, name + ' was not dispatched. ' + gst + ' Reject this request instead.');
    const qty = Number(body.approvedQty);
    check(Number.isFinite(qty) && qty > 0, 'Enter the Approved Qty in litres.');
    check(qty <= d.litres, 'The Approved Qty of ' + litres(qty) + ' is more than the ' + litres(d.litres) + ' requested. Approve up to the requested quantity.');
    check(validDay(body.dispatchDate) && body.dispatchDate >= doc.day && body.dispatchDate <= today, 'Choose a Dispatch Date from the request date to today.');
    check(vehicleTypes.includes(body.vehicleType), 'Choose the Vehicle Type.');
    const storage = text(body.dispatchStorage, 'the Storage Location the diesel is taken from');
    const lots = lotsAt(transferStock(all), giver, storage), stock = available(lots);
    check(qty <= stock, 'Not enough stock at ' + storage + ' (' + giver + '): ' + litres(qty) + ' is to be dispatched but ' + litres(stock) + ' is available. Stock here is what GRNs and earlier transfers put into this storage.');
    const early = transferDateProblem(all, giver, storage, body.dispatchDate, qty, doc.id);
    check(!early, name + ' was not dispatched. ' + early);
    const taken = takeLots(lots, qty);
    doc.result.dispatch = { decision: 'approve', qty, value: taken.value, rate: taken.rate, lots: taken.taken, storage, date: body.dispatchDate,
      employee: text(body.dispatchEmployee, 'the Employee who dispatches'), vehicleType: body.vehicleType, vehicleNo: text(body.vehicleNo, 'the Vehicle No.', 40).toUpperCase(),
      driver: String(body.driverName ?? '').trim() && text(body.driverName, 'a Driver Name of up to 200 letters'), loadingAt: moment(body.loadingAt, 'the Loading Date & Time'), challanNo: formatIndentNumber(doc.number) + '-TC', by, at: now.toISOString() };
    doc.status = 'In transit';
    return 'Approved and dispatched · ' + litres(qty) + ' · ' + doc.result.dispatch.vehicleNo;
  }
  check(action === 'Post receipt', 'Choose an available action.');
  check(doc.status === 'In transit', name + ' is ' + doc.status.toLowerCase() + ', so a receipt cannot be posted now.');
  check(mayReceiveTransfer(actor, doc), name + ' is received by ' + receiver + ', the site that asked for the diesel. You are working at ' + actor.site + '.');
  const sent = doc.result.dispatch, received = Number(body.receivedQty);
  check(body.receivedQty !== '' && body.receivedQty !== undefined && Number.isFinite(received) && received >= 0, 'Enter the Received Qty in litres.');
  const difference = round(received - sent.qty), beyond = Math.abs(difference) / sent.qty * 100 > transitTolerancePercent;
  check(!beyond || receiptReasons.includes(body.receiptReason), 'The received quantity differs from the dispatched ' + litres(sent.qty) + ' by ' + litres(Math.abs(difference)) + ', which is more than ' + transitTolerancePercent + '%. Choose a Reason Code.');
  check(!body.chargedTo || chargedTo.includes(body.chargedTo), 'Choose a listed Shortage Charged To.');
  const allocations = rowsOf(body.allocations).filter(row => row && (row.storage || Number(row.litres))).map(row => ({ storage: String(row.storage ?? '').trim(), litres: Number(row.litres) }));
  check(allocations.every(row => row.storage && Number.isFinite(row.litres) && row.litres > 0), 'Every Storage Allocation row needs a storage location and a quantity.');
  check(new Set(allocations.map(row => row.storage)).size === allocations.length, 'The same storage location appears twice in Storage Allocation. Keep one row for each.');
  const allocated = round(allocations.reduce((sum, row) => sum + row.litres, 0));
  check(Math.abs(allocated - received) < 0.005, 'Storage Allocation totals ' + litres(allocated) + ' but ' + litres(received) + ' was received. The two must be equal.');
  // Under FIFO the oldest dispatched lots are what arrived; a shortage comes off the newest lot.
  check(Array.isArray(body.challanCopy) && body.challanCopy.length > 0, name + ' was not received: the Transfer Challan Copy is not attached. Upload it (PDF, JPG or PNG, up to 5 MB) under Attachments, then post the receipt.');
  const arrived = receivedLots(sent.lots, received), amount = lotsValue(arrived);
  doc.result.receipt = { qty: received, difference, differenceValue: money(Math.abs(amount - sent.value)), amount, lots: arrived, arrivalAt: moment(body.arrivalAt, 'the Arrival Date & Time'),
    ...(beyond ? { reason: body.receiptReason } : {}), ...(body.chargedTo ? { chargedTo: body.chargedTo } : {}), allocations, day: today,
    challan: files(doc, 'challanCopy', body.challanCopy ?? []), slip: files(doc, 'unloadingSlip', body.unloadingSlip ?? []), receiveNo: formatIndentNumber(doc.number) + '-RC', by, at: now.toISOString() };
  doc.status = 'Posted';
  return 'Receipt posted · ' + litres(received);
}
