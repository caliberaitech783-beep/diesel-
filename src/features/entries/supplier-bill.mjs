// Supplier bill match on the Purchase Bill & Pass form: the bill of one posted GRN, passed on its challan quantity.
// Passing posts the bill; it is then locked and offered to the payment advice at its P.B. amount.
import { requireValue as check, businessDay } from './entry-rules.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { locationName } from './site-locations.mjs';
import { grnBill } from './supplier-bills.mjs';
import { billFigures, passFigures } from './assets/supplier-bill-figures.js';

const financialYear = day => Number(day.slice(0,4))-Number(day.slice(5,7)<'04');
const shown = day => String(day ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');

// The Purchase Bill Posting Date can go one day back from today (owner, 01-01-2027), or to an earlier receiving date.
export const firstPassDay = (received, today) => { const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10); return received && received < yesterday ? received : yesterday; };

export function supplierBillPass(d, c) {
  const grn = c.linked('grn','E7'), bill = grnBill(grn, c.all, grn.site, c.doc.id), which = 'the GRN ' + formatIndentNumber(grn.number || '');
  const location = locationName(grn.site) || grn.site;
  check(d.location === location, 'The bill ' + bill.bill + ' belongs to ' + location + ', not ' + d.location + '. Choose ' + location + ' as the location.');
  check(d.party === bill.party, 'The party on ' + which + ' is ' + bill.party + '. Choose that party for its bill.');
  // The bill number starts from the GRN's challan and may be typed to the supplier's own bill number.
  d.bill = String(d.bill ?? '').trim();
  check(d.bill, 'Enter the bill number.');
  check(d.bill.length <= 60, 'The bill number can be at most 60 characters.');
  check(d.billDate === bill.billDate, 'The bill date on ' + which + ' is ' + shown(bill.billDate) + '. Pick the bill again from the pending bills.');
  check(d.billDate <= c.doc.day, 'The bill is dated ' + shown(d.billDate) + ', after the receiving date ' + shown(c.doc.day) + '. Choose a receiving date on or after the bill date.');
  check(bill.lines.length, which + ' has no material lines, so there is nothing to bill. Open the GRN and check its material details.');
  check(d.documentType, 'Select the document type of the Purchase Bill (PURCHASE or PURCHASE RETURN, as listed in the Document Type Master).');
  check(d.supplyNature, 'Select the nature of supply.');
  check(!d.companyGstin || /^[0-9]{2}[0-9A-Z]{13}$/.test(d.companyGstin), 'The company GSTIN ' + d.companyGstin + ' is not 15 characters. Correct the GST No. of ' + location + ' in the Location Master.');
  // One bill to a GRN, and a party's bill number once in a financial year.
  const others = c.all.filter(row => row.type === 'E8' && row.id !== c.doc.id && !['Draft','Returned','Superseded'].includes(row.status));
  const sameGrn = others.find(row => row.data.grn === grn.id);
  check(!sameGrn, 'A supplier bill ' + formatIndentNumber(sameGrn?.number || '') + ' is already passed for ' + which + '.');
  const sameBill = others.find(row => (row.data.party ?? row.result.supplier) === bill.party && String(row.data.bill).toLowerCase() === d.bill.toLowerCase()
    && row.data.billDate && financialYear(row.data.billDate) === financialYear(d.billDate));
  check(!sameBill, 'Bill ' + d.bill + ' of ' + bill.party + ' is already passed in this financial year as ' + formatIndentNumber(sameBill?.number || '') + '.');
  // Passing needs the pass date, the TDS nature and the invoice.
  check(d.passDate, 'Select the pass date.');
  const first = firstPassDay(c.doc.day, businessDay());
  check(d.passDate >= first, 'The Purchase Bill Posting Date ' + shown(d.passDate) + ' is too old. Choose a date from ' + shown(first) + ' to today.');
  check(d.passDate >= d.billDate, 'The Purchase Bill Posting Date ' + shown(d.passDate) + ' is before the bill date ' + shown(d.billDate) + '. Choose a date on or after the bill date.');
  check(d.passDate <= businessDay(), 'The pass date ' + shown(d.passDate) + ' is in the future. Choose today or an earlier date.');
  check(d.tdsNature, 'Select the TDS nature. Choose NO TDS where none is deducted.');
  // An invoice attached earlier on the GRN or its Material In is carried to the bill when none is attached here.
  if (!(Array.isArray(d.invoiceFile) && d.invoiceFile.length) && bill.invoice?.files.length) d.invoiceFile = bill.invoice.files;
  check(Array.isArray(d.invoiceFile) && d.invoiceFile.length, 'Attach the supplier invoice before passing the bill. None was attached on ' + which + ' or its Material In.');
  const figures = billFigures(bill.lines, { bedRate: d.bedRate, vatPercent: d.vat, roundOff: d.roundOff });
  check(Math.abs(figures.roundOff) <= 100, 'The round off of ₹ ' + figures.roundOff + ' is more than ₹ 100. Enter a round off of ₹ 100 or less, or leave it to work out.');
  // A bill may not come to more than its purchase order allows (₹ 1 for rounding): the PO is amended first.
  if (bill.poLimit && figures.pb > bill.poLimit.left + 1) {
    const rupees = value => '₹ ' + Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    check(false, 'The P.B. amount ' + rupees(figures.pb) + ' is more than the purchase order ' + bill.po + ' allows: ' + rupees(bill.poLimit.left)
      + (bill.poLimit.billed > 0 ? ' (PO ' + rupees(bill.poLimit.value) + ' less ' + rupees(bill.poLimit.billed) + ' already billed)' : ' (PO amount)') + ', by ' + rupees(figures.pb - bill.poLimit.left)
      + '. Amend the purchase order (Amend PO on the PO), get the amendment approved, then pass this bill.');
  }
  // TDS once per purchase order: the basic already taxed on its advances comes off this bill's TDS base.
  const taxed = bill.advanceTaxed?.left ?? 0;
  const pass = passFigures(figures, { tdsPercent: d.tdsPercent, taxed });
  check(pass.net >= 0, 'The TDS of ₹ ' + pass.deducted + ' is more than the P.B. amount of ₹ ' + figures.pb + '. Check the TDS percent.');
  return { supplier: bill.party, location, companyGstin: d.companyGstin || '', order: bill.po, grnNumber: bill.grn.no, challanQty: figures.qty, receivedQty: figures.received, passLitres: figures.qty,
    materialTotal: figures.base, exciseDuty: figures.bed, vatAmount: figures.vat, roundOff: figures.roundOff, pbAmount: figures.pb,
    tdsOn: pass.tdsOn, tds: pass.tds, netBalance: pass.net, tdsPo: bill.orderId || undefined, taxedBefore: pass.taxedBefore || undefined,
    ...(pass.taxedBefore ? { tdsAdvances: bill.advanceTaxed.advances.map(item => item.number).join(', ') } : {}),
    // The payment advice pays the net balance: the P.B. amount less the TDS taken here, on the basic.
    amount: figures.pb, payable: figures.pb, match: 'Passed', approvals: [] };
}
