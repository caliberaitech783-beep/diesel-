// Diesel Chargeable Issue (E25): diesel given to an outside transporter and charged to them at the market rate (owner's
// note, 31-12-2026). The diesel leaves the chosen storage oldest GRN lot first, as a Vehicle fuel issue does. The voucher:
//   Transporter       Dr  quantity × market rate — the whole amount, to be recovered from their bill
//   INVENTORY DIESEL  Cr  the FIFO value of the litres
//   FUEL CONSUMPTION  Cr  what is charged above that value, or Dr what is charged below it
// It is made by the people who make Vehicle fuel issues, with the same rights, and a supervisor's waits for the office.
import { transferStock, lotsAt, takeLots, available } from './transfer-stock.mjs';
import { accountVendors } from './account-vendors.mjs';

export const chargeableType = 'E25', chargeableDocumentType = 'CHARGEABLE CONSUMPTION', fuelConsumptionAccount = 'FUEL CONSUMPTION';
const check = (test, message) => { if (!test) throw Error(message); };
const round = value => Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;
export const isChargeable = doc => doc?.type === chargeableType;
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const litres = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' L';
// The transporters of the Account Master, as the purchase order offers them.
export const chargeableTransporters = () => accountVendors.filter(vendor => vendor.vendorType === 'TRANSPORTER');

export function chargeableRule(d, c) {
  check(d.documentType === chargeableDocumentType, 'The Document Type of a Diesel Chargeable Issue is always ' + chargeableDocumentType + '. Refresh the page and try again.');
  check(chargeableTransporters().some(vendor => vendor.name === d.party), 'Transporter ' + d.party + ' is not in the Account Master as a transporter. Add the account with Vendor Type TRANSPORTER first, then make this entry.');
  check(String(d.vehicle).replace(/[^A-Za-z0-9]/g, '').length >= 4, 'Enter the full vehicle number.');
  check(d.litres > 0, 'Enter the diesel quantity in litres.');
  check(d.rate > 0, 'Enter the rate per litre.');
  const amount = money(d.litres * d.rate), base = { litres: d.litres, location: d.location, storage: d.storage, vehicle: d.vehicle, party: d.party, chargeRate: d.rate, amount, approvals: [] };
  // One that waits for the office takes its stock, and gets its cost, when it is posted.
  if (c.doc.waits) return base;
  const lots = lotsAt(transferStock(c.all, { exclude: c.doc.id }), d.location, d.storage), stock = available(lots);
  check(d.litres <= stock, 'Not enough stock in ' + d.storage + ': ' + litres(d.litres) + ' is to be issued but ' + litres(stock) + ' is available. '
    + 'Stock here is what GRNs and transfers put into this storage, less what has been issued from it.');
  const taken = takeLots(lots, d.litres);
  return { litres: d.litres, location: d.location, storage: d.storage, vehicle: d.vehicle, party: d.party, lots: taken.taken, value: taken.value, rate: taken.rate,
    chargeRate: d.rate, amount, difference: money(amount - taken.value), stockBefore: stock, stockAfter: round(stock - d.litres), approvals: [] };
}
