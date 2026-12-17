// Debit note (E23): a note raised on a party against a freight advice, purchase bill or GRN — item lines, GST and round off.
import { requireValue as check } from './entry-rules.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { paymentSites } from '../payment-advice/payment-sites.mjs';
import { voucherAccounts } from './voucher.mjs';
import { debitNoteFigures, debitNoteGstRates, debitNoteModules, debitNoteReasons, debitNoteTransTypes, rupeesInWords } from './assets/debit-note-figures.js';

export function debitNoteLines(value) {
  let rows = value;
  if (typeof value === 'string') { try { rows = JSON.parse(value); } catch { rows = []; } }
  return (Array.isArray(rows) ? rows : []).filter(row => row && typeof row === 'object').map(row => ({
    description: String(row.description ?? '').trim(), sac: String(row.sac ?? '').trim(), qty: Number(row.qty) || 0, unit: String(row.unit ?? '').trim(), rate: Number(row.rate) || 0 }));
}

export function debitNoteRule(d) {
  check(d.location, 'Select the location.');
  check(d.party, 'Select the party the debit note is raised on.');
  check(debitNoteTransTypes.includes(d.transType), 'Select the Trans. type: GST Inter State or GST Intra State.');
  check(debitNoteReasons.includes(d.reason), 'Select the reason for issuing the debit note.');
  check(!d.refModule || debitNoteModules.includes(d.refModule), 'Select the reference module: Freight Advice, Purchase Bill or GRN.');
  check(!d.refNo || d.refModule, 'Select the reference module of ' + d.refNo + '.');
  check(debitNoteGstRates.includes(String(d.gstRate ?? '')), 'Select the GST rate: 0, 5, 12, 18 or 28 %.');
  const credit = String(d.creditAccount ?? '').trim();
  check(!credit || voucherAccounts().some(row => row.name.toLowerCase() === credit.toLowerCase()), credit + ' is not in the Account Master. Pick the account to credit from the list.');
  const lines = debitNoteLines(d.lines);
  check(lines.length, 'Add at least one item line.');
  lines.forEach((line, index) => {
    check(line.description, 'Line ' + (index + 1) + ': enter the description.');
    check(line.qty > 0, 'Line ' + (index + 1) + ' (' + line.description + '): enter a quantity more than zero.');
    check(line.rate > 0, 'Line ' + (index + 1) + ' (' + line.description + '): enter a rate more than zero.');
  });
  const figures = debitNoteFigures(lines, { gstRate: d.gstRate, transType: d.transType });
  check(figures.amount > 0, 'The debit note amount is ₹ 0. Check the quantities and rates.');
  return { party: d.party, location: d.location, lines: figures.rows, taxable: figures.taxable, gstRate: figures.gstRate,
    ...(figures.inter ? { igst: figures.igst } : { cgst: figures.cgst, sgst: figures.sgst }), tax: figures.tax, roundOff: figures.roundOff,
    amount: figures.amount, words: rupeesInWords(figures.amount), approvals: [] };
}

// Locations this person raises debit notes at, and posted documents a debit note can refer to.
export function debitNoteChoices(actor, recordsOf) {
  const sites = paymentSites(actor), rows = sites.flatMap(place => recordsOf(place.site).filter(row => row.site === place.site && row.status === 'Posted'));
  const refs = [];
  for (const row of rows) {
    const module = { E9: 'Freight Advice', E8: 'Purchase Bill', E7: 'GRN' }[row.type];
    if (!module) continue;
    const party = row.type === 'E9' ? row.data.party ?? row.result?.transporter : row.type === 'E8' ? row.data.party ?? row.result?.supplier : row.data.supplier ?? row.result?.supplier;
    const invoice = row.type === 'E7' ? row.data.refDocNo ?? '' : row.data.bill ?? '', invoiceDate = row.type === 'E7' ? row.data.refDocDate ?? '' : row.data.billDate ?? '';
    refs.push({ module, no: formatIndentNumber(row.number || ''), party: party ?? '', invoice: String(invoice), invoiceDate: String(invoiceDate), day: row.day });
  }
  refs.sort((a, b) => b.day.localeCompare(a.day));
  return { sites: sites.map(place => place.name), refs: refs.slice(0, 600), ...debitNoteAccounts() };
}

const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
// The Account Master names the form offers for the credit line, and the accounts the voucher uses by default.
export function debitNoteAccounts(accounts = voucherAccounts()) {
  return { accounts: accounts.map(row => row.name), defaults: { freight: debitNoteCreditAccount('Freight Advice', accounts), price: debitNoteCreditAccount('GRN', accounts),
    igst: accountLike(/^IGST INPUT|INPUT.*IGST/i, 'IGST INPUT', accounts), cgst: accountLike(/^CGST INPUT|INPUT.*CGST/i, 'CGST INPUT', accounts),
    sgst: accountLike(/^SGST INPUT|INPUT.*SGST/i, 'SGST INPUT', accounts), round: accountLike(/^ROUND OFF/i, 'ROUND OFF ACCOUNT', accounts) } };
}
const accountLike = (pattern, fallback, accounts) => accounts.find(row => pattern.test(row.name))?.name ?? fallback;

// The account a debit note credits for its taxable value: freight for a freight advice (or no reference), the price
// difference for a purchase bill or GRN. Accounts may pick another Account Master account on the form.
export function debitNoteCreditAccount(refModule, accounts = voucherAccounts()) {
  return refModule === 'Purchase Bill' || refModule === 'GRN' ? accountLike(/^PRICE DIFFERENCE/i, 'PRICE DIFFERENCE A/C', accounts)
    : accountLike(/^FREIGHT EXPENSES?$/i, 'FREIGHT EXPENSES', accounts);
}

// The accounting entry of a saved Debit note, posted by Pulse as a Debit Note voucher (as in the ERP):
//   Party                Dr  debit note amount
//   Freight / Price diff Cr  taxable value
//   IGST INPUT           Cr  IGST (between states) — or CGST INPUT and SGST INPUT in half within one state
//   ROUND OFF ACCOUNT    Cr/Dr the round off (Cr when rounded up)
export function debitNoteVoucher(note, accounts = voucherAccounts()) {
  const d = note.data ?? {}, r = note.result ?? {}, amount = money(r.amount), party = r.party ?? d.party;
  if (!(amount > 0) || !party) return { missing: 'the debit note has no party or amount' };
  const number = formatIndentNumber(note.number || ''), credit = String(d.creditAccount ?? '').trim() || debitNoteCreditAccount(d.refModule, accounts);
  const line = (side, account, value) => money(value) > 0 ? [{ side, account, amount: money(value) }] : [];
  const gst = r.igst !== undefined ? line('Cr', accountLike(/^IGST INPUT|INPUT.*IGST/i, 'IGST INPUT', accounts), r.igst)
    : [...line('Cr', accountLike(/^CGST INPUT|INPUT.*CGST/i, 'CGST INPUT', accounts), r.cgst), ...line('Cr', accountLike(/^SGST INPUT|INPUT.*SGST/i, 'SGST INPUT', accounts), r.sgst)];
  const round = money(r.roundOff ?? 0), roundAccount = accountLike(/^ROUND OFF/i, 'ROUND OFF ACCOUNT', accounts);
  const lines = [...line('Dr', party, amount), ...line('Cr', credit, r.taxable), ...gst, ...(round > 0 ? line('Cr', roundAccount, round) : line('Dr', roundAccount, -round))];
  const reference = d.refNo ? ' · ' + (d.refModule ? d.refModule + ' ' : '') + d.refNo : '';
  const invoice = d.partyInvoiceNo ? ' · Party invoice ' + d.partyInvoiceNo : '';
  const narration = 'Being amount debited against reason ' + (d.reason ?? '') + reference + invoice + (d.remark ? ' · ' + d.remark : '');
  const total = money(lines.filter(row => row.side === 'Dr').reduce((sum, row) => sum + row.amount, 0));
  const location = d.location ?? note.site;
  return { site: note.site, day: note.day,
    data: { location, voucherType: 'Debit Note', autoRef: number, narration, lines, debitNote: note.id },
    result: { voucherType: 'Debit Note', location, lines, total, debitNote: note.id, approvals: [] } };
}
