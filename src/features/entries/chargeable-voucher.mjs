// The voucher of a Diesel Chargeable Issue, in the Consumption voucher's format. chargeable-issue.mjs says what each line is.
import { inventoryAccount, storeSite } from './branch-vouchers.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { chargeableDocumentType, fuelConsumptionAccount } from './chargeable-issue.mjs';

const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const dmy = day => String(day ?? '').slice(0, 10).split('-').reverse().join('-');

export function chargeableVoucher(issue) {
  const d = issue.data ?? {}, r = issue.result ?? {}, value = money(r.value), amount = money(r.amount), difference = money(amount - value);
  if (!(value > 0)) return { missing: 'the litres issued have no FIFO rate (no priced stock in that storage)' };
  const number = formatIndentNumber(issue.number || ''), location = d.location ?? issue.site;
  const lines = [{ side: 'Dr', account: d.party, amount }, ...(difference < 0 ? [{ side: 'Dr', account: fuelConsumptionAccount, amount: -difference }] : []),
    { side: 'Cr', account: inventoryAccount, amount: value }, ...(difference > 0 ? [{ side: 'Cr', account: fuelConsumptionAccount, amount: difference }] : [])];
  const narration = 'Being Towards ' + chargeableDocumentType + ' issue of DIESEL (HSD BS VI) to ' + d.party + ' . Qty ' + Number(d.litres).toFixed(3) + ' @ Market Rate ' + Number(d.rate).toFixed(2)
    + ' per Issue Slip No. ' + number + ' Dt ' + dmy(issue.day) + ' · Vehicle ' + d.vehicle + ' · recoverable from the transporter’s bill';
  const total = money(Math.max(amount, value));
  return { site: storeSite(location), day: issue.day, data: { location, voucherType: 'Consumption', autoRef: number, narration, lines, issue: issue.id },
    result: { voucherType: 'Consumption', location, lines, total, issue: issue.id, approvals: [] } };
}
