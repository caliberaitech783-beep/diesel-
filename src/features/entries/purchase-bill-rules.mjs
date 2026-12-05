// The rules for a supplier bill saved on the Purchase Bill & Pass form.
import { requireValue as check } from './entry-rules.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { isBillPass, billFromGrn, billAmounts, partyDetails } from './purchase-bill-masters.mjs';

const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
export function purchaseBillRules(d, c) {
  const grn = c.linked('grn', 'E7');
  const name = 'GRN ' + formatIndentNumber(grn.number);
  const other = c.all.find(row => row.id !== c.doc.id && isBillPass(row) && row.data.grn === grn.id && !['Draft', 'Returned', 'Superseded'].includes(row.status));
  check(!other, name + ' is already billed in the Supplier bill match ' + formatIndentNumber(other?.number) + '. Pick another pending bill.');
  check(same(d.party, grn.data.supplier), name + ' is from ' + grn.data.supplier + ', not ' + d.party + '. Pick a bill of this party, or change the party.');
  const gst = String(d.gstLast3 ?? '').trim().toUpperCase();
  check(/^[0-9A-Z]{3}$/.test(gst), 'Enter the last 3 characters of the party GSTIN.');
  const party = partyDetails(d.party);
  check(!party.gstin || party.gstin.endsWith(gst), 'The last 3 characters ' + gst + ' do not match the GSTIN of ' + d.party + ' in the Account Master (' + party.gstin + '). Check the bill.');
  if (d.roundOff !== undefined && d.roundOff !== '') check(/^-?\d+(\.\d+)?$/.test(String(d.roundOff).trim()) && Math.abs(Number(d.roundOff)) <= 100, 'Round off must be a number between -100 and 100.');
  check(!(d.vat > 100), 'VAT (%) cannot be more than 100.');
  const bill = billFromGrn(grn, c.all);
  check(bill.lines.length, name + ' has no material rows, so there is nothing to bill.');
  const amounts = billAmounts(bill.lines, { bed: d.bed ?? 0, vat: d.vat ?? 0, roundOff: d.roundOff });
  check(amounts.pb > 0, 'The P.B. amount must be more than 0.');
  return { supplier: grn.data.supplier, grnNo: bill.grn.no, billNo: bill.bill, billDate: bill.bdate, order: bill.po, lines: bill.lines, ...amounts, approvals: [] };
}
