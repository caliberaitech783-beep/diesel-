// Site to Site Transfer (E19) and Internal Transfer (E20): what each step checks and records.
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySiteDirectory } from './entry-sites.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { transferStock, lotsAt, takeLots, available, siteKey } from './transfer-stock.mjs';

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

// A person takes a step for a site they work at, or one they are allowed to open.
export const transferParty = (actor, site) => siteKey(actor.site) === canonicalSite(site)
  || entrySiteDirectory(actor).some(row => row.allowed && canonicalSite(row.name) === canonicalSite(site));
// A request that has been sent is seen at both of its sites.
export const transferSeenAt = (doc, site) => doc.type === 'E19' && !['Draft', 'Returned'].includes(doc.status)
  && [doc.data?.fromSite, doc.data?.toSite].some(name => name && canonicalSite(name) === siteKey(site));

export const transferRules = {
  E19(d) {
    check(canonicalSite(d.fromSite) !== canonicalSite(d.toSite), 'From Site and To Site are the same (' + d.toSite + '). Choose two different sites.');
    return { litres: d.litres, from: d.fromSite, to: d.toSite, item: d.item, approvals: [] };
  },
  E20(d, c) {
    const rows = d.transfers ?? [];
    for (const [index, row] of rows.entries()) check(row.to !== d.fromStorage, 'Transfer To row ' + (index + 1) + ': ' + row.to + ' is also the From bowser / tanker. Choose a different one.');
    check(new Set(rows.map(row => row.to)).size === rows.length, 'The same bowser / tanker appears twice in Transfer To. Keep one row for each.');
    const total = round(rows.reduce((sum, row) => sum + row.litres, 0));
    const lots = lotsAt(transferStock(c.all, { exclude: c.doc.id }), d.place, d.fromStorage), stock = available(lots);
    check(total <= stock, 'Not enough stock in ' + d.fromStorage + ': ' + litres(total) + ' is to be transferred but ' + litres(stock) + ' is available. Stock here is what GRNs and earlier transfers put into this storage.');
    const taken = takeLots(lots, total);
    return { litres: total, place: d.place, from: d.fromStorage, lots: taken.taken, value: taken.value, rate: taken.rate, approvals: [] };
  },
};

// The second and third steps of a Site to Site Transfer. Returns the line for the entry's history.
export function siteTransferStep({ doc, actor, body, action, all, files, today, now }) {
  const name = 'The Site to Site Transfer ' + formatIndentNumber(doc.number), d = doc.data, by = actor.employee?.name ?? actor.requestedBy ?? actor.name ?? actor.id;
  if (action === 'Dispatch transfer' || action === 'Reject request') {
    check(doc.status === 'Requested', name + ' is ' + doc.status.toLowerCase() + ', so it cannot be ' + (action === 'Reject request' ? 'rejected' : 'dispatched') + ' now.');
    check(transferParty(actor, d.fromSite), name + ' is approved and dispatched by ' + d.fromSite + ', the site that sends the diesel. You are working at ' + actor.site + '.');
    if (action === 'Reject request') {
      const reason = text(body.rejectReason, 'the reason the request is rejected', 2000);
      doc.result.dispatch = { decision: 'reject', reason, by, at: now.toISOString() };
      doc.status = 'Rejected';
      return 'Request rejected · ' + reason;
    }
    const qty = Number(body.approvedQty);
    check(Number.isFinite(qty) && qty > 0, 'Enter the Approved Qty in litres.');
    check(qty <= d.litres, 'The Approved Qty of ' + litres(qty) + ' is more than the ' + litres(d.litres) + ' requested. Approve up to the requested quantity.');
    check(validDay(body.dispatchDate) && body.dispatchDate >= doc.day && body.dispatchDate <= today, 'Choose a Dispatch Date from the request date to today.');
    check(vehicleTypes.includes(body.vehicleType), 'Choose the Vehicle Type.');
    const storage = text(body.dispatchStorage, 'the Storage Location the diesel is taken from');
    const lots = lotsAt(transferStock(all), d.fromSite, storage), stock = available(lots);
    check(qty <= stock, 'Not enough stock at ' + storage + ' (' + d.fromSite + '): ' + litres(qty) + ' is to be dispatched but ' + litres(stock) + ' is available. Stock here is what GRNs and earlier transfers put into this storage.');
    const taken = takeLots(lots, qty);
    doc.result.dispatch = { decision: 'approve', qty, value: taken.value, rate: taken.rate, lots: taken.taken, storage, date: body.dispatchDate,
      employee: text(body.dispatchEmployee, 'the Employee who dispatches'), vehicleType: body.vehicleType, vehicleNo: text(body.vehicleNo, 'the Vehicle No.', 40).toUpperCase(),
      driver: text(body.driverName, 'the Driver Name'), loadingAt: moment(body.loadingAt, 'the Loading Date & Time'), challanNo: formatIndentNumber(doc.number) + '-TC', by, at: now.toISOString() };
    doc.status = 'In transit';
    return 'Approved and dispatched · ' + litres(qty) + ' · ' + doc.result.dispatch.vehicleNo;
  }
  check(action === 'Post receipt', 'Choose an available action.');
  check(doc.status === 'In transit', name + ' is ' + doc.status.toLowerCase() + ', so a receipt cannot be posted now.');
  check(transferParty(actor, d.toSite), name + ' is received by ' + d.toSite + ', the site that asked for the diesel. You are working at ' + actor.site + '.');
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
  doc.result.receipt = { qty: received, difference, differenceValue: money(Math.abs(difference) * sent.rate), amount: money(received * sent.rate), arrivalAt: moment(body.arrivalAt, 'the Arrival Date & Time'),
    ...(beyond ? { reason: body.receiptReason } : {}), ...(body.chargedTo ? { chargedTo: body.chargedTo } : {}), allocations, day: today,
    challan: files(doc, 'challanCopy', body.challanCopy ?? []), slip: files(doc, 'unloadingSlip', body.unloadingSlip ?? []), receiveNo: formatIndentNumber(doc.number) + '-RC', by, at: now.toISOString() };
  doc.status = 'Posted';
  return 'Receipt posted · ' + litres(received);
}
