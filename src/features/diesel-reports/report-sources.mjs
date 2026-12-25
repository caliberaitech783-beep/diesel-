// What the reports read: the saved documents of the sites a person may open, and small helpers to shape them.
import { formatIndentNumber } from '../entries/indent-details.mjs';
import { accountVendor } from '../entries/account-vendors.mjs';
import { entrySites } from '../entries/entry-sites.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { statementStorages } from '../entries/stock-statement.mjs';
import { masterRows } from '../entries/live-masters.mjs';

export const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
export const r2 = value => Math.round((num(value) + Number.EPSILON) * 100) / 100;
export const no = doc => doc ? formatIndentNumber(doc.number) || '(not numbered)' : '';
export const days = (from, to) => from && to ? Math.round((Date.parse(String(to).slice(0, 10)) - Date.parse(String(from).slice(0, 10))) / 864e5) : null;
export const shiftDay = (day, by) => new Date(Date.parse(day) + by * 864e5).toISOString().slice(0, 10);
export const istDay = stamp => { const at = Date.parse(stamp ?? ''); return Number.isFinite(at) ? new Date(at + 19800000).toISOString().slice(0, 10) : ''; };
export const siteName = site => entrySites.find(row => row.site === site)?.name ?? site ?? '';
export const gone = status => ['Draft', 'Returned', 'Superseded', 'Rejected', 'Cancelled'].includes(status);
export const partyKey = name => String(name ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
export const vendor = name => accountVendor(name) ?? {};
export const within = (day, f) => (!f.from || day >= f.from) && (!f.to || day <= f.to);
export const listOf = value => { if (Array.isArray(value)) return value; try { const rows = JSON.parse(value || '[]'); return Array.isArray(rows) ? rows : []; } catch { return []; } };
export const sum = (rows, key) => rows.reduce((total, row) => total + num(typeof key === 'function' ? key(row) : row[key]), 0);
export function group(rows, key) { const by = new Map(); for (const row of rows) { const k = key(row); if (!by.has(k)) by.set(k, []); by.get(k).push(row); } return by; }

// Every storage location with its capacity, by the site it stands at.
export function storagePlaces() {
  const capacity = new Map(masterRows('storage-location-master').map(row => [String(row.Location ?? '').trim() + '\u0000' + String(row['Storage Loc Code'] ?? '').trim(), num(String(row['Capacity (L)'] ?? '').replace(/,/g, ''))]));
  return statementStorages().map(row => ({ ...row, capacity: capacity.get(row.loc + '\u0000' + row.code) ?? 0 }));
}

// docs: every saved document. sites: the sites this person may open, or null for all of them. A linked document of another
// site is still followed (a diverted load's order), but a report lists only documents of these sites.
export function reportSource({ docs, movements = [], sites = null, today, rates = [], vehicles = [], approvalOf = () => null, storages = storagePlaces() }) {
  const names = sites && new Set(sites.flatMap(site => [canonicalSite(site), canonicalSite(siteName(site))]));
  const open = site => !names || names.has(canonicalSite(site));
  const byId = new Map(docs.map(doc => [doc.id, doc])), types = group(docs, doc => doc.type);
  return { today, rates, open, vehicles, approvalOf, byId, all: type => types.get(type) ?? [],
    of: type => (types.get(type) ?? []).filter(doc => open(doc.site)), movements: movements.filter(move => open(move.site)), storages: storages.filter(row => open(row.site)) };
}
