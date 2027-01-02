// The rules for a Vehicle fuel issue made on the Diesel Issue Register form.
// The diesel comes out of the chosen storage location's stock, oldest GRN lot first, and the vehicle's meter must move forward.
import { requireValue as check, round } from './entry-rules.mjs';
import { transferStock, lotsAt, takeLots, available } from './transfer-stock.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { inBooks, isFuelIssue, plate } from './fuel-issue-masters.mjs';

const litres = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' L';
const reading = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const dmy = day => String(day ?? '').split('-').reverse().join('-');
const two = value => Math.round(value * 100) / 100;

// The other fills of a vehicle before and after a place in time (a date, then the order they were made that day), oldest first.
export const inOrder = (a, b) => String(a.day).localeCompare(String(b.day)) || String(a.created ?? '').localeCompare(String(b.created ?? ''));
export function fillsAround(rows, { id, key, day, created }) {
  const fills = rows.filter(row => row.id !== id && inBooks(row) && isFuelIssue(row) && plate(row.data.vehicle) === key).sort(inOrder);
  const isBefore = row => row.day < day || (row.day === day && String(row.created ?? '') <= String(created ?? ''));
  return { earlier: fills.filter(isBefore), later: fills.filter(row => !isBefore(row)) };
}
// The last readings of a fill, and its running and average worked out from them.
export const runKeys = ['lastKmr', 'lastHmr', 'runKm', 'kmPerLitre', 'runHr', 'litresPerHour'];
export function runFigures(d, earlier) {
  const last = meter => earlier.findLast(row => row.data[meter] !== undefined)?.data[meter], lastKmr = last('kmr'), lastHmr = last('hmr');
  const runKm = d.kmr !== undefined && lastKmr !== undefined && d.kmr > lastKmr ? round(d.kmr - lastKmr) : undefined;
  const runHr = d.hmr !== undefined && lastHmr !== undefined && d.hmr > lastHmr ? round(d.hmr - lastHmr) : undefined;
  return { ...(lastKmr !== undefined ? { lastKmr } : {}), ...(lastHmr !== undefined ? { lastHmr } : {}),
    ...(runKm !== undefined ? { runKm, kmPerLitre: two(runKm / d.litres) } : {}), ...(runHr !== undefined ? { runHr, litresPerHour: two(d.litres / runHr) } : {}) };
}

export function fuelIssueRules(d, c) {
  const doc = c.doc, key = plate(d.vehicle);
  check(d.litres > 0, 'Enter the diesel quantity in litres.');
  check(d.kmr !== undefined || d.hmr !== undefined || d.override, 'Enter the KMR or the HMR of ' + d.vehicle + '.');
  // The vehicle's earlier fills on this form, up to this entry's date.
  const { earlier, later } = fillsAround(c.all, { id: doc.id, key, day: doc.day, created: doc.created });
  const last = meter => earlier.findLast(row => row.data[meter] !== undefined);
  const lastKmr = last('kmr'), lastHmr = last('hmr');
  for (const [meter, label, previous] of [['kmr', 'KMR', lastKmr], ['hmr', 'HMR', lastHmr]]) {
    if (d[meter] === undefined || !previous || d.override) continue;
    check(d[meter] > previous.data[meter], label + ' ' + reading(d[meter]) + ' of ' + d.vehicle + ' must be above its last closing ' + label + ' ' + reading(previous.data[meter])
      + ', recorded on ' + dmy(previous.day) + ' in ' + formatIndentNumber(previous.number) + '. Check the reading.');
  }
  // An entry for an older date must also stay below the vehicle's next reading. A next reading that was accepted with a
  // reason (a new meter, say) says nothing about this one.
  for (const [meter, label] of [['kmr', 'KMR'], ['hmr', 'HMR']]) {
    const next = later.find(row => row.data[meter] !== undefined);
    if (d[meter] === undefined || !next || d.override || next.data.override) continue;
    check(d[meter] < next.data[meter], label + ' ' + reading(d[meter]) + ' of ' + d.vehicle + ' must be below its next ' + label + ' ' + reading(next.data[meter])
      + ', recorded on ' + dmy(next.day) + ' in ' + formatIndentNumber(next.number) + '. Check the reading. If the later one is wrong, correct it first.');
  }
  // Stock in a storage location is what GRNs and transfers put into it, less what has been issued from it.
  // A supervisor's entry only waits for the office: its stock is asked for, and taken, when it is posted (owner, 02-01-2027).
  const lots = doc.waits ? [] : lotsAt(transferStock(c.all, { exclude: doc.id }), d.location, d.storage), stock = available(lots);
  check(doc.waits || d.litres <= stock, 'Not enough stock in ' + d.storage + ': ' + litres(d.litres) + ' is to be issued but ' + litres(stock) + ' is available. '
    + 'Stock here is what GRNs and transfers put into this storage, less what has been issued from it.');
  // A second filling of the same vehicle in the same shift and date needs a reason; it is kept and shown for review.
  // A shift's stock card (Scan & Review) posts its whole sheet at once, so its second fillings are marked for review.
  const shiftOf = row => row.data.shift ?? (() => { try { return JSON.parse(row.data.register ?? '{}').shift; } catch { return undefined; } })();
  const shift = shiftOf({ data: d });
  let secondFill;
  if (shift) {
    const before = c.all.filter(row => row.id !== doc.id && inBooks(row) && isFuelIssue(row) && plate(row.data.vehicle) === key && row.day === doc.day && shiftOf(row) === shift)
      .sort((a, b) => String(a.created ?? '').localeCompare(String(b.created ?? '')));
    if (before.length) {
      // A second filling in the same shift is saved without asking for a reason; the earlier filling is kept on it for review.
      const first = before[0], reason = String(d.secondFillReason ?? '').trim() || (d.source === 'Scan & Review' ? 'Posted from the shift stock card' : 'Second filling in the shift');
      secondFill = { reason, earlier: formatIndentNumber(first.number), earlierLitres: first.data.litres, count: before.length + 1 };
    }
  }
  const taken = doc.waits ? null : takeLots(lots, d.litres);
  return {
    litres: d.litres, location: d.location, storage: d.storage, vehicle: d.vehicle,
    ...(taken ? { lots: taken.taken, value: taken.value, rate: taken.rate, stockBefore: stock, stockAfter: round(stock - d.litres) } : {}),
    ...runFigures(d, earlier),
    ...(secondFill ? { secondFill } : {}),
    approvals: [],
  };
}
