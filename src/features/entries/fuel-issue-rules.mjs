// The rules for a Vehicle fuel issue made on the Diesel Issue Register form.
// The diesel comes out of the chosen storage location's stock, oldest GRN lot first, and the vehicle's meter must move forward.
import { requireValue as check, round } from './entry-rules.mjs';
import { transferStock, lotsAt, takeLots, available } from './transfer-stock.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { isFuelIssue, plate } from './fuel-issue-masters.mjs';

const litres = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' L';
const reading = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const dmy = day => String(day ?? '').split('-').reverse().join('-');
const two = value => Math.round(value * 100) / 100;

export function fuelIssueRules(d, c) {
  const doc = c.doc, key = plate(d.vehicle);
  check(d.litres > 0, 'Enter the diesel quantity in litres.');
  check(d.source !== 'Manual Entry' || d.driver, 'Enter the driver name.');
  check(d.kmr !== undefined || d.hmr !== undefined || d.override, 'Enter the KMR or the HMR of ' + d.vehicle + '.');
  // The vehicle's earlier fills on this form, up to this entry's date.
  const earlier = c.all.filter(row => row.id !== doc.id && row.status === 'Posted' && isFuelIssue(row) && plate(row.data.vehicle) === key
    && (row.day < doc.day || (row.day === doc.day && String(row.created ?? '') <= String(doc.created ?? ''))))
    .sort((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.created ?? '').localeCompare(String(b.created ?? '')));
  const last = meter => earlier.findLast(row => row.data[meter] !== undefined);
  const lastKmr = last('kmr'), lastHmr = last('hmr');
  for (const [meter, label, previous] of [['kmr', 'KMR', lastKmr], ['hmr', 'HMR', lastHmr]]) {
    if (d[meter] === undefined || !previous || d.override) continue;
    check(d[meter] > previous.data[meter], label + ' ' + reading(d[meter]) + ' of ' + d.vehicle + ' must be above its last closing ' + label + ' ' + reading(previous.data[meter])
      + ', recorded on ' + dmy(previous.day) + ' in ' + formatIndentNumber(previous.number) + '. Check the reading.');
  }
  // Stock in a storage location is what GRNs and transfers put into it, less what has been issued from it.
  const lots = lotsAt(transferStock(c.all, { exclude: doc.id }), d.location, d.storage), stock = available(lots);
  check(d.litres <= stock, 'Not enough stock in ' + d.storage + ': ' + litres(d.litres) + ' is to be issued but ' + litres(stock) + ' is available. '
    + 'Stock here is what GRNs and transfers put into this storage, less what has been issued from it.');
  const taken = takeLots(lots, d.litres);
  const runKm = d.kmr !== undefined && lastKmr && d.kmr > lastKmr.data.kmr ? round(d.kmr - lastKmr.data.kmr) : undefined;
  const runHr = d.hmr !== undefined && lastHmr && d.hmr > lastHmr.data.hmr ? round(d.hmr - lastHmr.data.hmr) : undefined;
  return {
    litres: d.litres, location: d.location, storage: d.storage, vehicle: d.vehicle, lots: taken.taken, value: taken.value, rate: taken.rate,
    stockBefore: stock, stockAfter: round(stock - d.litres),
    ...(lastKmr ? { lastKmr: lastKmr.data.kmr } : {}), ...(lastHmr ? { lastHmr: lastHmr.data.hmr } : {}),
    ...(runKm !== undefined ? { runKm, kmPerLitre: two(runKm / d.litres) } : {}),
    ...(runHr !== undefined ? { runHr, litresPerHour: two(d.litres / runHr) } : {}),
    approvals: [],
  };
}
