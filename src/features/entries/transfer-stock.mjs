// Stock by storage location, as lots: each lot is the diesel of one GRN at that GRN's landed rate.
// Inter Unit Transfer and Internal Transfer follow FIFO strictly: they take the oldest lot first, the lots they move keep
// their GRN and rate, a storage must have held the diesel on the date it goes out (transferDateProblem), and what arrives on a receipt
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
// The inventory openings (diesel each storage held when it moved from the old software) come first, as the oldest lots.
let openingLots = () => [];
export function useOpenings(read) { openingLots = typeof read === 'function' ? read : () => []; }
export function transferStock(all, { exclude, log } = {}) {
  // Each storage keeps its lots indexed while the movements replay, so a fill touches only its own lot; the lots are put
  // in FIFO order (date, then GRN) once, at the end. The answer is the same as sorting after every movement.
  const stock = {}, shelves = new Map();
  let made = 0;
  const shelf = (site, storage) => {
    const place = (stock[site] ??= {});
    place[storage] ??= [];
    const key = site + '\u0000' + storage;
    let found = shelves.get(key);
    if (!found) { found = { site, storage, exact: new Map(), byRefDate: new Map(), owed: new Map() }; shelves.set(key, found); }
    return found;
  };
  const note = (site, storage, qty, value, move) => { if (log && qty) log.push({ site, storage, qty: round(qty), value: money(value), ...move }); };
  const add = (site, storage, lot, move) => {
    if (!(lot.qty > 0)) return;
    note(site, storage, lot.qty, lot.value ?? lot.qty * lot.rate, move);
    if ('value' in lot) { const { value, ...plain } = lot; lot = plain; }
    const place = shelf(site, storage), from = lot.ref + '\u0000' + lot.date, owed = place.owed.get(from) ?? 0;
    // Diesel of this lot already issued on an earlier date (an issue dated before the transfer that brought it, or edited
    // after it) comes off the lot as it arrives, so the lots always add up to the movements the Stock Statement shows.
    if (owed > 0) {
      const paid = Math.min(owed, lot.qty), left = round(owed - paid);
      if (left > 0) place.owed.set(from, left); else place.owed.delete(from);
      lot = { ...lot, qty: round(lot.qty - paid) };
      if (!(lot.qty > 0)) return;
    }
    const exact = lot.ref + '\u0000' + lot.date + '\u0000' + lot.rate, same = place.exact.get(exact);
    if (same) { same.qty = round(same.qty + lot.qty); return; }
    const kept = { ...lot, qty: round(lot.qty) };
    Object.defineProperty(kept, 'made', { value: made++, enumerable: false });
    place.exact.set(exact, kept);
    const pair = lot.ref + '\u0000' + lot.date;
    (place.byRefDate.get(pair) ?? place.byRefDate.set(pair, []).get(pair)).push(kept);
  };
  const remove = (site, storage, taken, move) => {
    const place = shelf(site, storage);
    const qty = (taken ?? []).reduce((sum, lot) => sum + Number(lot.take || 0), 0);
    note(site, storage, -qty, -(taken ?? []).reduce((sum, lot) => sum + Number(lot.take || 0) * Number(lot.rate || 0), 0), move);
    const touched = [];
    for (const lot of taken ?? []) {
      const pair = lot.ref + '\u0000' + lot.date;
      let left = round(Number(lot.take) || 0);
      for (const from of place.byRefDate.get(pair) ?? []) {
        if (!(left > 0)) break;
        const take = Math.min(from.qty, left);
        from.qty = round(from.qty - take); left = round(left - take); touched.push(from);
      }
      if (left > 0) place.owed.set(pair, round((place.owed.get(pair) ?? 0) + left));
    }
    // Lots taken to nothing leave the storage, as before.
    for (const from of touched) if (!(from.qty > 0)) {
      const pair = from.ref + '\u0000' + from.date, list = place.byRefDate.get(pair);
      if (list) { const left = list.filter(row => row !== from); if (left.length) place.byRefDate.set(pair, left); else place.byRefDate.delete(pair); }
      if (place.exact.get(from.ref + '\u0000' + from.date + '\u0000' + from.rate) === from) place.exact.delete(from.ref + '\u0000' + from.date + '\u0000' + from.rate);
    }
  };
  const share = (taken, part, whole) => (taken ?? []).map(lot => ({ ref: lot.ref, date: lot.date, rate: lot.rate, qty: whole ? lot.take * part / whole : 0 }));
  // The lots of one transfer shared over its tankers. Each tanker gets exactly the litres typed and every lot is given
  // out in full, so what comes in equals what went out, in litres and in rupees: the rounding goes into the last piece.
  const shares = (taken, rows) => {
    const lots = (taken ?? []).filter(lot => Number(lot.take) > 0), whole = round(lots.reduce((sum, lot) => sum + Number(lot.take), 0));
    const wanted = rows.map(row => Number(row.litres) || 0);
    if (!lots.length || whole !== round(wanted.reduce((sum, qty) => sum + qty, 0))) return rows.map((row, at) => share(taken, wanted[at], whole));
    const given = lots.map(() => 0), out = [];
    wanted.forEach((litres, at) => {
      const last = at === wanted.length - 1, parts = lots.map((lot, i) => last ? round(lot.take - given[i]) : round(lot.take * litres / whole));
      // The difference goes to the largest piece, which can carry it.
      if (!last) { const big = parts.indexOf(Math.max(...parts)); parts[big] = round(parts[big] + litres - parts.reduce((sum, qty) => sum + qty, 0)); }
      parts.forEach((qty, i) => { given[i] = round(given[i] + qty); });
      out.push(lots.map((lot, i) => ({ ref: lot.ref, date: lot.date, rate: lot.rate, qty: parts[i], value: money(parts[i] * lot.rate) })));
    });
    const pieces = out.flat().filter(lot => lot.qty > 0), spare = money(money(lots.reduce((sum, lot) => sum + lot.take * lot.rate, 0)) - pieces.reduce((sum, lot) => sum + lot.value, 0));
    if (pieces.length && spare) pieces.at(-1).value = money(pieces.at(-1).value + spare);
    return out;
  };
  const events = [];
  for (const row of openingLots() ?? []) events.push([row.date, '', () => add(row.site, String(row.storage),
    { ref: 'Opening', date: row.date, qty: Number(row.litres), rate: Number(row.rateLitre) },
    { date: row.date, type: 'Opening', doc: 'Opening', party: 'From the old software' })]);
  for (const doc of all) {
    if (doc.id === exclude) continue;
    const stamp = doc.created ?? '';
    if (doc.type === 'E7' && doc.status === 'Posted') events.push([doc.day, stamp, () => {
      const rate = Number(doc.result?.landedRate ?? (doc.result?.landed ? doc.result.landed / 1000 : 0)) || 0;
      const move = { date: doc.day, type: 'GRN', doc: formatIndentNumber(doc.number), party: doc.data?.supplier ?? doc.result?.supplier ?? '' };
      for (const row of rowsOf(doc.data?.storage)) add(siteKey(doc.data?.receivingSite ?? doc.site), String(row.storage), { ref: formatIndentNumber(doc.number), date: doc.day, qty: Number(row.litres), rate }, move);
    }]);
    if (doc.type === 'E20' && doc.status === 'Posted') events.push([doc.day, stamp, () => {
      const site = siteKey(doc.data.place), no = formatIndentNumber(doc.number), rows = rowsOf(doc.data.transfers);
      remove(site, doc.data.fromStorage, doc.result.lots, { date: doc.day, type: 'Internal Transfer Out', doc: no, party: 'To ' + rows.map(row => row.to).join(', ') });
      shares(doc.result.lots, rows).forEach((lots, at) => { for (const lot of lots) add(site, String(rows[at].to), lot, { date: doc.day, type: 'Internal Transfer In', doc: no, party: 'From ' + doc.data.fromStorage }); });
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
    // One waiting to be posted has taken its diesel already, so it holds it here too.
    if (doc.type === 'E11' && ['Posted', 'Pending posting'].includes(doc.status) && doc.data?.storage && Array.isArray(doc.result?.lots)) events.push([doc.day, stamp, () => {
      remove(siteKey(doc.data.location), String(doc.data.storage), doc.result.lots, { date: doc.day, type: 'Diesel Issue', doc: formatIndentNumber(doc.number) + (doc.status === 'Posted' ? '' : ' (pending)'), party: doc.data.vehicle ?? '' });
    }]);
    // Diesel charged to an outside transporter leaves its storage the same way, posted or waiting to be.
    if (doc.type === 'E25' && ['Posted', 'Pending posting'].includes(doc.status) && Array.isArray(doc.result?.lots)) events.push([doc.day, stamp, () => {
      remove(siteKey(doc.data.location), String(doc.data.storage), doc.result.lots, { date: doc.day, type: 'Chargeable Issue', doc: formatIndentNumber(doc.number) + (doc.status === 'Posted' ? '' : ' (pending)'), party: [doc.data.party, doc.data.vehicle].filter(Boolean).join(' · ') });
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
  for (const place of shelves.values()) {
    const lots = [...place.byRefDate.values()].flat().filter(lot => lot.qty > 0)
      .sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref, 'en', { numeric: true }) || a.made - b.made);
    // Whatever was issued from a lot that never came is taken from the oldest diesel there is.
    let owed = round([...place.owed.values()].reduce((sum, qty) => sum + qty, 0));
    while (owed > 0 && lots.length) {
      const take = Math.min(lots[0].qty, owed);
      lots[0].qty = round(lots[0].qty - take); owed = round(owed - take);
      if (!(lots[0].qty > 0)) lots.shift();
    }
    stock[place.site][place.storage] = lots;
  }
  return stock;
}
export const lotsAt = (stock, site, storage) => stock[siteKey(site)]?.[storage] ?? [];
export const available = lots => round(lots.reduce((sum, lot) => sum + lot.qty, 0));

// A transfer may be dated before movements already booked, a GRN received later for one (owner, 31-12-2026), when its
// storage held that much diesel at the end of that date and of every date since: the diesel was there, and no later entry
// is left without stock. It still takes the oldest lots first. Undefined when the date is fine; otherwise the reason.
export function transferDateProblem(all, site, storage, day, quantity, exclude) {
  const log = [], dmy = value => value.split('-').reverse().join('-'), litres = value => value.toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' L';
  transferStock(all, { exclude, log });
  const moves = log.filter(move => move.site === siteKey(site) && move.storage === storage), heldOn = date => round(moves.reduce((sum, move) => move.date <= date ? sum + move.qty : sum, 0));
  let least = { date: day, qty: heldOn(day) };
  for (const date of [...new Set(moves.map(move => move.date).filter(date => date > day))].sort()) { const qty = heldOn(date); if (qty < least.qty) least = { date, qty }; }
  if (quantity <= least.qty) return undefined;
  return `${storage} (${site}) did not have enough diesel for a transfer dated ${dmy(day)}: ${litres(quantity)} is to go out but it held ${litres(Math.max(0, least.qty))} on ${dmy(least.date)}. Reduce the quantity or choose a later date.`;
}
