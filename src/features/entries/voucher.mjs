// Voucher (Accounts & Billing): a Payment, Receipt, Journal or Contra voucher with Dr and Cr account lines that must balance.
// Row 1 sets the side and every other row takes the opposite side. A Payment pays out of a bank (Cr bank line), a Receipt
// receives into one (Dr bank line). Saving posts the voucher.
import { requireValue as check } from './entry-rules.mjs';
import { masterRows } from './live-masters.mjs';

import { voucherTypes, voucherModes } from './voucher-kinds.mjs';

export { voucherTypes, voucherModes };
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const shown = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// The accounts a voucher line may use: every active Account Master account.
export const voucherAccounts = () => masterRows('account-master').filter(row => row.Status !== 'Inactive' && row['A/C Name'])
  .map(row => ({ code: String(row['A/C Code'] ?? ''), name: String(row['A/C Name']).trim(), group: String(row['Parent Group'] ?? '').trim() }));

// Lines as saved: [{ side: 'Dr'|'Cr', account, amount, bank? }].
export function voucherLines(value) {
  const rows = Array.isArray(value) ? value : (() => { try { return JSON.parse(value || '[]'); } catch { return []; } })();
  return rows.filter(row => row && (row.account || Number(row.amount))).map(row => ({ side: row.side === 'Cr' ? 'Cr' : 'Dr', account: String(row.account ?? '').trim(),
    amount: money(row.amount), ...(row.bank === true || row.bank === 'true' ? { bank: true } : {}),
    ...(typeof row.location === 'string' && row.location.trim() ? { location: row.location.trim() } : {}) }));
}

export function voucherTotals(lines) {
  const debit = money(lines.filter(line => line.side === 'Dr').reduce((sum, line) => sum + line.amount, 0));
  const credit = money(lines.filter(line => line.side === 'Cr').reduce((sum, line) => sum + line.amount, 0));
  return { debit, credit, difference: money(debit - credit) };
}

export function voucherRule(d) {
  const type = d.voucherType, lines = voucherLines(d.lines);
  check(voucherTypes.includes(type), 'Choose the Doc Type: Payment, Receipt, Journal, Contra or Sale.');
  check(d.location, 'Select the location.');
  const banked = type === 'Payment' || type === 'Receipt';
  if (banked) {
    check(voucherModes.includes(d.mode), 'Select the Mode for this ' + type.toLowerCase() + ' voucher (NEFT, RTGS, Cheque, DD or Cash).');
    check(String(d.bank ?? '').trim(), 'Select the Bank the ' + (type === 'Payment' ? 'payment is made from' : 'receipt is paid into') + '.');
  }
  check(lines.length >= 2, 'Enter at least one Dr and one Cr account line.');
  const known = new Set(voucherAccounts().map(row => row.name.toLowerCase()));
  lines.forEach((line, index) => {
    check(line.account, 'Line ' + (index + 1) + ': select the account.');
    check(line.bank ? banked && line.account === String(d.bank).trim() : known.has(line.account.toLowerCase()),
      'Line ' + (index + 1) + ': ' + line.account + ' is not in the Account Master. Pick the account from the list.');
    check(line.amount > 0, 'Line ' + (index + 1) + ' (' + line.account + '): enter an amount more than zero.');
  });
  const first = lines[0].side;
  // A voucher with branch accounting lines (each line naming its site) books both sites' sides, so it has both on any row.
  check(lines.some(line => line.location) || lines.slice(1).every(line => line.side !== first), 'Row 1 is ' + first + ', so every other row must be ' + (first === 'Dr' ? 'Cr' : 'Dr') + '.');
  if (type === 'Payment') check(first === 'Dr' && lines.some(line => line.bank && line.side === 'Cr'), 'A payment voucher debits the party (row 1 Dr) and credits the bank. Select the Bank.');
  if (type === 'Receipt') check(first === 'Cr' && lines.some(line => line.bank && line.side === 'Dr'), 'A receipt voucher credits the party (row 1 Cr) and debits the bank. Select the Bank.');
  const totals = voucherTotals(lines);
  check(totals.difference === 0, 'Debit total ₹ ' + shown(totals.debit) + ' and Credit total ₹ ' + shown(totals.credit) + ' differ by ₹ ' + shown(Math.abs(totals.difference)) + '. Make them equal before saving.');
  check(String(d.narration ?? '').trim(), 'Enter the narration.');
  return { voucherType: type, location: d.location, lines, total: totals.debit, approvals: [] };
}
