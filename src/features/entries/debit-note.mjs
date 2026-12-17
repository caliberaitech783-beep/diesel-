// Debit note (E23): a note raised on a party against a freight advice, purchase bill or GRN — item lines, GST and round off.
import { requireValue as check } from './entry-rules.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { paymentSites } from '../payment-advice/payment-sites.mjs';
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
  return { sites: sites.map(place => place.name), refs: refs.slice(0, 600) };
}
