// Vehicles under breakdown in BDMS (Pulse), for the Vehicle Fuel Issue: a vehicle whose breakdown has been open (Open,
// In progress, Awaiting parts) for more than 24 hours gets diesel only with an OTP. Diesel keeps a copy for one minute and
// refreshes it in the background; if BDMS cannot be reached, fuel issue goes on as before rather than stopping the pump.
const plate = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

let reader = null, copy = [], readAt = 0, pending = null;
const ttl = 60_000;

export function setBreakdownReader(read) { reader = read; copy = []; readAt = 0; }

async function refresh() {
  if (!reader) return copy;
  pending ??= Promise.resolve().then(reader).then(rows => { if (Array.isArray(rows)) { copy = rows; readAt = Date.now(); } })
    .catch(() => {}).finally(() => { pending = null; });
  return pending;
}

// For the form: a copy of the last ten minutes answers at once and is read again behind the page. Saving uses the list below.
export async function recentBreakdowns() {
  if (!reader || Date.now() - readAt > 10 * ttl) return currentBreakdowns();
  if (Date.now() - readAt > ttl) void refresh();
  return copy;
}

// The list as it stands now, fetched first when it is more than a minute old (waiting at most 4 seconds).
export async function currentBreakdowns() {
  if (reader && Date.now() - readAt > ttl) await Promise.race([refresh(), new Promise(resolve => setTimeout(resolve, 4000).unref?.())]);
  return copy;
}

const dmy = value => /^\d{4}-\d{2}-\d{2}/.test(value ?? '') ? String(value).slice(0, 10).split('-').reverse().join('-') : '';

// The open breakdown of a vehicle, by its door or registration number however it is written.
export function breakdownOf(vehicle, list = copy, registration = '') {
  const keys = new Set([plate(vehicle), plate(registration)].filter(Boolean));
  return list.find(row => keys.has(plate(row.door)) || keys.has(plate(row.reg)));
}

// The breakdowns that need the OTP: open for more than 24 hours, counted from their start in BDMS, the oldest first. One
// whose start BDMS does not say needs it too.
const otpAfter = 24 * 60 * 60_000;
export const breakdownsNeedingOtp = (list = copy, now = Date.now()) => list.filter(row => !(now - Date.parse(row.since) <= otpAfter))
  .sort((a, b) => String(a.since ?? '').localeCompare(String(b.since ?? '')));

export const breakdownMessage = (vehicle, row) => 'Fuel not issued: ' + vehicle + ' is under breakdown in BDMS'
  + (row.since ? ' since ' + dmy(row.since) : '') + (row.reference ? ' (request ' + row.reference + (row.status ? ', ' + row.status : '') + ')' : '')
  + '. Fuel can be issued once BDMS releases the vehicle from breakdown.';

// For tests.
export const _setBreakdowns = rows => { copy = rows; readAt = Date.now(); };
