// Stock by storage location, as lots: each lot is the diesel of one GRN at that GRN's landed rate.
// Inter Unit Transfer and Internal Transfer take the oldest lot first, and the lots they move keep their GRN and rate.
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

// { site key: { storage: [{ ref, date, qty, rate }] } } from every saved entry, leaving out the entry being worked on.
export function transferStock(all, { exclude } = {}) {
  const stock = {};
  const at = (site, storage) => ((stock[site] ??= {})[storage] ??= []);
  const add = (site, storage, lot) => {
    if (!(lot.qty > 0)) return;
    const lots = at(site, storage), same = lots.find(row => row.ref === lot.ref && row.date === lot.date && row.rate === lot.rate);
    if (same) same.qty = round(same.qty + lot.qty); else lots.push({ ...lot, qty: round(lot.qty) });
    lots.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref, 'en', { numeric: true }));
  };
  const remove = (site, storage, taken) => {
    const lots = at(site, storage);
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
      for (const row of rowsOf(doc.data?.storage)) add(siteKey(doc.data?.receivingSite ?? doc.site), String(row.storage), { ref: formatIndentNumber(doc.number), date: doc.day, qty: Number(row.litres), rate });
    }]);
    if (doc.type === 'E20' && doc.status === 'Posted') events.push([doc.day, stamp, () => {
      const site = siteKey(doc.data.place), total = doc.result.litres;
      remove(site, doc.data.fromStorage, doc.result.lots);
      for (const row of rowsOf(doc.data.transfers)) for (const lot of share(doc.result.lots, Number(row.litres), total)) add(site, String(row.to), lot);
    }]);
    // A Vehicle fuel issue made on the Diesel Issue Register form takes its lots out of the storage it was issued from.
    if (doc.type === 'E11' && doc.status === 'Posted' && doc.data?.storage && Array.isArray(doc.result?.lots)) events.push([doc.day, stamp, () => {
      remove(siteKey(doc.data.location), String(doc.data.storage), doc.result.lots);
    }]);
    // To Site gives the diesel and From Site, which asked for it, receives it.
    const sent = doc.type === 'E19' && doc.result?.dispatch?.decision === 'approve' ? doc.result.dispatch : null;
    if (sent) events.push([sent.date, sent.at ?? stamp, () => remove(siteKey(doc.data.toSite), sent.storage, sent.lots)]);
    const got = sent && doc.status === 'Posted' ? doc.result.receipt : null;
    if (got) events.push([got.day, got.at ?? stamp, () => {
      for (const row of got.allocations ?? []) for (const lot of share(sent.lots, Number(row.litres), sent.qty)) add(siteKey(doc.data.fromSite), String(row.storage), lot);
    }]);
  }
  events.sort((a, b) => a[0].localeCompare(b[0]) || String(a[1]).localeCompare(String(b[1])));
  for (const [, , run] of events) run();
  return stock;
}
export const lotsAt = (stock, site, storage) => stock[siteKey(site)]?.[storage] ?? [];
export const available = lots => round(lots.reduce((sum, lot) => sum + lot.qty, 0));
