// Inventory opening: the diesel each storage location held on the day it moved from the old software to Pulse.
// One opening per storage location, entered by any Diesel user, no approval; it enters the stock book as the oldest lot.
import { canonicalSite } from '../pulse-masters/site-names.mjs';

export class OpeningError extends Error { constructor(message, status = 422) { super(message); this.status = status; } }
const check = (ok, message, status) => { if (!ok) throw new OpeningError(message, status); };
const text = value => String(value ?? '').trim();
const number = value => Number(String(value ?? '').replace(/,/g, '').trim());
export const openingUnits = ['L', 'KL'];
export const openingItem = 'Diesel (HSD BS VI)';
const round4 = value => Math.round((value + Number.EPSILON) * 1e4) / 1e4, round5 = value => Math.round((value + Number.EPSILON) * 1e5) / 1e5;
const money = value => Math.round((value + Number.EPSILON) * 100) / 100;

// Works out one line: quantity in its unit, rate per that unit, amount; litres and rate per litre for the stock book.
// Amount is quantity × rate; a typed amount with no rate gives the rate back.
export function openingFigures({ quantity, unit = 'L', rate, amount }) {
  const qty = number(quantity), typedRate = text(rate) === '' ? NaN : number(rate), typedAmount = text(amount) === '' ? NaN : number(amount);
  if (!(qty > 0)) return null;
  const perUnit = Number.isFinite(typedRate) ? typedRate : Number.isFinite(typedAmount) ? round5(typedAmount / qty) : NaN;
  if (!(perUnit > 0)) return null;
  const value = Number.isFinite(typedRate) || !Number.isFinite(typedAmount) ? money(qty * perUnit) : money(typedAmount);
  const litres = unit === 'KL' ? round4(qty * 1000) : round4(qty);
  return { quantity: round4(qty), unit, rate: round5(perUnit), amount: value, litres, rateLitre: round5(value / litres) };
}

// The name shown under Entered by: the person signed in. A site role's ID ("Jayant-entry-11") is shared by everyone working
// in that role, so it is never kept or shown as a name.
const sharedId = value => /-entry-(?:\d+|deputy)$/.test(String(value ?? ''));
const personName = actor => [actor?.employee?.name, actor?.requestedBy, actor?.person?.name, actor?.name, actor?.login, actor?.id]
  .map(text).find(name => name && !sharedId(name)) ?? '';
const named = row => {
  const shown = { ...row };
  for (const key of ['createdBy', 'updatedBy']) if (sharedId(shown[key])) shown[key] = '';
  return shown;
};

export function createInventoryOpenings(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS inventory_opening(site TEXT NOT NULL, storage TEXT NOT NULL, snapshot TEXT NOT NULL, PRIMARY KEY(site, storage));
    CREATE TABLE IF NOT EXISTS inventory_opening_history(seq INTEGER PRIMARY KEY, site TEXT NOT NULL, storage TEXT NOT NULL, snapshot TEXT, at TEXT NOT NULL, by TEXT);`);
  let version = 0, memo = null;
  const list = () => {
    if (memo?.version === version) return memo.rows;
    let rows;
    // A closed database (a store that has been shut) has no openings to give.
    try { rows = db.prepare('SELECT snapshot FROM inventory_opening ORDER BY site, storage').all().map(row => named(JSON.parse(row.snapshot))); } catch { return []; }
    memo = { version, rows };
    return rows;
  };
  const history = (site, storage, snapshot, by) => db.prepare('INSERT INTO inventory_opening_history(site,storage,snapshot,at,by) VALUES(?,?,?,?,?)')
    .run(site, storage, snapshot ? JSON.stringify(snapshot) : null, new Date().toISOString(), by ?? '');
  // Checks one line against the Storage Location Master; returns the record to keep.
  function line(input, { storages, today, firstMove }) {
    const location = text(input.location), code = text(input.storage);
    check(location, 'Choose the location.');
    check(code, 'Choose the storage location for ' + location + '.');
    const place = storages.find(row => row.code.toLowerCase() === code.toLowerCase() && (row.loc.toLowerCase() === location.toLowerCase() || row.site === canonicalSite(location)));
    check(place, code + ' is not an active storage location of ' + location + ' in the Storage Location Master.');
    const date = text(input.date);
    check(/^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)), 'Enter the opening date for ' + place.code + '.');
    check(!today || date <= today, 'The opening date for ' + place.code + ' cannot be after today.');
    const unit = openingUnits.includes(text(input.unit)) ? text(input.unit) : 'L';
    check(number(input.quantity) > 0, 'Enter a quantity above 0 for ' + place.code + '.');
    const figures = openingFigures({ quantity: input.quantity, unit, rate: input.rate, amount: input.amount });
    check(figures, 'Enter the rate or the amount for ' + place.code + '.');
    const first = firstMove(place.site, place.code);
    check(!first || date <= first, 'The opening date for ' + place.code + ' must be on or before its first movement in Pulse (' + (first ?? '').split('-').reverse().join('-') + ').');
    return { location: place.loc, site: place.site, storage: place.code, storageName: place.name, item: openingItem, date, ...figures, remarks: text(input.remarks).slice(0, 300) };
  }
  // Saves many lines at once (the form or an Excel upload); a line for a storage that has one replaces it.
  function save(rows, actor, context) {
    check(Array.isArray(rows) && rows.length, 'Add at least one opening line.');
    check(rows.length <= 2000, 'Upload at most 2000 lines at a time.');
    const kept = [], seen = new Set(), problems = [];
    rows.forEach((row, index) => {
      try {
        const record = line(row, context), key = record.site + '\u0000' + record.storage.toLowerCase();
        check(!seen.has(key), record.storage + ' appears twice: one opening per storage location.');
        seen.add(key); kept.push(record);
      } catch (error) { if (error instanceof OpeningError) problems.push('Line ' + (index + 1) + ': ' + error.message); else throw error; }
    });
    check(!problems.length, problems.slice(0, 12).join(' ') + (problems.length > 12 ? ' …and ' + (problems.length - 12) + ' more.' : ''));
    const at = new Date().toISOString(), by = personName(actor);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const record of kept) {
        const before = db.prepare('SELECT snapshot FROM inventory_opening WHERE site=? AND storage=?').get(record.site, record.storage);
        const was = before ? JSON.parse(before.snapshot) : null;
        const snapshot = { ...record, createdAt: was?.createdAt ?? at, createdBy: was?.createdBy ?? by, ...(was ? { updatedAt: at, updatedBy: by } : {}) };
        db.prepare('INSERT INTO inventory_opening VALUES(?,?,?) ON CONFLICT(site,storage) DO UPDATE SET snapshot=excluded.snapshot').run(record.site, record.storage, JSON.stringify(snapshot));
        history(record.site, record.storage, snapshot, by);
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    version++;
    return kept;
  }
  function remove(site, storage, actor) {
    const found = db.prepare('SELECT 1 FROM inventory_opening WHERE site=? AND storage=?').get(site, storage);
    check(found, 'That opening was already deleted.', 404);
    db.prepare('DELETE FROM inventory_opening WHERE site=? AND storage=?').run(site, storage);
    history(site, storage, null, personName(actor));
    version++;
  }
  return { list, save, remove, version: () => version };
}
