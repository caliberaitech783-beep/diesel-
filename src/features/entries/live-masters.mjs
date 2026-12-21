// Masters as the entry forms read them: the records people save in Diesel together with the company's built-in list.
// A newly saved record is offered in every form that uses its master; a saved record stands over the built-in one of
// the same code, and a deleted or inactive record is not offered.
import accounts from '../company-records/account-master-data.mjs';
import storageLocations from '../company-records/storage-location-master-data.mjs';
import documentTypes from '../company-records/document-type-master-data.mjs';

const builtIn = { 'account-master': [accounts, 'A/C Code'], 'storage-location-master': [storageLocations, 'Storage Loc Code'],
  // Each machine's fuel tank capacity, for the fuel issue register; there is no built-in list.
  'cost-centre-vehicle-master': [[], 'Fleet No.'],
  // The document types each module offers in its Document Type box.
  'document-type-master': [documentTypes, 'Document Type Name'] };
export const liveMasterSlugs = Object.keys(builtIn);
const saved = new Map(), listeners = new Set();
const text = value => String(value ?? '').trim();
const one = value => Array.isArray(value) ? (value.find(item => text(item)) ?? '') : value;
const key = value => text(value).toLowerCase();

// The rows of a master: one flat object per record, keyed by the master's own headings.
export function masterRows(slug) {
  const [company, codeField] = builtIn[slug], records = saved.get(slug) ?? [];
  const replaced = new Set(records.map(record => key(record.code ?? one(record.values?.[codeField]))).filter(Boolean));
  const own = records.filter(record => record?.values && record.status !== 'deleted')
    .map(record => Object.fromEntries(Object.entries(record.values).map(([field, value]) => [field, one(value)])));
  return [...own, ...company.filter(row => !replaced.has(key(row[codeField])))];
}
// The saved records of a master, as read from Diesel. Forms that keep a list of their own are told to rebuild it.
export function setSavedMaster(slug, records) {
  if (!builtIn[slug] || !Array.isArray(records)) return;
  saved.set(slug, records);
  for (const rebuild of listeners) rebuild(slug);
}
export const onMasterChange = rebuild => { listeners.add(rebuild); };

// Read the saved records again, at most once every few seconds however many pages are opened.
let last = 0, running = null;
export async function refreshLiveMasters(read, { every = 10_000, now = Date.now() } = {}) {
  if (!read || now - last < every) return running ?? undefined;
  last = now;
  running = Promise.all(liveMasterSlugs.map(async slug => { try { setSavedMaster(slug, await read(slug)); } catch { /* The last list read stays in use. */ } }))
    .finally(() => { running = null; });
  return running;
}
