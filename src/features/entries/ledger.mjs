// Ledger of one account from Diesel's posted vouchers: the opening balance before the From date, every voucher line on
// the account in date order with the running balance after it, and the closing balance. Debit balances are positive.
import { voucherLines } from './voucher.mjs';
import { formatIndentNumber } from './indent-details.mjs';

const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const same = (a, b) => String(a ?? '').trim().toUpperCase() === String(b ?? '').trim().toUpperCase();

// Every account name used on a posted voucher, for the account picker beside the Account Master.
export function ledgerAccountNames(vouchers) {
  // Names that differ only in capitals are one account, listed as first written.
  const names = new Map();
  for (const doc of vouchers) for (const line of voucherLines(doc.data?.lines)) if (line.account) { const name = String(line.account).trim(); if (!names.has(name.toUpperCase())) names.set(name.toUpperCase(), name); }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

export function ledger(vouchers, { account, from, to }) {
  const posted = vouchers.filter(doc => ['E21', 'E24'].includes(doc.type) && doc.status === 'Posted')
    .toSorted((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.created ?? '').localeCompare(String(b.created ?? '')));
  let opening = 0, balance = 0, debit = 0, credit = 0;
  const rows = [];
  for (const doc of posted) for (const line of voucherLines(doc.data?.lines)) {
    if (!same(line.account, account)) continue;
    const amount = money(line.amount), dr = line.side === 'Dr' ? amount : 0, cr = line.side === 'Cr' ? amount : 0;
    if (doc.day < from) { opening = money(opening + dr - cr); continue; }
    if (doc.day > to) continue;
    debit = money(debit + dr); credit = money(credit + cr);
    rows.push({ id: doc.id, day: doc.day, number: formatIndentNumber(doc.number), type: doc.data?.voucherType, location: doc.data?.location ?? doc.site,
      autoRef: doc.data?.autoRef ?? '', narration: doc.data?.narration ?? '', dr, cr });
  }
  balance = opening;
  for (const row of rows) { balance = money(balance + row.dr - row.cr); row.balance = balance; }
  return { opening, rows, debit, credit, closing: money(opening + debit - credit) };
}
