// The accounting entry of a posted Vehicle fuel issue, posted by Pulse as a Consumption voucher (as in the ERP):
//   CONSUMPTION DIESEL Dr, INVENTORY DIESEL Cr, for the FIFO value of the litres issued.
// Narration: Being Towards CONSUMPTION issue of DIESEL (HSD BS VI) . Qty 131.000 @ Rate 124.25 per Issue Slip No. … Dt dd-mm-yyyy
import { inventoryAccount, storeSite } from './branch-vouchers.mjs';
import { consumptionAccount } from './journal-voucher.mjs';
import { formatIndentNumber } from './indent-details.mjs';

const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const dmy = day => String(day ?? '').slice(0, 10).split('-').reverse().join('-');

export function consumptionVoucher(issue) {
  const d = issue.data ?? {}, r = issue.result ?? {}, litres = Number(r.litres ?? d.litres);
  const amount = money(r.value);
  if (!(litres > 0)) return { missing: 'the fuel issue has no litres' };
  if (!(amount > 0)) return { missing: 'the litres issued have no FIFO rate (no priced stock in that storage)' };
  const rate = Math.round(amount / litres * 100) / 100, number = formatIndentNumber(issue.number || '');
  const item = String(d.item ?? 'DIESEL (HSD BS VI)').replace(/^\s*\d+\s*·\s*/, '').toUpperCase();
  const lines = [{ side: 'Dr', account: consumptionAccount, amount }, { side: 'Cr', account: inventoryAccount, amount }];
  const location = d.location ?? r.location ?? issue.site;
  const narration = 'Being Towards CONSUMPTION issue of ' + item + ' . Qty ' + litres.toFixed(3) + ' @ Rate ' + rate.toFixed(2)
    + ' per Issue Slip No. ' + number + ' Dt ' + dmy(issue.day) + (d.vehicle ? ' · Vehicle ' + d.vehicle : '');
  return { site: storeSite(location), day: issue.day,
    data: { location, voucherType: 'Consumption', autoRef: number, narration, lines, issue: issue.id },
    result: { voucherType: 'Consumption', location, lines, total: amount, issue: issue.id, approvals: [] } };
}
