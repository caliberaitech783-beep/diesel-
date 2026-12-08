// Supplier bill match on the Purchase Bill & Pass form: the bill of one posted GRN, passed on its challan quantity.
// Passing posts the bill; it is then locked and offered to the payment advice at its P.B. amount.
import { requireValue as check, businessDay } from './entry-rules.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { locationName } from './site-locations.mjs';
import { grnBill } from './supplier-bills.mjs';
import { billFigures, passFigures, gstinTail } from './assets/supplier-bill-figures.js';

const financialYear = day => Number(day.slice(0,4))-Number(day.slice(5,7)<'04');
const shown = day => String(day ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');

export function supplierBillPass(d, c) {
  const grn = c.linked('grn','E7'), bill = grnBill(grn, c.all), which = 'the GRN ' + formatIndentNumber(grn.number || '');
  const location = locationName(grn.site) || grn.site;
  check(d.location === location, 'The bill ' + bill.bill + ' belongs to ' + location + ', not ' + d.location + '. Choose ' + location + ' as the location.');
  check(d.party === bill.party, 'The party on ' + which + ' is ' + bill.party + '. Choose that party for its bill.');
  check(bill.bill && d.bill === bill.bill, 'The bill number on ' + which + ' is ' + (bill.bill || 'missing') + '. Pick the bill again from the pending bills.');
  check(d.billDate === bill.billDate, 'The bill date on ' + which + ' is ' + shown(bill.billDate) + '. Pick the bill again from the pending bills.');
  check(d.billDate <= c.doc.day, 'The bill is dated ' + shown(d.billDate) + ', after the receiving date ' + shown(c.doc.day) + '. Choose a receiving date on or after the bill date.');
  check(bill.lines.length, which + ' has no material lines, so there is nothing to bill. Open the GRN and check its material details.');
  check(d.supplyNature, 'Select the nature of supply.');
  const tail = gstinTail(d.gstinLast3);
  check(/^[0-9A-Z]{3}$/.test(tail), 'Enter the last 3 characters of the party GSTIN.');
  check(!bill.gstin || bill.gstin.endsWith(tail), 'The last 3 characters ' + tail + ' do not match the party GSTIN ' + bill.gstin + ' in the Account Master. Enter ' + bill.gstin.slice(-3) + '.');
  // One bill to a GRN, and a party's bill number once in a financial year.
  const others = c.all.filter(row => row.type === 'E8' && row.id !== c.doc.id && !['Draft','Returned','Superseded'].includes(row.status));
  const sameGrn = others.find(row => row.data.grn === grn.id);
  check(!sameGrn, 'A supplier bill ' + formatIndentNumber(sameGrn?.number || '') + ' is already passed for ' + which + '.');
  const sameBill = others.find(row => (row.data.party ?? row.result.supplier) === bill.party && String(row.data.bill).toLowerCase() === d.bill.toLowerCase()
    && row.data.billDate && financialYear(row.data.billDate) === financialYear(d.billDate));
  check(!sameBill, 'Bill ' + d.bill + ' of ' + bill.party + ' is already passed in this financial year as ' + formatIndentNumber(sameBill?.number || '') + '.');
  // Passing needs the pass date, the TDS nature and the invoice.
  check(d.passDate, 'Select the pass date.');
  check(d.passDate >= c.doc.day, 'The pass date ' + shown(d.passDate) + ' is before the receiving date ' + shown(c.doc.day) + '. Choose a pass date on or after it.');
  check(d.passDate <= businessDay(), 'The pass date ' + shown(d.passDate) + ' is in the future. Choose today or an earlier date.');
  check(d.tdsNature, 'Select the TDS nature. Choose NO TDS where none is deducted.');
  check(Array.isArray(d.invoiceFile) && d.invoiceFile.length, 'Attach the supplier invoice before passing the bill.');
  const figures = billFigures(bill.lines, { bedRate: d.bedRate, vatPercent: d.vat, roundOff: d.roundOff });
  check(Math.abs(figures.roundOff) <= 100, 'The round off of ₹ ' + figures.roundOff + ' is more than ₹ 100. Enter a round off of ₹ 100 or less, or leave it to work out.');
  const pass = passFigures(figures, { tdsPercent: d.tdsPercent, surchargePercent: d.surchargePercent, cessPercent: d.cessPercent });
  check(pass.net >= 0, 'The TDS of ₹ ' + pass.deducted + ' is more than the P.B. amount of ₹ ' + figures.pb + '. Check the TDS, surcharge and cess percentages.');
  return { supplier: bill.party, location, order: bill.po, grnNumber: bill.grn.no, challanQty: figures.qty, receivedQty: figures.received, passLitres: figures.qty,
    materialTotal: figures.base, exciseDuty: figures.bed, vatAmount: figures.vat, roundOff: figures.roundOff, pbAmount: figures.pb,
    tdsOn: pass.tdsOn, tds: pass.tds, surcharge: pass.surcharge, cess: pass.cess, netBalance: pass.net,
    // The payment advice pays the P.B. amount and works its own TDS out, as for every bill.
    amount: figures.pb, payable: figures.pb, match: 'Passed', approvals: [] };
}
