// The accounting entry of a posted Stock Journal, posted by Pulse as a Journal voucher (as in the ERP):
//   excess (Increase):  INVENTORY DIESEL Dr, CONSUMPTION DIESEL Cr
//   shortage (Decrease): CONSUMPTION DIESEL Dr, INVENTORY DIESEL Cr
// for the journal's amount: typed quantity × typed rate for an excess, the FIFO value taken out for a shortage.
import { inventoryAccount, storeSite } from './branch-vouchers.mjs';
import { formatIndentNumber } from './indent-details.mjs';

export const consumptionAccount = 'CONSUMPTION DIESEL';
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

export function stockJournalVoucher(journal) {
  const d = journal.data ?? {}, r = journal.result ?? {}, amount = money(r.amount);
  if (!(amount > 0)) return { missing: 'the Stock Journal has no amount' };
  const excess = r.adjustment === 'Increase', number = formatIndentNumber(journal.number || '');
  const lines = excess ? [{ side: 'Dr', account: inventoryAccount, amount }, { side: 'Cr', account: consumptionAccount, amount }]
    : [{ side: 'Dr', account: consumptionAccount, amount }, { side: 'Cr', account: inventoryAccount, amount }];
  const location = d.location ?? journal.site;
  const narration = 'Being debited towards StockJournal No ' + number + ' · ' + (excess ? 'excess' : 'shortage') + ' of ' + r.litres + ' L' + (d.remarks ? ' · ' + d.remarks : '');
  return { site: storeSite(location), day: journal.day,
    data: { location, voucherType: 'Journal', autoRef: number, narration, lines, journal: journal.id },
    result: { voucherType: 'Journal', location, lines, total: amount, journal: journal.id, approvals: [] } };
}
