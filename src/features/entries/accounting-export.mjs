import { entryCsv } from './entry-register.mjs';

export function closeJournalCsv(document) {
  const { journal, litres, rate, closingValue } = document.result;
  return entryCsv([
    ['Close reference', 'Site', 'Period', 'Account or cost centre', 'Debit (INR)', 'Credit (INR)', 'Closing litres', 'Rate (INR/L)', 'Closing value (INR)', 'Cost centre'],
    ...journal.map(line => [document.number, document.site, document.data.month, line.account,
      line.debit.toFixed(2), line.credit.toFixed(2), litres, Math.round(rate / 1000 * 1e4) / 1e4, closingValue,line.costCentre]),
  ]);
}
