// Manual voucher (E24, Accounts & Billing): a voucher keyed in by hand, as the ERP's VOUCHER form. Every field is typed by
// the user; any Account Master ledger may be a Particular; several Dr and several Cr lines; an optional quantity per line.
// No approval: saving posts it to the books (it shows in the Ledger). It is not saved until Debit and Credit are equal.
import { requireValue as check } from './entry-rules.mjs';
import { voucherTypes, voucherModes } from './voucher-kinds.mjs';
import { voucherAccounts } from './voucher.mjs';

export { voucherTypes, voucherModes };
export const unbalanced = 'Debit & Credit site are not matching';
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const shown = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Lines as saved: [{ side: 'Dr'|'Cr', division?, account, quantity?, amount }].
export function manualLines(value) {
  const rows = Array.isArray(value) ? value : (() => { try { return JSON.parse(value || '[]'); } catch { return []; } })();
  return rows.filter(row => row && (String(row.account ?? '').trim() || Number(row.amount) || Number(row.quantity))).map(row => {
    const quantity = String(row.quantity ?? '').trim();
    return { side: row.side === 'Cr' ? 'Cr' : 'Dr', ...(String(row.division ?? '').trim() ? { division: String(row.division).trim() } : {}), account: String(row.account ?? '').trim(),
      ...(quantity !== '' ? { quantity: Number(quantity) } : {}), amount: money(row.amount) };
  });
}

export function manualTotals(lines) {
  const debit = money(lines.filter(line => line.side === 'Dr').reduce((sum, line) => sum + line.amount, 0));
  const credit = money(lines.filter(line => line.side === 'Cr').reduce((sum, line) => sum + line.amount, 0));
  return { debit, credit, difference: money(debit - credit) };
}

export function manualVoucherRule(d) {
  const lines = manualLines(d.lines);
  check(d.location, 'Select the Location.');
  check(voucherTypes.includes(d.voucherType), 'Choose the Doc Type: ' + voucherTypes.join(', ') + '.');
  check(!d.mode || voucherModes.includes(d.mode), 'Pick the Mode from the list: ' + voucherModes.join(', ') + '.');
  check(lines.some(line => line.side === 'Dr') && lines.some(line => line.side === 'Cr'), 'Enter at least one Dr and one Cr line.');
  const known = new Set(voucherAccounts().map(row => row.name.toLowerCase()));
  lines.forEach((line, index) => {
    const at = 'Line ' + (index + 1) + ': ';
    check(line.account, at + 'select the Particulars (a ledger from the Account Master).');
    check(known.has(line.account.toLowerCase()), at + line.account + ' is not in the Account Master. Pick the ledger from the list.');
    check(line.amount > 0, at + 'enter the ' + line.side + ' amount for ' + line.account + ' (more than zero).');
    check(!('quantity' in line) || (Number.isFinite(line.quantity) && line.quantity >= 0), at + 'the quantity must be a number, zero or more (or leave it empty).');
  });
  const totals = manualTotals(lines);
  check(totals.difference === 0, unbalanced + ': Debit ₹ ' + shown(totals.debit) + ', Credit ₹ ' + shown(totals.credit) + ' (difference ₹ ' + shown(Math.abs(totals.difference)) + '). Make them equal before saving.');
  check(String(d.narration ?? '').trim(), 'Enter the Common Narration.');
  return { voucherType: d.voucherType, location: d.location, lines, total: totals.debit, approvals: [] };
}
