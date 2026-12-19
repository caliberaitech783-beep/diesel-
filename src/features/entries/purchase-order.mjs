// Rules for the single-page Diesel Purchase Order (E2): entered rates, footer heads, delivery / diversion schedule,
// tolerance, shortage and payment. Older orders entered in KL keep the earlier rules in purchasing.mjs.
import { paymentAmounts } from './assets/purchase-order-rates.js';
import { inHouseTransporter } from './freight-modes.mjs';
import { requireValue as check, round, money } from './entry-rules.mjs';
import { effectiveRecord } from './site-commercial.mjs';
import { review } from './review-masters.mjs';
import { accountVendor } from './account-vendors.mjs';
import { footerHeads, footerLegends, footerRowsOf, purchaseOrderTotals, rupeesInWords } from './assets/purchase-order-totals.js';

export const deliveryColumns = [
  { key:'date', label:'Delivery date', type:'date' }, { key:'location', label:'Location', type:'text' },
  { key:'address', label:'Delivery address', type:'text', optional:true }, { key:'litres', label:'DSL Qty (L)', type:'number' },
  { key:'vehicle', label:'Vehicle No.', type:'text', optional:true }, { key:'transporter', label:'Transporter name', type:'text', optional:true },
];
// The rate components saved with an order, so a later change in the Rate Master does not alter it.
export const breakupColumns = [{ key:'label', label:'Component', type:'text' }, { key:'rate', label:'Rate (₹/L)', type:'number', optional:true, zero:true }];
export const footerColumns = [{ key:'head', label:'Footer head', type:'text' }, { key:'legend', label:'Legend', type:'text' }, { key:'rate', label:'Rate / %', type:'number', optional:true, zero:true }];
export const vehicleNumber = value => String(value ?? '').toUpperCase().replace(/[\s-]/g,'');
const vehiclePattern = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/;

// Approved masters for a live site: supplier, lifting location, transporter, and the Diesel Rate used as a reference.
function siteParties(d,c) {
  const config=c.siteConfig, day=c.doc.day;
  const supplier=config.accounts.find(account=>account.code===d.supplier);
  check(supplier && supplier.pump===(d.type==='Retail'),'Choose an approved supplier or pump matching the PO type.');
  const depot=d.depot || (supplier.pump ? supplier.code : undefined);
  check(depot && (supplier.pump ? depot===supplier.code : config.depots.some(row=>row.supplier===supplier.code&&row.code===depot)),
    'Choose an approved lifting location for this supplier.');
  if (d.transporter) check(config.accounts.some(account=>account.code===d.transporter&&!account.pump),'Choose an approved transporter.');
  const master=effectiveRecord(config.rates,day,row=>row.supplier===supplier.code&&row.depot===depot&&row.basis===d.basis);
  return { depot, master };
}

export function singlePageOrder(d,c,indent,allocated) {
  const litres=round(d.litres??0);
  check(litres>0,'Enter Diesel Qty (L).');
  check(litres<=round(indent.result.litres-allocated),'PO quantity exceeds the remaining indent balance.');
  check(!d.deliveryDate || d.deliveryDate>=c.doc.day,'Choose a delivery date on or after the PO date.');
  check(d.undersigned,'Enter the undersigned employee.');
  check(d.transactionType && d.supplyNature,'Select the transaction type and supply nature.');
  // The net rate comes from the Rate Master, or is typed when the master has no rate. Earlier orders also carry a rate before discount.
  check(d.rateAfter>0,'Enter the Gross Invoice Rate.');
  check(d.rateBefore===undefined || d.rateAfter<=d.rateBefore,'The rate after discount cannot be higher than the rate before discount.');
  check((d.vatPercent??0)<=100,'VAT cannot be more than 100%.');
  for (const [index,row] of (d.footerRows??[]).entries()) {
    const at='Footer row '+(index+1)+': ';
    check(footerHeads.includes(row.head),at+'choose a footer head from the list.');
    check(footerLegends.includes(row.legend),at+'choose a legend from the list.');
    check(row.head==='Round Off' || row.rate!==undefined,at+'enter the rate or percent.');
    check(row.head==='Round Off' || !row.legend.startsWith('P') || (row.rate??0)<=100,at+'a percent cannot be more than 100.');
  }
  const vatRow=footerRowsOf(d).find(row=>row.head==='VAT'&&String(row.legend).startsWith('P'));
  const exDepot=d.basis==='Ex-depot';
  // To Pay (In House) is carried by the company's own fleet; an outside transporter is To Pay (Outsourced).
  check(!d.freightBy || exDepot,'Freight by is only for a To Pay purchase.');
  const ownFleet=[inHouseTransporter.code,inHouseTransporter.name].includes(d.transporter);
  check(d.freightBy!=='In House' || ownFleet,'For To Pay (In House) the transporter is '+inHouseTransporter.name+'.');
  check(d.freightBy==='In House' || !ownFleet,'Choose To Pay (In House) for '+inHouseTransporter.name+', or pick an outside transporter.');
  check(!exDepot || d.freightRate!==undefined,'Enter the freight rate for a To Pay purchase.');
  check(exDepot || !(d.freightRate>0),'The freight rate is 0 for a FOR or To Bill purchase.');
  check(d.tolerance!==undefined,'Enter the tolerance (%).');
  check(d.tolerance<=c.limits.tolerance,'Transit tolerance can only be lowered. The approved limit is '+c.limits.tolerance+'%.');
  check(d.shortageFrom && d.shortageMethod,'Select who the shortage is deducted from and the deduction method.');
  if (d.shortageMethod==='None') check(d.freightDeductionRate===undefined,'Leave the freight deduction rate blank when the method is None.');
  else check(d.freightDeductionRate>0 && (d.shortageMethod!=='Percent'||d.freightDeductionRate<=100),'Enter the freight deduction rate for a Percent or Fixed deduction.');
  // A Fixed deduction is charged at the Landed Rate from the Rate Master, which is the order's Landed Rate.
  check(d.shortageMethod!=='Fixed' || Math.abs(d.freightDeductionRate-d.rateAfter)<0.00005,'For a Fixed deduction the freight deduction rate is the Gross Invoice Rate ₹ '+d.rateAfter+' from the Rate Master, not ₹ '+d.freightDeductionRate+'. Choose Fixed again to fill it.');

  // The delivery / diversion schedule is no longer entered. Rows on an earlier order are still checked.
  const deliveries=d.deliveries??[];
  for (const [index,row] of deliveries.entries()) {
    const at='Delivery row '+(index+1)+': ';
    check(row.date>=c.doc.day && (!d.deliveryDate || row.date<=d.deliveryDate),at+'the date must fall between the PO date and the delivery date.');
    check(row.litres>0,at+'enter the quantity.');
    check(!row.vehicle || vehiclePattern.test(vehicleNumber(row.vehicle)),at+'enter the vehicle number like MH34BZ4428.');
  }
  const scheduled=round(deliveries.reduce((sum,row)=>sum+row.litres,0));
  check(!deliveries.length || scheduled===litres,'Delivery rows total '+scheduled.toLocaleString('en-IN')+' L. They must total the Diesel Qty of '+litres.toLocaleString('en-IN')+' L.');

  const totals=purchaseOrderTotals(d);
  check(totals.total>0,'The PO amount must be more than zero.');
  // The payment details may be filled whether or not the full payment is an advance.
  if (d.advanceAmount!==undefined) check(d.advanceAmount>0 && d.advanceAmount<=totals.total,'The amount to pay cannot be more than the PO amount.');
  check(d.tdsAmount===undefined || d.tdsAmount<=(d.advanceAmount??totals.total),'The TDS amount cannot be more than the amount to pay.');
  check(d.tdsPercent===undefined || d.tdsPercent<=100,'TDS cannot be more than 100%.');
  check(d.tdsBase===undefined || d.tdsBase<=totals.total,'The TDS deductible amount cannot be more than the PO amount.');

  let parties={ depot:d.depot }, flags={};
  if (c.siteConfig) {
    parties=siteParties(d,c);
    const master=parties.master;
    if (!(master?.rate>0)) flags.noApprovedDieselRate=true;
    else if (Math.abs(master.rate-totals.dieselRate*1000)>0.5) flags.rateDiffersFromDieselRateMaster=true;
  } else check(accountVendor(d.supplier) || (d.type==='Retail')===(d.supplier===review.pump),'Select the supplier that matches the PO type.');

  // Later entries work in ₹ per KL: the rate includes excise and VAT, as in the Rate Master.
  const rate=money(totals.total/litres*1000), freight=exDepot?money(d.freightRate*1000):0;
  const shortageRate=d.shortageMethod==='Fixed'?money(d.freightDeductionRate*1000)
    : d.shortageMethod==='Percent'?money(rate*d.freightDeductionRate/100) : 0;
  const approvals=['Head – Procurement'];
  if (d.type==='Retail') approvals.push('Director / CMD'); else if (totals.total>review.poSlab) approvals.push('CFO');
  return { litres, rate, vat:Number(vatRow?.rate??0), invoiceDiscount:d.rateBefore===undefined?0:money((d.rateBefore-d.rateAfter)*1000),
    postSaleDiscount:parties.master?.postSaleDiscount??0, ...(parties.master?{rateRef:parties.master.id,rateRevision:parties.master.revision}:{}),
    freight, shortageRate, depot:parties.depot, landed:rate+freight, value:totals.total,
    amount:totals.amount, excise:totals.excise, vatAmount:totals.vat, roundOff:totals.roundOff, footerHeads:totals.footer,
    landedRate:totals.landedRate, amountInWords:rupeesInWords(totals.total), scheduledLitres:scheduled,
    shortageParty:d.shortageFrom==='Transporter'?d.transporter??'Transporter':d.supplier, transitTolerance:d.tolerance,
    // What the payment section works out: the amount to pay, the TDS on it and the net amount.
    ...(pay=>({payAmount:pay.amount,tdsAmount:pay.tds,netPayable:pay.net}))(paymentAmounts({amount:d.advanceAmount??totals.total,tdsBase:d.tdsBase,tdsPercent:d.tdsPercent,tdsAmount:d.tdsAmount})),
    ...flags, approvals };
}
