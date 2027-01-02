import { breakdownMessage, breakdownOf } from './vehicle-breakdowns.mjs';
// Vehicle fuel issue (E11) on the Diesel Issue Register form: the shape of an entry made on that form, and the masters
// the form works with — the Pulse Equipment and Driver Masters, the Storage Location Master and the stock in each storage.
import { byId } from './catalog.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySites, entrySiteDirectory } from './entry-sites.mjs';
import { masterRows } from './live-masters.mjs';
import { lotsAt, available } from './transfer-stock.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { documentTypeField } from './document-types.mjs';
import { personById } from './assets/driver-ids.js';

export const fuelIssueSources = ['Manual Entry', 'Scan & Review'];
export const fuelIssueShifts = ['Morning', 'Evening', 'Night'];
const text = (key, label, optional = false) => ({ key, label, type: 'text', optional });
const number = (key, label, optional = false) => ({ key, label, type: 'number', optional });
const pick = (key, label, options, optional = false) => ({ key, label, type: 'select', options, optional });

// The fields of an entry made on the Diesel Issue Register form. Entries made on the earlier form keep their own fields.
// Built when first asked for: the catalog and the entry rules import each other through this module.
let definition;
export const fuelIssueDefinition = () => definition ??= Object.freeze({
  ...byId.E11,
  fields: [
    pick('source', 'Entered on', fuelIssueSources), documentTypeField('E11'), text('location', 'Location'), pick('shift', 'Shift', fuelIssueShifts),
    text('vehicle', 'Vehicle No.'), text('driver', 'Driver Name', true), number('kmr', 'KMR (Closing)', true), number('hmr', 'HMR (Closing)', true),
    text('storage', 'Storage Location'), number('litres', 'Diesel Quantity (L)'), number('closingMeter', 'Closing Meter Reading', true), text('remarks', 'Remark', true),
    text('cardSerial', 'Card S.No.', true), text('flags', 'Checks on review', true), text('time', 'Time', true), text('group', 'Equipment group', true), text('override', 'Accepted with reason', true),
    text('reviewedBy', 'Reviewed by', true), text('register', 'Issue register', true),
    text('secondFillReason', 'Reason for second filling', true),
  ],
});

export const isFuelIssueData = (type, data) => type === 'E11' && Boolean(data) && typeof data === 'object' && fuelIssueSources.includes(data.source);
export const isFuelIssue = doc => isFuelIssueData(doc?.type, doc?.data);

// Vehicle numbers are matched without spaces, dashes or case: "v 335", "V-335" and "V335" are one vehicle.
// A supervisor's fuel issue waits in this status until the office posts it. It already holds its litres and readings.
export const pendingPosting = 'Pending posting';
export const inBooks = doc => doc.status === 'Posted' || doc.status === pendingPosting;
export const plate = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const clean = value => String(value ?? '').trim();

// The Equipment Master from Pulse as the form offers it, each vehicle with the driver who last drove it in the Driver Master.
// Each machine's fuel tank capacity from the Cost Centre / Vehicle Master, by fleet number and registration.
export function tankCapacities(rows = []) {
  const found = new Map();
  for (const row of rows) {
    const litres = Number(row?.['Fuel tank capacity (L)']);
    if (!(litres > 0)) continue;
    for (const name of [row['Fleet No.'], row['Registration No.']]) { const key = plate(name); if (key && !found.has(key)) found.set(key, litres); }
  }
  return found;
}
export function fleetVehicles(equipment = [], drivers = [], capacities = new Map()) {
  // Every driver the Driver Master links to a vehicle, the latest first.
  const crews = new Map();
  for (const driver of drivers ?? []) {
    const key = plate(driver?.vehicle), name = clean(driver?.name);
    if (!key || !name) continue;
    crews.set(key, [...(crews.get(key) ?? []), driver]);
  }
  for (const list of crews.values()) list.sort((a, b) => clean(b.lastDate).localeCompare(clean(a.lastDate)));
  // A vehicle's drivers by its door number or registration, the latest logbook date first.
  const crewOf = (...keys) => [...new Set(keys.flatMap(key => (key ? crews.get(key) ?? [] : []))
    .sort((a, b) => clean(b.lastDate).localeCompare(clean(a.lastDate))).map(driver => clean(driver.name)))];
  // Pulse keeps a door number as "V335 - 2330926" (vehicle code - engine number); the card says V335. The code before
  // " - " is the vehicle's number in Diesel, unless two vehicles share it: then the full door number is kept.
  // "V513-94998" (no spaces) is read the same as "V513 - 94998"; a door that is a registration (MH-34-AB-1234) is not split.
  const codeOf = door => { const text = clean(door), tight = /^([A-Za-z]{1,4}\d{1,5})\s*-\s*\d+$/.exec(text); return tight ? tight[1] : text.split(/\s+-\s+/)[0]; };
  const codes = new Map();
  for (const row of equipment ?? []) { const code = plate(codeOf(row?.door)); if (code) codes.set(code, (codes.get(code) ?? 0) + 1); }
  const seen = new Set(), list = [];
  for (const row of equipment ?? []) {
    const door = clean(row?.door), code = codeOf(door), unique = code && codes.get(plate(code)) === 1;
    const no = (unique ? code : door) || clean(row?.reg), key = plate(no);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const reg = clean(row.reg), full = door && plate(door) !== key ? door : '';
    const drvs = crewOf(key, plate(reg), plate(full)), driver = drvs.length ? { name: drvs[0] } : undefined;
    list.push({ no, full, reg: plate(reg) && plate(reg) !== key ? reg : '', type: clean(row.category) || clean(row.group) || clean(row.equipmentName),
      name: clean(row.equipmentName), loc: clean(row.currentLocation), drv: clean(driver?.name), drvs,
      cap: capacities.get(key) ?? (full ? capacities.get(plate(full)) : undefined) ?? (reg ? capacities.get(plate(reg)) : undefined) ?? null });
  }
  return list.sort((a, b) => a.no.localeCompare(b.no, 'en', { numeric: true }));
}
// The same site, however Pulse spells it (Sasti OC, SASTI, Sasti).
export const sameLocation = (a, b) => canonicalSite(clean(a)) === canonicalSite(clean(b));
export const findVehicle = (vehicles, value) => {
  const key = plate(value);
  return key ? vehicles.find(vehicle => plate(vehicle.no) === key || (vehicle.full && plate(vehicle.full) === key) || (vehicle.reg && plate(vehicle.reg) === key)) : undefined;
};
// [employee ID, name] of everyone in the lists given, each ID once: the Driver Master's name comes before the Employee Master's.
export function peopleById(...lists) {
  const found = new Map();
  for (const row of lists.flatMap(list => list ?? [])) { const id = clean(row?.empId), name = clean(row?.name); if (id && name && !found.has(plate(id))) found.set(plate(id), [id, name]); }
  return [...found.values()];
}
export const driverNames = drivers => [...new Set((drivers ?? []).map(driver => clean(driver?.name)).filter(Boolean))].sort((a, b) => a.localeCompare(b));

// The locations the person may choose, by their names.
// A person held to one site for fuel issues (fuelSite) has that one alone; a list of sites, those alone.
export const fuelSiteOpen = (actor, site) => {
  const name = canonicalSite(entrySites.find(row => row.site === site)?.name ?? site);
  return !actor.fuelSite || [actor.fuelSite].flat().some(own => canonicalSite(own) === name);
};
export const fuelLocations = actor => entrySiteDirectory(actor).map(row => row.name).filter(name => fuelSiteOpen(actor, name));

// Storage locations of a location, from the Storage Location Master, with the stock in each.
// As on the GRN, every active storage is offered when the location has none listed.
export function fuelStorages(location, stock = {}) {
  const key = canonicalSite(entrySites.find(row => row.site === location)?.name ?? location);
  const active = masterRows('storage-location-master').filter(row => row.Status !== 'Inactive' && row['Storage Loc Code']);
  const here = active.filter(row => canonicalSite(row.Location) === key);
  return (here.length ? here : active).map(row => {
    const code = clean(row['Storage Loc Code']), name = clean(row['Storage Loc. Name']);
    return { code, listed: here.length > 0, name: name && name !== code ? name : '', kind: clean(row['Storage type']) || (row['Is Tank'] === 'Yes' ? 'Tank' : 'Storage'),
      reg: clean(row['Bowser registration No.']), loc: clean(row.Location), cap: Number(row['Capacity (L)']) || 0,
      stock: available(lotsAt(stock, location, code)),
      // The GRN lots in this storage, oldest first, so the page can price an issue the way saving does.
      lots: lotsAt(stock, location, code).map(lot => ({ ref: lot.ref, qty: lot.qty, rate: lot.rate })) };
  });
}

const latestFirst = (a, b) => String(b.day).localeCompare(String(a.day)) || String(b.created ?? '').localeCompare(String(a.created ?? ''));
// The last KMR and HMR recorded for each vehicle on this form, for the page.
export function lastReadings(issues) {
  const last = {};
  for (const doc of [...issues].sort(latestFirst)) {
    const key = plate(doc.data.vehicle), seen = (last[key] ??= {});
    for (const meter of ['kmr', 'hmr']) if (doc.data[meter] !== undefined && seen[meter] === undefined) {
      seen[meter] = doc.data[meter]; seen[meter + 'At'] = doc.day; seen[meter + 'No'] = formatIndentNumber(doc.number);
    }
  }
  return last;
}
// The first KMR and HMR recorded for each vehicle in these fills: what an older entry must stay below. `Ov` marks one
// that was accepted with a reason.
export function nextReadings(issues) {
  const next = {};
  for (const doc of [...issues].sort((a, b) => latestFirst(b, a))) {
    const seen = (next[plate(doc.data.vehicle)] ??= {});
    for (const meter of ['kmr', 'hmr']) if (doc.data[meter] !== undefined && seen[meter] === undefined) {
      seen[meter] = doc.data[meter]; seen[meter + 'At'] = doc.day; if (doc.data.override) seen[meter + 'Ov'] = true;
    }
  }
  return next;
}

// An entry as the Entries This Shift list shows it.
export function shiftRow(doc) {
  const d = doc.data, r = doc.result ?? {};
  const run = [r.runKm !== undefined ? r.runKm + ' km' : '', r.runHr !== undefined ? r.runHr + ' hr' : ''].filter(Boolean);
  const avg = [r.kmPerLitre !== undefined ? r.kmPerLitre + ' km/L' : '', r.litresPerHour !== undefined ? r.litresPerHour + ' L/hr' : ''].filter(Boolean);
  return { id: doc.id, no: formatIndentNumber(doc.number), at: doc.created, time: d.time ?? '', loc: d.location, date: doc.day, shift: d.shift,
    veh: d.vehicle, drv: d.driver, kmr: d.kmr ?? null, hmr: d.hmr ?? null, run: run.join(' · '), avg: avg.join(' · '), qty: d.litres,
    rate: r.rate ?? null, amount: r.value ?? null, store: d.storage,
    pending: doc.status === pendingPosting ? true : undefined, ov: d.override ? true : undefined, rm: [d.source !== 'Scan & Review' ? d.override : '', d.remarks].filter(Boolean).join(' · '), source: d.source, scanned: d.source === 'Scan & Review' ? true : undefined, voucher: r.voucher ? { id: r.voucher.id, no: r.voucher.number } : null };
}

// What is checked against the masters before an entry is saved, and the vehicle number as the Equipment Master writes it.
export function checkFuelIssue(actor, data, vehicles, breakdowns = [], people = []) {
  const fail = message => { throw Error(message); };
  const location = clean(data.location);
  if (!location) fail('Select the location.');
  if (!fuelLocations(actor).includes(location)) fail(location + ' is not one of your locations. Select a listed location.');
  const storage = clean(data.storage);
  if (!storage) fail('Select the storage location (bowser or tank) the diesel is issued from.');
  if (!fuelStorages(location).some(place => place.code === storage)) fail('Storage location ' + storage + ' is not listed for ' + location + ' in the Storage Location Master. Select a listed bowser or tank.');
  const vehicle = clean(data.vehicle);
  if (!vehicle) fail('Enter the vehicle number.');
  const found = findVehicle(vehicles, vehicle);
  // The breakdowns given here are those that stop the issue: open for more than 24 hours and not allowed by an OTP.
  const down = breakdownOf(vehicle, breakdowns, found?.reg ?? found?.no ?? '');
  if (down) fail(breakdownMessage(vehicle, down));
  if (!found && !clean(data.override)) {
    if (!vehicles.length) fail('Diesel has no copy of the Equipment Master from Pulse yet, so ' + vehicle + ' cannot be checked. Open Master Data, then Equipment Master, once, and save again.');
    fail(vehicle + ' is not in the Equipment Master from Pulse. Check the vehicle number, or ask for it to be added in Pulse.');
  }
  // Only the location's own vehicles: the Current location in the Equipment Master must be this location.
  if (found && !clean(data.override)) {
    if (!found.loc) fail(found.no + ' has no Current location in the Equipment Master, so it cannot be issued diesel. Set its Current location in the Equipment Master, then save again.');
    if (!sameLocation(found.loc, location)) fail(found.no + ' is at ' + found.loc + ' in the Equipment Master, not ' + location + '. Choose a ' + location + ' vehicle, or update its Current location in the Equipment Master.');
  }
  // An employee ID typed as the driver is saved as that person's name.
  const person = personById(people, data.driver);
  return { ...data, location, storage, vehicle: found ? found.no : vehicle, ...(person ? { driver: person.name } : {}) };
}
