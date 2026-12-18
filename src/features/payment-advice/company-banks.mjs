// The company's bank accounts from the Bank Master, as a payment advice offers them for Cash / Bank and the paying bank:
// the records people save stand over the built-in ones from the Bank Details workbook (same Account No.), and a saved
// record that is deleted or inactive takes its account off the list.
import { companyRecords } from '../company-records/company-records.mjs';

const key = value => String(value ?? '').trim().toLowerCase();
const text = value => String(Array.isArray(value) ? value.find(Boolean) ?? '' : value ?? '').trim();

export function companyBanks(saved = []) {
  const own = (saved ?? []).filter(record => record?.values);
  const taken = new Set(own.map(record => key(record.code ?? record.values['Account No.'])));
  return [...own.filter(record => record.status !== 'deleted' && text(record.values.Status) !== 'Inactive'),
    ...companyRecords('bank-master').filter(record => !taken.has(key(record.code)))]
    .map(({ values: v }) => {
      const account = text(v['Account No.']), shown = text(v['Bank Account']) || [text(v['Bank Name']), text(v.Branch), account.slice(-4)].filter(Boolean).join(' · ');
      return { value: text(v['Ledger (Account Master)']) || shown, label: [shown, account ? 'A/c ' + account : '', text(v['IFSC Code'])].filter(Boolean).join(' · '), accountNo: account, ifsc: text(v['IFSC Code']) };
    })
    .filter(row => row.value)
    .sort((a, b) => a.value.localeCompare(b.value, 'en', { numeric: true }));
}
