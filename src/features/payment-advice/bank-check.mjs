// Vendor bank details on a payment: what was paid to is kept on the advice when Treasury confirms the UTR, so the next
// payment to that vendor warns when the Account Master now holds a different account or IFSC.
const text = value => String(value ?? '').trim().slice(0, 80);
export const bankOf = details => details ? { bankName: text(details.bankName), ifsc: text(details.ifsc).toUpperCase(), accountNo: text(details.accountNo).replace(/\s+/g, '') } : null;
const dmy = day => /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') ? day.split('-').reverse().join('-') : '';

// The warning for paying this vendor now, or '' when its bank details match the last payment (or it has none on record).
export function bankWarning(supplier, current, docs) {
  const now = bankOf(current);
  if (!supplier || !now || (!now.accountNo && !now.ifsc)) return '';
  const last = docs.filter(doc => doc.type === 'E3' && doc.status === 'Posted' && (doc.result?.supplier ?? doc.data?.party) === supplier && doc.result?.bankAccount)
    .sort((a, b) => String(b.result.confirmedAt ?? '').localeCompare(String(a.result.confirmedAt ?? '')))[0];
  if (!last) return '';
  const was = last.result.bankAccount;
  if (was.accountNo === now.accountNo && was.ifsc === now.ifsc) return '';
  const masked = value => value ? '••••' + value.slice(-4) : '—';
  return '⚠ Bank details changed since the last payment to ' + supplier + ' (' + (dmy(last.result.paymentDate) || 'earlier') + '): account ' + masked(was.accountNo) + ' · IFSC ' + (was.ifsc || '—')
    + ' is now account ' + masked(now.accountNo) + ' · IFSC ' + (now.ifsc || '—') + '. Confirm the new account with the vendor before paying.';
}
