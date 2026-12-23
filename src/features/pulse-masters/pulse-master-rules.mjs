import { pulseMasters } from './pulse-master-catalog.mjs';
import { canonicalSite } from './site-names.mjs';
import { idKey, looksLikeId, sameId } from '../entries/assets/driver-ids.js';

const maximumRecords = 50_000;
const text = value => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim().slice(0, 1024);

// Keeps the listed columns of each Pulse master. A missing or malformed master rejects the whole copy.
export function readPulseMasters(payload) {
  const copy = {};
  for (const { slug, columns, optional } of pulseMasters) {
    const records = payload?.masters?.[slug] ?? (optional && payload?.masters ? [] : undefined);
    if (!Array.isArray(records) || records.length > maximumRecords) throw new Error('Pulse did not send the ' + slug + ' master.');
    copy[slug] = records.filter(record => record && typeof record === 'object')
      .map(record => Object.fromEntries(columns.map(([key]) => [key, text(record[key])])));
  }
  return copy;
}

// Rows a person adds by hand or from a file: the listed columns only, cleaned the same way as the Pulse copy.
export function readAddedRecords(master, rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('There are no records to add.');
  if (rows.length > 5000) throw new Error('Add up to 5,000 records at a time.');
  const records = rows.filter(row => row && typeof row === 'object')
    .map(row => Object.fromEntries(master.columns.map(([key]) => [key, text(row[key])])))
    .filter(record => Object.values(record).some(Boolean));
  const [key, label] = master.columns[0];
  if (!records.length || records.some(record => !record[key])) throw new Error('Every record needs ' + label + '.');
  return records;
}

// A site-assigned Master Data role sees its own site's equipment and people, however the site is spelt.
export function forSite(master, records, sites) {
  const keys = new Set((sites ?? []).map(canonicalSite).filter(Boolean));
  if (!master.siteColumn || !keys.size) return records;
  return records.filter(record => keys.has(canonicalSite(record[master.siteColumn])));
}

// The drivers of a site: those last in its logbook, and those the Employee Master posts there now. A driver moved to a
// new site is there before the first logbook line is.
export function driversForSite(master, drivers, employees, sites) {
  const last = forSite(master, drivers, sites);
  if (last.length === drivers.length) return drivers;
  const posted = new Set(forSite({ siteColumn: 'site' }, employees, sites).map(row => idKey(row.empId)).filter(Boolean)), kept = new Set(last);
  return drivers.filter(row => kept.has(row) || posted.has(idKey(row.empId)));
}

// Every word must be found somewhere in the record, in any order; spaces, dashes, dots and slashes are ignored, so
// "S-225", "s225" and "MH34 BZ5159" all find their vehicle.
const squash = value => String(value ?? '').toLowerCase().replace(/[\s\-./]+/g, '');
export function matching(master, records, search) {
  const words = String(search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return records;
  // Smart search (theme/assets/smart-search.js), best matches first.
  const textOf = record => master.columns.map(([key]) => record[key]).join(' ');
  const found = globalThis.dieselSmart.rank(records, textOf, search);
  if (master.columns[0][0] !== 'empId' || !looksLikeId(search)) return found;
  // An employee ID puts its person first, whether HR writes it CMPL1274, CMLL1274 or 1274.
  const person = records.filter(record => sameId(record.empId, search));
  // A spelling slip is not forgiven in an ID: CMPL12777 is another person, not a slip for CMPL22477.
  return [...person, ...found.filter(record => !person.includes(record)
    && (squash(textOf(record)).includes(squash(search)) || idKey(record.empId).includes(idKey(search))))];
}
// The quick filters of a master: its site column, then the columns it lists (category, status).
export const quickFilters = master => [...(master.siteColumn ? [[master.siteColumn, 'sites']] : []), ...(master.filters ?? [])];
export const filterParam = key => 'f_' + key;
