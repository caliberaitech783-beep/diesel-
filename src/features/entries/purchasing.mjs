import { locationName, deliveryDays, addDays } from './site-locations.mjs';
import { review, ratePerKL } from './review-masters.mjs';
import { requireValue as check, round, money, dayBefore } from './entry-rules.mjs';
import { effectiveRecord } from './site-commercial.mjs';
import { requiredDate, indentLitres, formatIndentNumber } from './indent-details.mjs';
import { singlePageOrder } from './purchase-order.mjs';
import { calculatedDeduction, financialYearStart, tdsRuleFor } from './tds-deduction.mjs';
import { allocatedToOrder, resolvePaymentReferences } from '../payment-advice/payment-references.mjs';

function siteOrder(data,c) {
  const config=c.siteConfig, day=c.doc.day;
  const supplier=config.accounts.find(account=>account.code===data.supplier);
  check(supplier && supplier.pump===(data.type==='Retail'),'Choose an approved supplier or pump matching the PO type.');
  const depot=data.depot || (supplier.pump ? supplier.code : undefined);
  check(depot && (supplier.pump ? depot===supplier.code : config.depots.some(row=>row.supplier===supplier.code&&row.code===depot)),
    'Choose an approved depot for this supplier.');
  const rate=effectiveRecord(config.rates,day,row=>row.supplier===supplier.code&&row.depot===depot&&row.basis===data.basis);
  check(rate?.rate>0&&rate.vat>=0&&rate.vat<=100,'Approve one effective Diesel Rate for this supplier, depot and price basis.');
  const freight=data.basis==='Ex-depot' ? effectiveRecord(config.freightRates,day,row=>row.transporter===data.transporter
    && row.depot===depot && [c.doc.site,...config.locations.map(location=>location.code)].includes(row.destination)) : null;
  if (data.basis==='Ex-depot') {
    check(config.accounts.some(account=>account.code===data.transporter&&!account.pump)
      && freight?.rate>=0 && freight.shortageRate>=0,'Approve an applicable freight rate and transporter for this site.');
  }
  return { rate:rate.rate, rateRef:rate.id, rateRevision:rate.revision, vat:rate.vat, invoiceDiscount:rate.invoiceDiscount,
    postSaleDiscount:rate.postSaleDiscount, freight:freight?.rate??0, shortageRate:freight?.shortageRate??rate.rate, depot };
}

export function approvedDeduction(amount,account,input) {
  if (!account?.tds) check(!input,'The approved account is outside the deduction workflow.');
  else check(input!==undefined && input>=0 && input<=amount,'Enter the deduction amount approved by Accounts, including zero if applicable.');
  return money(input??0);
}

// An approved Tax Master (TDS) rule works the deduction out. Without one, Accounts enters its approved amount.
export function accountDeduction(c,account,kind,base,ceiling,input) {
  const rule=account?.tds ? tdsRuleFor(c.siteConfig.tdsRules,account,kind,c.doc.day) : null;
  if (!rule) return { tds:approvedDeduction(ceiling,account,input) };
  // A freight deduction is always worked out by its rule. On a payment advice Accounts may type the TDS amount instead.
  check(input===undefined||kind==='purchase','Leave the deduction blank. The approved Tax Master (TDS) rule works it out.');
  const [type,party,value]=kind==='purchase' ? ['E3','supplier',row=>row.result.valueBeforeVat??row.result.amount] : ['E9','party',row=>row.result.freight];
  const prior=c.all.filter(row=>row.id!==c.doc.id&&row.type===type&&row.status==='Posted'&&row.day>=financialYearStart(c.doc.day)
    &&row.day<=c.doc.day&&row.result[party]===account.code);
  const total=rows=>rows.reduce((sum,row)=>sum+value(row),0);
  const deduction=calculatedDeduction({rule,account,kind,base,priorBase:total(prior),priorUntaxed:total(prior.filter(row=>!row.result.tds))});
  check(deduction.tds<=ceiling,'The calculated deduction exceeds this payment. Review earlier untaxed bills with Accounts.');
  if (input!==undefined) return { ...deduction, tds:approvedDeduction(ceiling,account,input), tdsWorked:deduction.tds };
  return deduction;
}

export const purchasing = {
  E1(d,c) {
    const storage = c.siteConfig?.storage ?? [
      {code:review.tank.label,type:'UG tank',safe:review.tank.safe},{code:review.bowser.label,type:'Bowser',safe:review.bowser.safe},
    ];
    const stock = round(storage.reduce((sum,location)=>sum+c.balance(location.code),0));
    const inTransit = Math.max(0,round(c.sum(c.posted('E2'),'litres')-c.sum(c.posted('E7'),'invoiceLitres')));
    const average = c.sum(c.posted('E11').filter(r=>r.day>=dayBefore(c.doc.day,6)),'litres')/7;
    const tankCapacity = storage.filter(location=>location.type==='UG tank').reduce((sum,location)=>sum+location.safe,0);
    const suggested = Math.max(0,round(tankCapacity-stock-inTransit));
    const litres=indentLitres(d);
    check(litres>0,'Enter a positive requested quantity.');
    const legacyDate=typeof d.requiredBy==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d.requiredBy);
    if (legacyDate) check(d.requiredBy>=c.doc.day,'Choose a required-by date on or after the request.');
    const due=legacyDate?d.requiredBy:requiredDate(c.doc.day,d.requiredBy);
    check(litres<=suggested || d.reason,'Select a reason for requesting more than suggested.');
    // An indent is open while it waits for approval or still has quantity without a purchase order.
    const openIndents = c.reserved('E1').filter(r=>!r.closed).filter(r=>r.status!=='Posted'
      || r.result.litres>c.sum(c.reserved('E2').filter(p=>p.data.indent===r.id),'litres'));
    check(!openIndents.length || d.reason,'Indent '+(formatIndentNumber(openIndents[0]?.number)||'for this site')+' is still open. Select a reason to raise another.');
    const approvals = ['Project Manager','Head – Procurement'];
    if (litres>review.indentSlab) approvals.push('Director / CMD');
    const item = c.siteConfig?.item;
    return { item:item?item.code+' · '+item.name:review.item, ...(!legacyDate?{requiredDate:due}:{}), litres, stock, inTransit, averageDaily:round(average), daysOfStock:average?round(stock/average):null, suggested,
      otherOpenIndents:openIndents.length, ...(openIndents.length ? {openIndentNumbers:openIndents.map(r=>r.number).filter(Boolean).join(', ')} : {}), approvals };
  },
  E2(d,c) {
    // The Delivery Date is not chosen: it is the PO date plus 4 days (Chandrapur, Nagpur) or 6 days (Madhya Pradesh).
    // A PO amendment: the order it amends, posted at this site; the amended order keeps its own date.
    const amended=d.amendOf?c.all.find(row=>row.id===d.amendOf&&row.type==='E2'):null;
    if (d.amendOf) {
      check(amended&&amended.status==='Posted'&&amended.site===c.doc.site,'The purchase order being amended is not an approved order of this site. Open Amend PO from the approved order.');
      check(String(d.amendReason??'').trim(),'Give the reason for the amendment.');
    }
    const days=deliveryDays(locationName(c.doc.site));
    if (days) d.deliveryDate=addDays(amended?.day??c.doc.day,days);
    else if (d.deliveryDate) check(d.deliveryDate>=c.doc.day,'The Delivery Date is before the PO date. Choose a date from the PO date onwards.');
    const indent = c.linked('indent','E1');
    if (indent.closed) {
      check(amended,'The Diesel indent '+formatIndentNumber(indent.number)+' is closed, so no purchase order can be made from it. Choose another approved indent, or raise a new one.');
      check(round(d.kl===undefined?Number(d.litres??0):d.kl*1000)<=amended.result.litres,'The Diesel indent '+formatIndentNumber(indent.number)+' is closed, so this amendment cannot order more than the '+amended.result.litres.toLocaleString('en-IN')+' litres already ordered.');
    }
    const allocated = c.sum(c.reserved('E2').filter(p=>p.data.indent===indent.id),'litres');
    if (d.kl===undefined) return singlePageOrder(d,c,indent,allocated);
    const litres=round(d.kl*1000);
    check(litres>0 && litres<=round(indent.result.litres-allocated),'PO quantity exceeds the remaining indent balance.');
    check(d.basis!=='Ex-depot' || d.transporter,'Select the transporter for an ex-depot purchase.');
    if (!c.siteConfig) check((d.type==='Retail')===(d.supplier===review.pump),'Select the supplier that matches the PO type.');
    const pricing=c.siteConfig ? siteOrder(d,c) : {rate:ratePerKL(),freight:d.basis==='Ex-depot'?review.freightPerKL:0,state:review.projectState[c.doc.site]};
    const {rate,freight}=pricing, value=money(d.kl*rate);
    const approvals=['Head – Procurement'];
    if (d.type==='Retail') approvals.push('Director / CMD'); else if (value>review.poSlab) approvals.push('CFO');
    const transitTolerance=d.tolerance??c.limits.tolerance;
    check(transitTolerance<=c.limits.tolerance,'Transit tolerance can only be lowered.');
    return { litres,...pricing,landed:rate+freight,value,shortageParty:d.basis==='Ex-depot'?d.transporter:d.supplier,transitTolerance,approvals };
  },
  E4(d,c) {
    const po=c.linked('po','E2');
    check(d.deliveryDate>=c.doc.day,'Choose a delivery date on or after the schedule date.');
    check(d.litres>0,'Enter the quantity to dispatch.');
    const vehicle=String(d.vehicleNo).toUpperCase().replace(/[\s-]/g,'');
    check(/^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{4}$/.test(vehicle),'Enter the vehicle number like MH34BZ4428.');
    // Pulse's own schedule of the whole PO does not count: a typed schedule replaces it (see the entry store).
    const scheduled=c.sum(c.reserved('E4').filter(row=>row.data.po===po.id&&!row.result?.auto),'litres');
    check(round(scheduled+d.litres)<=po.result.litres,'This schedule takes the dispatches past the purchase order quantity. '
      +Math.max(0,round(po.result.litres-scheduled)).toLocaleString('en-IN')+' L is left to schedule.');
    return { litres:d.litres, order:po.number, supplier:po.data.supplier, vehicle, balance:round(po.result.litres-scheduled-d.litres), approvals:[] };
  },
  E3(d,c) {
    const selection=d.references?.length ? resolvePaymentReferences(c.doc,c.all,d.references) : null;
    check(!selection || !d.po,'Choose either payment references or the earlier single PO field.');
    // With neither references nor the earlier single PO, the advice is paid on account: to a party, with a remark saying why.
    const onAccount=!selection&&!d.po;
    if (onAccount) {
      check(typeof d.party==='string'&&d.party.trim(),'Choose the party name.');
      check(d.amount>0,'Enter the amount to debit.');
      // The narration says why: it reads "Being amount paid on account to …" unless typed. Older advices carry a remark.
      check([d.narration,d.remarks].some(note=>typeof note==='string'&&note.trim()),'Add a narration saying why this payment has no bill or purchase order.');
    }
    const po=selection||onAccount?null:c.linked('po','E2');
    const amount=selection?.amount??money(d.amount), supplierCode=selection?.supplier??(onAccount?d.party.trim():po.data.supplier);
    if (selection) check(d.amount===undefined || money(d.amount)===amount,'The payment amount must equal the selected reference amounts.');
    else if (!onAccount) check(amount>0 && amount<=money(po.result.value-allocatedToOrder(c.reserved('E3'),po.id)),'Amount exceeds the unpaid PO balance.');
    check(d.utrNo===undefined||/^[A-Za-z0-9-]{5,40}$/.test(String(d.utrNo)),'Check the UTR number: 5 to 40 letters, digits or hyphens.');
    const carried=selection?{allocations:selection.allocations,sources:selection.sources}:onAccount?{onAccount:true,allocations:[],sources:[]}:{};
    // TDS 194Q is deducted once on every rupee of basic value, at whichever comes first: an advance or the bill.
    //  · An advance (a purchase order paid before its bill): TDS on the "Basic amount for TDS" Accounts types for it
    //    (the advance's basic value, without excise and VAT), to the nearest rupee. It is counted against the PO, so the
    //    PO's bills deduct TDS only on the basic left over.
    //  · A passed bill: its TDS was deducted when the bill was passed, so paying it deducts none.
    const orderShare=selection?money(selection.allocations.filter(row=>row.kind==='Order').reduce((sum,row)=>sum+row.amount,0)):onAccount?0:amount;
    const once=result=>{
      // On account: TDS is worked on the Basic amount for TDS when Accounts types one, otherwise on the amount.
      if (onAccount) {
        if (d.tdsBasic===undefined||d.tdsBasic===null||d.tdsBasic==='') return result;
        const basic=money(d.tdsBasic);
        check(basic>=0&&basic<=amount,'The Basic amount for TDS cannot be more than the amount to debit of ₹ '+amount.toLocaleString('en-IN',{minimumFractionDigits:2})+'.');
        const rate=Number(result.tdsRate??d.tdsPercent??0), worked=rate>0?Math.round(basic*rate/100):0, tds=d.tds===undefined?worked:Math.round(Number(d.tds));
        const { tdsWorked: _drop, ...rest } = result;
        return { ...rest,tds,tdsBase:basic,tdsBasic:basic,tdsRate:rate,...(d.tds===undefined?{}:{tdsWorked:worked}),...onTds(tds) };
      }
      const rate=Number(result.tdsRate??d.tdsPercent??(result.tds>0&&result.tdsBase>0?result.tds/result.tdsBase*100:0));
      // No TDS percent and no TDS yet. The percent may come from the Tax Master on the form (TDS nature), which the server
      // is not sent until the TDS is worked, so an advance keeps its Basic amount for TDS as the base and the form works
      // the TDS on it; with no advance there is nothing deductible.
      if (!(rate>0)&&!(result.tds>0)) {
        const typed=orderShare>0&&d.tdsBasic!==undefined&&d.tdsBasic!==null&&d.tdsBasic!=='';
        return typed?{ ...result,tdsBase:money(d.tdsBasic),tdsBasic:money(d.tdsBasic),tdsAdvance:true }:{ ...result,tdsBase:0 };
      }
      let basic=0;
      if (orderShare>0) {
        check(d.tdsBasic!==undefined&&d.tdsBasic!==null&&d.tdsBasic!=='','Enter the Basic amount for TDS: the basic value of this advance of ₹ '+orderShare.toLocaleString('en-IN',{minimumFractionDigits:2})+', without excise and VAT. TDS is worked on it.');
        basic=money(d.tdsBasic);
        check(basic>=0&&basic<=orderShare,'The Basic amount for TDS cannot be more than the advance of ₹ '+orderShare.toLocaleString('en-IN',{minimumFractionDigits:2})+'.');
      }
      const worked=Math.round(basic*rate/100), tds=d.tds===undefined?worked:Math.round(Number(d.tds));
      const { tdsWorked: _drop, ...rest } = result;
      return { ...rest,tds,tdsBase:basic,tdsRate:rate,...(orderShare>0?{tdsBasic:basic,tdsAdvance:true}:{}),...(d.tds===undefined?{}:{tdsWorked:worked}),...onTds(tds) };
    };
    // Surcharge and cess on TDS are typed by Accounts and come off the bank payment with the TDS.
    const onTds=tds=>{
      const surcharge=money(d.surcharge??0),cess=money(d.cess??0);
      check(money(tds+surcharge+cess)<=amount,'TDS, surcharge and cess together cannot be more than the amount to pay.');
      return {...(surcharge?{surcharge}:{}),...(cess?{cess}:{}),net:money(amount-tds-surcharge-cess)};
    };
    if (c.siteConfig) {
      const supplier=c.siteConfig.accounts.find(account=>account.code===supplierCode);
      check(supplier?.bankVerified,'Verify the supplier bank record in the approved Account Master.');
      const valueBeforeVat=selection?.valueBeforeVat??(onAccount?amount:money(amount/(1+(po.result.vat??0)/100)));
      const deduction=accountDeduction(c,supplier,'purchase',valueBeforeVat,amount,d.tds);
      return once({ ...carried,supplier:supplier.code,bank:'Verified supplier account',amount,valueBeforeVat,...deduction,...onTds(deduction.tds),
        approvals:['Head – Accounts'] });
    }
    const yearStart=Number(c.doc.day.slice(0,4))-(c.doc.day.slice(5,7)<'04'?1:0)+'-04-01';
    const paid=c.all.filter(r=>r.id!==c.doc.id&&r.type==='E3'&&r.status==='Posted'&&r.day>=yearStart&&r.day<=c.doc.day&&r.result.supplier===supplierCode)
      .reduce((sum,r)=>sum+r.result.amount,0);
    const taxable=Math.min(amount,Math.max(0,paid+amount-review.purchaseTdsThreshold))/(1+review.vatPercent/100);
    const worked=review.purchaseTdsEligible?money(taxable*review.purchaseTdsPercent/100):0;
    if (d.tds!==undefined) check(d.tds>=0&&d.tds<=amount,'The TDS amount cannot be more than the amount to pay.');
    const tds=d.tds===undefined?worked:money(d.tds);
    const rateGiven=Number(d.tdsPercent);
    return once({ ...carried,supplier:supplierCode, bank:review.bank, amount,...(selection?{valueBeforeVat:selection.valueBeforeVat}:{}),tds,...(d.tds===undefined?{}:{tdsWorked:worked}),
      tdsRate:rateGiven>0?rateGiven:review.purchaseTdsEligible?review.purchaseTdsPercent:0,tdsBase:money(taxable),...onTds(tds),approvals:['Head – Accounts'] });
  },
};
