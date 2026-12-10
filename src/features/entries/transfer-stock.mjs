// Stock by storage location, as lots: each lot is the diesel of one GRN at that GRN's landed rate.
// Inter Unit Transfer and Internal Transfer follow FIFO strictly: they take the oldest lot first, the lots they move keep
// their GRN and rate, a storage's movements are booked in date order (fifoDateProblem), and what arrives on a receipt
// is the oldest of what was dispatched, so a shortage comes off the newest lot (receivedLots).
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySites } from './entry-sites.mjs';
import { formatIndentNumber } from './indent-details.mjs';

export const siteKey = site => canonicalSite(entrySites.find(row => row.site === site)?.name ?? site);
const round = value => Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const rowsOf = value => { if (Array.isArray(value)) return value; try { const rows = JSON.parse(value || '[]'); return Array.isArray(rows) ? rows : []; } catch { return []; } };

// The oldest lots that make up a quantity. short is what the lots could not cover.
export function takeLots(lots, litres) {
  let left = round(litres);
  const taken = [];
  for (const lot of lots) {
    const take = round(Math.min(lot.qty, Math.max(left, 0)));
    if (take > 0) { taken.push({ ref: lot.ref, date: lot.date, rate: lot.rate, take }); left = round(left - take); }
  }
  const quantity = round(taken.reduce((sum, lot) => sum + lot.take, 0)), value = money(taken.reduce((sum, lot) => sum + lot.take * lot.rate, 0));
  return { taken, short: Math.max(0, left), quantity, value, rate: quantity ? Math.round(value / quantity * 1e5) / 1e5 : 0 };
}

// What arrives on a receipt under FIFO: the oldest dispatched lots first, up to the received quantity. Litres received
// beyond what was dispatched are added to the newest lot. Returns [{ ref, date, rate, qty }].
export function receivedLots(sentLots, received) {
  const lots = [...(sentLots ?? [])].sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.ref).localeCompare(String(b.ref), 'en', { numeric: true }));
  const taken = takeLots(lots.map(lot => ({ ...lot, qty: Number(lot.take ?? lot.qty) })), received).taken.map(lot => ({ ref: lot.ref, date: lot.date, rate: lot.rate, qty: lot.take }));
  const excess = round(received - taken.reduce((sum, lot) => sum + lot.qty, 0));
  if (excess > 0 && lots.length) {
    const newest = lots[lots.length - 1], same = taken.find(lot => lot.ref === newest.ref && lot.date === newest.date);
    if (same) same.qty = round(same.qty + excess); else taken.push({ ref: newest.ref, date: newest.date, rate: newest.rate, qty: excess });
  }
  return taken;
}
export const lotsValue = lots => money((lots ?? []).reduce((sum, lot) => sum + Number(lot.qty ?? lot.take) * Number(lot.rate), 0));
// The received lots split over the storage allocation rows in order, the oldest lots into the first row.
export function allocateLots(lots, allocations) {
  const queue = (lots ?? []).map(lot => ({ ...lot })), rows = [];
  for (const row of allocations ?? []) {
    let left = round(Number(row.litres));
    for (const lot of queue) {
      const take = round(Math.min(lot.qty, Math.max(left, 0)));
      if (take > 0) { rows.push({ storage: String(row.storage), lot: { ref: lot.ref, date: lot.date, rate: lot.rate, qty: take } }); lot.qty = round(lot.qty - take); left = round(left - take); }
    }
  }
  return rows;
}

// { site key: { storage: [{ ref, date, qty, rate }] } } from every saved entry, leaving out the entry being worked on.
// With log, every movement in or out of a storage is also listed there, in date order, for the Stock Statement.
export function transferStock(all, { exclude, log } = {}) {
  const stock = {};
  const at = (site, storage) => ((stock[site] ??= {})[storage] ??= []);
  const note = (site, storage, qty, value, move) => { if (log && qty) log.push({ site, storage, qty: round(qty), value: money(value), ...move }); };
  const add = (site, storage, lot, move) => {
    if (!(lot.qty > 0)) return;
    note(site, storage, lot.qty, lot.qty * lot.rate, move);
    const lots = at(site, storage), same = lots.find(row => row.ref === lot.ref && row.date === lot.date && row.rate === lot.rate);
    if (same) same.qty = round(same.qty + lot.qty); else lots.push({ ...lot, qty: round(lot.qty) });
    lots.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref, 'en', { numeric: true }));
  };
  const remove = (site, storage, taken, move) => {
    const lots = at(site, storage);
    const qty = (taken ?? []).reduce((sum, lot) => sum + Number(lot.take || 0), 0);
    note(site, storage, -qty, -(taken ?? []).reduce((sum, lot) => sum + Number(lot.take || 0) * Number(lot.rate || 0), 0), move);
    for (const lot of taken ?? []) {
      const from = lots.find(row => row.ref === lot.ref && row.date === lot.date);
      if (from) from.qty = round(Math.max(0, from.qty - lot.take));
    }
    stock[site][storage] = lots.filter(row => row.qty > 0);
  };
  const share = (taken, part, whole) => (taken ?? []).map(lot => ({ ref: lot.ref, date: lot.date, rate: lot.rate, qty: whole ? lot.take * part / whole : 0 }));
  const events = [];
  for (const doc of all) {
    if (doc.id === exclude) continue;
    const stamp = doc.created ?? '';
    if (doc.type === 'E7' && doc.status === 'Posted') events.push([doc.day, stamp, () => {
      const rate = Number(doc.result?.landedRate ?? (doc.result?.landed ? doc.result.landed / 1000 : 0)) || 0;
      const move = { date: doc.day, type: 'GRN', doc: formatIndentNumber(doc.number), party: doc.data?.supplier ?? doc.result?.supplier ?? '' };
      for (const row of rowsOf(doc.data?.storage)) add(siteKey(doc.data?.receivingSite ?? doc.site), String(row.storage), { ref: formatIndentNumber(doc.number), date: doc.day, qty: Number(row.litres), rate }, move);
    }]);
    if (doc.type === 'E20' && doc.status === 'Posted') events.push([doc.day, stamp, () => {
      const site = siteKey(doc.data.place), total = doc.result.litres, no = formatIndentNumber(doc.number), rows = rowsOf(doc.data.transfers);
      remove(site, doc.data.fromStorage, doc.result.lots, { date: doc.day, type: 'Internal Transfer Out', doc: no, party: 'To ' + rows.map(row => row.to).join(', ') });
      for (const row of rows) for (const lot of share(doc.result.lots, Number(row.litres), total)) add(site, String(row.to), lot, { date: doc.day, type: 'Internal Transfer In', doc: no, party: 'From ' + doc.data.fromStorage });
    }]);
    // A Stock Journal adds an excess to its storages at the typed rate, or takes a shortage out of them oldest lot first.
    if (doc.type === 'E22' && doc.status === 'Posted') events.push([doc.day, stamp, () => {
      const site = siteKey(doc.data.location), no = formatIndentNumber(doc.number), increase = doc.result.adjustment === 'Increase';
      for (const row of doc.result.allocations ?? []) {
        const move = { date: doc.day, type: increase ? 'Stock Journal Increase' : 'Stock Journal Decrease', doc: no, party: doc.data.remarks ?? '' };
        if (increase) add(site, String(row.storage), { ref: no, date: doc.day, qty: Number(row.litres), rate: Number(doc.result.rate) }, move);
        else remove(site, String(row.storage), row.lots, move);
      }
    }]);
    // A Vehicle fuel issue made on the Diesel Issue Register form takes its lots out of the storage it was issued from.
    if (doc.type === 'E11' && doc.status === 'Posted' && doc.data?.storage && Array.isArray(doc.result?.lots)) events.push([doc.day, stamp, () => {
      remove(siteKey(doc.data.location), String(doc.data.storage), doc.result.lots, { date: doc.day, type: 'Diesel Issue', doc: formatIndentNumber(doc.number), party: doc.data.vehicle ?? '' });
    }]);
    // To Site gives the diesel and From Site, which asked for it, receives it.
    const sent = doc.type === 'E19' && doc.result?.dispatch?.decision === 'approve' ? doc.result.dispatch : null;
    if (sent) events.push([sent.date, sent.at ?? stamp, () => remove(siteKey(doc.data.toSite), sent.storage, sent.lots,
      { date: sent.date, type: 'Inter Unit Transfer Out', doc: formatIndentNumber(doc.number), party: 'To ' + doc.data.fromSite })]);
    const got = sent && doc.status === 'Posted' ? doc.result.receipt : null;
    if (got) events.push([got.day, got.at ?? stamp, () => {
      const move = { date: got.day, type: 'Inter Unit Transfer In', doc: formatIndentNumber(doc.number), party: 'From ' + doc.data.toSite };
      // A receipt posted under strict FIFO keeps the lots that arrived; one posted before shares the dispatched lots out.
      if (got.lots) for (const { storage, lot } of allocateLots(got.lots, got.allocations)) add(siteKey(doc.data.fromSite), storage, lot, move);
      else for (const row of got.allocations ?? []) for (const lot of share(sent.lots, Number(row.litres), sent.qty)) add(siteKey(doc.data.fromSite), String(row.storage), lot, move);
    }]);
  }
  events.sort((a, b) => a[0].localeCompare(b[0]) || String(a[1]).localeCompare(String(b[1])));
  for (const [, , run] of events) run();
  return stock;
}
export const lotsAt = (stock, site, storage) => stock[siteKey(site)]?.[storage] ?? [];
export const available = lots => round(lots.reduce((sum, lot) => sum + lot.qty, 0));

// FIFO is kept only if a storage's movements are booked in date order: a transfer dated before the last movement already
// booked in or out of its storage would take lots that are not there yet, or that a later entry has already taken.
// Undefined when the date is fine; otherwise the reason.
export function fifoDateProblem(all, site, storage, day, exclude) {
  const log = [];
  transferStock(all, { exclude, log });
  const last = log.filter(move => move.site === siteKey(site) && move.storage === storage).reduce((latest, move) => !latest || move.date > latest.date ? move : latest, undefined);
  if (!last || day >= last.date) return undefined;
  const dmy = value => value.split('-').reverse().join('-');
  return `Stock in ${storage} (${site}) last moved on ${dmy(last.date)} (${last.type} ${last.doc}). Stock is taken strictly first in, first out, so a transfer out of ${storage} cannot be dated before ${dmy(last.date)}. Date it ${dmy(last.date)} or later.`;
}
