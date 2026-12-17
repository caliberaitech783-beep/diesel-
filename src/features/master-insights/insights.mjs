import { canonicalSite } from '../pulse-masters/site-names.mjs';
import '../theme/assets/smart-search.js';

// Read-only views over the masters: what each record still lacks, what each site has, and what does not agree.
const text = value => String(value ?? '').trim();
const lower = value => text(value).normalize('NFKC').toLowerCase();
// Every spelling of a site that Pulse recognises is one site.
export const siteKey = canonicalSite;

// Required fields of a master form that a record leaves empty.
export function missingFields(definition, values = {}) {
  return definition.fields.filter(field => field.required && !field.readOnly
    && !(field.controlKey === 'calibration-chart' && values['Storage type'] !== 'UG tank')
    && (values[field.key] === undefined || values[field.key] === null || values[field.key] === ''))
    .map(field => field.key);
}

// Narrows to rows whose chosen column (or any column) contains every search word, then orders them.
export function filterAndSort(rows, columns, read, { search = '', by = '', sort = '', descending = false } = {}) {
  const words = lower(search).split(/\s+/).filter(Boolean);
  const keys = columns.includes(by) ? [by] : columns;
  let found = words.length ? rows.filter(row => globalThis.dieselSmart.match(keys.map(key => read(row, key)).join(' '), search)) : rows;
  if (columns.includes(sort)) {
    const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    found = [...found].sort((first, second) => {
      const a = text(read(first, sort)), b = text(read(second, sort));
      // Empty values go last in either direction.
      if (!a || !b) return a ? -1 : b ? 1 : 0;
      return descending ? order.compare(b, a) : order.compare(a, b);
    });
  }
  return found;
}

const tally = (rows, read) => {
  const counts = new Map();
  for (const row of rows) {
    const key = siteKey(read(row));
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
};

// One row per Pulse site: what Diesel already holds for it and what it still lacks.
export function siteChecklist({ sites = [], equipment = [], drivers = [], shifts = [], storage = [] }) {
  const counts = {
    equipment: tally(equipment, row => row.currentLocation), drivers: tally(drivers, row => row.site),
    shifts: tally(shifts.filter(row => lower(row.status) !== 'inactive'), row => row.site),
    storage: tally(storage.filter(row => lower(row.values?.Status) !== 'inactive'), row => row.values?.Location),
  };
  return sites.map(site => {
    const key = siteKey(site.name);
    const row = { site: site.name, region: site.regionCode || site.region,
      equipment: counts.equipment.get(key) ?? 0, drivers: counts.drivers.get(key) ?? 0,
      shifts: counts.shifts.get(key) ?? 0, storage: counts.storage.get(key) ?? 0 };
    const missing = [['equipment', 'equipment'], ['drivers', 'drivers'], ['shifts', 'active shifts'], ['storage', 'storage locations']]
      .filter(([name]) => !row[name]).map(([, label]) => label);
    return { ...row, missing };
  });
}

const groups = (rows, read) => {
  const found = new Map();
  for (const row of rows) {
    const key = lower(read(row));
    if (key) found.set(key, [...(found.get(key) ?? []), row]);
  }
  return [...found.values()];
};

// Duplicates and records that point at a site Pulse does not list.
export function dataChecks({ sites = [], equipment = [], drivers = [], shifts = [], storage = [], accounts = [] }) {
  const known = new Set(sites.map(site => siteKey(site.name)));
  const unknownSite = value => text(value) && !known.has(siteKey(value));
  const repeated = (rows, read, minimum = 2) => groups(rows, read).filter(group => group.length >= minimum);
  // Where a record is opened to correct it: its master's list, already searched for that record.
  const inStorage = code => '/master-data?' + new URLSearchParams({ master: 'storage-location-master', q: code });
  const inAccounts = code => '/master-data?' + new URLSearchParams({ master: 'account-master', q: code });
  const inPulse = (master, value) => '/pulse-masters?' + new URLSearchParams({ master, q: value });
  const equipmentName = row => row.door || row.reg || row.equipmentName;
  const storageMaster = ['Storage Location Master', '/master-data?master=storage-location-master'];
  // Each finding is { text, href, site }: what is shown, where it is corrected, and the site it belongs to. impact says
  // what a finding costs: high blocks diesel work (fills, stock limits, shifts), medium splits one thing in two, low is tidy-up.
  const checks = [
    { title: 'Storage locations that share a short name', impact: 'low', help: 'Two tanks or bowsers under one short name are easy to confuse at issue time.', group: 'Storage', master: storageMaster,
      found: repeated(storage, row => row.values?.['Short Name']).map(group => ({ href: inStorage(group[0].code), site: text(group[0].values.Location),
        text: group[0].values['Short Name'] + ': ' + group.map(row => row.name + ' (' + text(row.values.Location) + ')').join(', ') })) },
    { title: 'Storage locations at a site that is not in the Location Master', impact: 'high', help: 'Add the site in Pulse, or correct the Location on the storage record.', group: 'Storage', master: storageMaster,
      found: storage.filter(row => unknownSite(row.values?.Location)).map(row => ({ href: inStorage(row.code), site: text(row.values.Location),
        text: row.code + ' · ' + row.name + ' — ' + text(row.values.Location) })) },
    { title: 'Storage locations with no capacity', impact: 'high', help: 'Stock limits cannot be checked without a capacity.', group: 'Storage', master: storageMaster,
      found: storage.filter(row => !(Number(row.values?.['Capacity (L)']) > 0)).map(row => ({ href: inStorage(row.code), site: text(row.values?.Location), text: row.code + ' · ' + row.name })) },
    { title: 'Equipment with no site, or a site that is not in the Location Master', impact: 'high', help: 'Correct the current location in Pulse.', group: 'Equipment', master: ['Equipment Master', '/pulse-masters?master=equipment'],
      found: equipment.filter(row => !text(row.currentLocation) || unknownSite(row.currentLocation))
        .map(row => ({ href: inPulse('equipment', equipmentName(row)), site: text(row.currentLocation), text: equipmentName(row) + ' — ' + (text(row.currentLocation) || 'no location') })) },
    { title: 'Equipment that shares a registration number', impact: 'medium', help: 'One vehicle should appear once in the Equipment Master.', group: 'Equipment', master: ['Equipment Master', '/pulse-masters?master=equipment'],
      found: repeated(equipment, row => text(row.reg).replace(/[^\p{L}\p{N}]/gu, '')).map(group => ({ href: inPulse('equipment', group[0].reg), site: text(group[0].currentLocation),
        text: group[0].reg + ': ' + group.map(row => (row.door || row.equipmentName) + ' (' + (text(row.currentLocation) || 'no location') + ')').join(', ') })) },
    { title: 'Drivers listed under more than one employee code', impact: 'medium', help: 'The same name with two ERP codes is usually one person entered twice.', group: 'Drivers', master: ['Driver Master', '/pulse-masters?master=driver'],
      found: repeated(drivers, row => row.name).filter(group => new Set(group.map(row => lower(row.empId))).size > 1)
        .map(group => ({ href: inPulse('driver', group[0].name), site: text(group[0].site),
          text: group[0].name + ': ' + group.map(row => row.empId + (row.site ? ' (' + row.site + ')' : '')).join(', ') })) },
    { title: 'Shifts for a site that is not in the Location Master', impact: 'high', help: 'Correct the site on the shift in Pulse.', group: 'Shifts', master: ['Shift Master', '/pulse-masters?master=shift'],
      found: shifts.filter(row => unknownSite(row.site)).map(row => ({ href: inPulse('shift', row.shiftName), site: text(row.site), text: row.shiftName + ' — ' + row.site })) },
    { title: 'Accounts that share a GST registration number', impact: 'medium', help: 'One supplier under two account codes splits its purchases and payments.', group: 'Accounts', master: ['Account Master', '/master-data?master=account-master'],
      found: repeated(accounts, row => row.values?.['Registration No.']).map(group => ({ href: inAccounts(group[0].code), site: '',
        text: group[0].values['Registration No.'] + ': ' + group.map(row => row.code + ' · ' + row.name).join(', ') })) },
  ];
  // items keeps the plain text of each finding; refs holds where it is opened and its site, in the same order.
  return checks.map(({ found, ...check }) => ({ ...check, items: found.map(row => row.text), refs: found.map(({ href, site }) => ({ href, site })), count: found.length }));
}


// Equipment counted by site and equipment category, with each site's drivers, shifts and storage alongside.
// Sites come from the Location Master first; a location equipment uses that the Location Master lacks still gets a row.
export function equipmentBySite({ sites = [], equipment = [], drivers = [], shifts = [], storage = [] }, maximumCategories = 12) {
  // LMVs and DG sets are counted under their own headings, whatever category the ERP files them in.
  const dgWord = /(^|[^a-z])(dg|d\.g\.?|genset|gen set|generator)([^a-z]|$)/i;
  const label = row => [row.group, row.category].some(value => lower(value) === 'lmv') ? 'LMV'
    : [row.group, row.category, row.itemName, row.equipmentName].some(value => dgWord.test(text(value))) ? 'DG set'
    : text(row.category) || 'Uncategorised';
  const totals = new Map();
  const noSite = row => { const key = siteKey(row.currentLocation); return !key || ['na', 'nil', 'none', 'null'].includes(key); };
  const placed = equipment.filter(row => !noSite(row));
  for (const row of placed) totals.set(label(row), (totals.get(label(row)) ?? 0) + 1);
  const ranked = [...totals].sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0])).map(([name]) => name);
  // LMV and DG set keep their own column even when they are small.
  const kept = ranked.length > maximumCategories
    ? [...new Set([...ranked.slice(0, maximumCategories - 1), ...ranked.filter(name => ['LMV', 'DG set'].includes(name))])] : ranked;
  const categories = kept.length < ranked.length ? [...ranked.filter(name => kept.includes(name)), 'Other'] : ranked;
  const column = row => categories.includes(label(row)) ? label(row) : 'Other';
  const rows = new Map(sites.map(site => [siteKey(site.name), { site: site.name, listed: true, counts: {}, total: 0 }]));
  // A blank or placeholder location ("-", "NA") is not a site: it gets no row and is reported as unplaced.
  const unplaced = equipment.length - placed.length;
  for (const row of placed) {
    const name = text(row.currentLocation);
    const key = siteKey(name);
    if (!rows.has(key)) rows.set(key, { site: name, listed: false, counts: {}, total: 0 });
    const entry = rows.get(key);
    entry.counts[column(row)] = (entry.counts[column(row)] ?? 0) + 1;
    entry.total += 1;
  }
  const others = Object.fromEntries(siteChecklist({ sites: [...rows.values()].map(row => ({ name: row.site })), drivers, shifts, storage })
    .map(row => [siteKey(row.site), row]));
  const list = [...rows.entries()].map(([key, row]) => ({ ...row, drivers: others[key]?.drivers ?? 0, shifts: others[key]?.shifts ?? 0, storage: others[key]?.storage ?? 0 }))
    .sort((first, second) => second.total - first.total || first.site.localeCompare(second.site));
  const sum = read => list.reduce((total, row) => total + read(row), 0);
  return { categories, rows: list, unplaced, total: { counts: Object.fromEntries(categories.map(name => [name, sum(row => row.counts[name] ?? 0)])),
    total: sum(row => row.total), drivers: sum(row => row.drivers), shifts: sum(row => row.shifts), storage: sum(row => row.storage) } };
}
