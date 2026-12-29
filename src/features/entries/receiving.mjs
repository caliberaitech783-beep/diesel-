import { freightPaidByBuyer, freightTypeOf } from './freight-modes.mjs';
import { review, litresAtDip } from './review-masters.mjs';
import { requireValue as check, round } from './entry-rules.mjs';
import { allocatedToOrder } from '../payment-advice/payment-references.mjs';
import { paymentHold } from './material-in-schedules.mjs';

export function gateContext(d,c) {
  const gate=c.linked('gate','E5');
  return { gate, po:c.posted('E2').find(row=>row.id===gate.data.po) };
}
export const receiving = {
  // What came in against one Delivery / Diversion Schedule. It books no stock; the goods receipt note does that.
  E18(d,c) {
    // Invoice quantity is in litres. A tanker carries at most about 40,000 L, so a far larger figure was typed in another unit.
    check(d.invoiceQty===undefined||d.invoiceQty===''||(Number(d.invoiceQty)>0&&Number(d.invoiceQty)<=100000),
      'Invoice Quantity is in litres and '+Number(d.invoiceQty).toLocaleString('en-IN')+' L is more than a tanker carries. Enter the litres on the invoice, for example 35000 for 35 KL.');
    const schedule=c.linked('ds','E4');
    check(!c.reserved('E18').some(row=>row.data.ds===schedule.id),'Material In is already recorded for this Delivery / Diversion Schedule.');
    const vehicle=d.vehicleNo?String(d.vehicleNo).toUpperCase().replace(/[\s-]/g,''):schedule.result.vehicle;
    check(!d.vehicleNo || /^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{4}$/.test(vehicle),'Enter the vehicle number like MH34BZ4428.');
    for (const [key,label] of [['invoiceDate','invoice'],['lrDate','LR']]) check(!d[key] || d[key]<=c.doc.day,'The '+label+' date cannot be after the Material In date.');
    // The gate-in time is typed by hand in India time, as hh:mm with AM or PM.
    check(!d.gateTime || /^(0?[1-9]|1[0-2])[:.][0-5]\d$/.test(String(d.gateTime).trim()),'Enter the Gate Entry Time as hh:mm between 01:00 and 12:59, for example 09:45, then choose AM or PM.');
    check(!d.gateTime || ['AM','PM'].includes(d.gateAmPm),'Choose AM or PM for the Gate Entry Time.');
    const po=c.all.find(row=>row.id===schedule.data.po&&row.type==='E2');
    const hold=paymentHold(schedule,c.all,c.doc.id); check(!hold,hold);
    // The quantity is the schedule's dispatched quantity. An earlier Material In that typed its own keeps it.
    const litres=d.litres??schedule.result.litres;
    return { litres, site:d.receivingSite, schedule:schedule.number, scheduled:schedule.result.litres, ...(d.litres===undefined?{}:{difference:round(d.litres-schedule.result.litres)}),
      order:schedule.result.order??po?.number, orderId:po?.id, party:schedule.result.supplier??po?.data.supplier, material:schedule.data.item, vehicle,
      // The purchase order's Delivery Date and how many days after it the tanker arrived, for a late-delivery report.
      ...(po?.data.deliveryDate?{deliveryDue:po.data.deliveryDate,lateDays:Math.max(0,Math.round((Date.parse(c.doc.day)-Date.parse(po.data.deliveryDate))/864e5))}:{}), approvals:[] };
  },
  // The merged gate entry and goods receipt. It records what came in, what was accepted and where it was put.
  E7(d,c) {
    // A GRN made against a Material In/Gate Entry takes that entry's purchase order, whichever site the order is filed under.
    const inward=d.materialIn?c.all.find(row=>row.type==='E18'&&row.status==='Posted'&&row.number===d.materialIn):null;
    // The invoice attached on the Material In is carried to the GRN when none is attached here.
    if (inward&&!(Array.isArray(d.invoiceFile)&&d.invoiceFile.length)&&Array.isArray(inward.data.invoiceFile)&&inward.data.invoiceFile.length) d.invoiceFile=inward.data.invoiceFile;
    check(!inward || !d.po || !inward.result.orderId || d.po===inward.result.orderId,'Choose the purchase order of the selected Material In No.');
    const po=d.po?(inward?.result.orderId===d.po?c.all.find(row=>row.id===d.po&&row.type==='E2'&&row.status==='Posted'):null)??c.linked('po','E2'):null;
    if (d.ds) check(!po || c.linked('ds','E4').data.po===po.id,'Choose a delivery / diversion schedule of the selected purchase order.');
    const vehicle=String(d.vehicleNo).toUpperCase().replace(/[\s-]/g,'');
    check(/^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{4}$/.test(vehicle),'Enter the vehicle number like MH34BZ4428.');
    // A Material In/Gate Entry is received once.
    if (d.materialIn) {
      check(inward,'Choose a saved Material In No. of the selected site.');
      check(!c.all.some(row=>row.type==='E7'&&row.id!==c.doc.id&&row.data.materialIn===d.materialIn&&!['Draft','Returned','Superseded'].includes(row.status)),'A GRN is already recorded for this Material In No.');
    }
    const materials=d.materials??[];
    check(materials.length,'Add at least one material row.');
    for (const [index,row] of materials.entries()) {
      check(row.invoiceQty>0 && row.receivedQty>0 && row.rate>0,'Material row '+(index+1)+': enter the invoice quantity, the received quantity and the rate.');
    }
    const total=key=>round(materials.reduce((sum,row)=>sum+row[key],0));
    const invoiceLitres=total('invoiceQty'), received=total('receivedQty');
    const value=Math.round(materials.reduce((sum,row)=>sum+row.receivedQty*row.rate,0)*100)/100;
    // The form no longer asks for an accepted quantity: everything received is accepted. A receipt that states one keeps it.
    const accepted=d.acceptedQty??received;
    check(accepted>0 && accepted<=received,'The accepted quantity cannot be more than the '+received.toLocaleString('en-IN')+' L received.');
    for (const [key,label] of [['refDocDate','invoice / reference'],['lrDate','LR'],['loadingDate','loading'],['receiveDate','receiving']]) check(!d[key] || d[key]<=c.doc.day,'The '+label+' date cannot be after the GRN date.');
    check(!d.loadingDate || !d.receiveDate || d.loadingDate<=d.receiveDate,'The receiving date cannot be before the loading date.');
    const tanks=d.compartments??[], tankTotal=key=>round(tanks.reduce((sum,row)=>sum+(row[key]??0),0));
    // The form no longer asks for compartments. A receipt that states them gives each a dip level.
    for (const [index,row] of tanks.entries()) check(row.dipLevel,'Compartment row '+(index+1)+': choose the dip level.');
    const allocation=d.storage??[];
    check(allocation.length && allocation.every(row=>row.storage && row.litres>0),'Choose a storage location and quantity on every storage row.');
    check(new Set(allocation.map(row=>row.storage)).size===allocation.length,'Each storage location can appear once.');
    const allocated=round(allocation.reduce((sum,row)=>sum+row.litres,0));
    check(allocated===accepted,'Storage rows total '+allocated.toLocaleString('en-IN')+' L. They must total the '+(d.acceptedQty===undefined?'received':'accepted')+' quantity of '+accepted.toLocaleString('en-IN')+' L.');
    // Later entries work in ₹ per KL.
    // Freight is the buyer's cost only when it is paid to the transporter (To Pay); under FOR and To Bill it is nil, as on the purchase order.
    const freightPerLitre=d.freightType&&!freightPaidByBuyer(d.freightType)?0:d.freightRate??0;
    const rate=Math.round(value/received*1000*100)/100, freight=freightPerLitre?Math.round(freightPerLitre*1000*100)/100:0;
    // Landed cost of what was received: the diesel amount and the freight on the received quantity. Its rate is that cost per litre received.
    const freightCost=Math.round(freightPerLitre*received*100)/100, landedCost=Math.round((value+freightCost)*100)/100, landedRate=Math.round(landedCost/received*1e5)/1e5;
    const shortage=Math.max(0,round(invoiceLitres-accepted)), excess=Math.max(0,round(received-invoiceLitres));
    return { invoiceLitres, received, accepted, ...(tanks.length?{compartments:tanks.length,tankLoaded:tankTotal('loadQty'),tankReceived:tankTotal('recvQty'),tankShortage:tankTotal('shortLitres')}:{}), shortage, excess, discrepancy:received>invoiceLitres?'Excess':received<invoiceLitres?'Shortage':'No Discrepancy',
      rate, freight, landed:rate+freight, value, freightCost, landedCost, landedRate, basis:po?.data.basis ?? ({'FOR (Delivered)':'Delivered','To Pay (In House)':'Ex-depot','To Pay (Outsourced)':'Ex-depot'})[freightTypeOf(d.freightType)] ?? d.freightType,
      supplier:d.supplier, invoice:d.refDocNo, vehicle, shortageParty:po?.result.shortageParty ?? d.supplier, order:po?.number,
      stockBookedTo:allocation.map(row=>row.storage), generateGRN:false, approvals:[] };
  },
  E5(d,c) {
    const po=c.linked('po','E2');
    // An advance may be paid on an advice filed under another site of the vendor.
    const confirmed=allocatedToOrder(c.all.filter(row=>row.type==='E3'&&row.status==='Posted'),po.id);
    check((c.siteConfig && po.data.terms!=='Advance')||confirmed>=po.result.value,'Treasury must confirm payment for the PO before gate entry.');
    if (po.data.basis==='Ex-depot' && po.data.transporter) check(d.transporter===po.data.transporter,'Use the transporter on the PO.');
    check(/^[A-Z0-9 -]{5,16}$/i.test(d.truck) && /^\d{10}$/.test(d.mobile),'Check the registration and 10-digit driver mobile.');
    check(d.fitness>=c.doc.day && d.licence>=c.doc.day && d.invoiceDate<=c.doc.day,'Check invoice and licence validity dates.');
    const fy = day => Number(day.slice(0,4))-(day.slice(5,7)<'04'?1:0);
    check(!c.all.some(r=>r.id!==c.doc.id && r.type==='E5' && !['Draft','Returned','Superseded'].includes(r.status)
      && r.result.supplier===po.data.supplier && r.data.invoice.toLowerCase()===d.invoice.toLowerCase() && fy(r.data.invoiceDate)===fy(d.invoiceDate)),'This supplier invoice already exists in the financial year.');
    const used=c.sum(c.reserved('E5').filter(r=>r.data.po===po.id),'invoiceLitres');
    check(d.litres>0 && d.litres<=round((po.result.litres-used)*(1+po.result.transitTolerance/100)),'Invoice quantity exceeds the remaining PO balance.');
    const seals=d.seals.split(',').map(s=>s.trim());
    check(seals.every(Boolean) && new Set(seals).size===seals.length && d.sealPhotos.length>=seals.length,'Add a distinct seal number and photo for every compartment.');
    return { supplier:po.data.supplier,depot:po.result.depot??po.data.depot, invoiceLitres:d.litres, compartments:seals.length,approvals:d.intact==='No'?['Site In-charge']:[] };
  },
  E6(d,c) {
    const {gate,po}=gateContext(d,c);
    check(!c.reserved('E6').some(r=>r.data.gate===gate.id),'An inspection already exists for this tanker.');
    const reject=d.decision==='Reject', ug=gate.data.scenario==='UG tank', invoiceLitres=gate.data.litres;
    const instrument=c.siteConfig?.instruments.find(row=>row.code===d.instrument);
    check(c.siteConfig ? instrument && instrument.start<=c.doc.day && c.doc.day<=instrument.due
      && (!ug||reject||instrument.storage===d.tank) : c.doc.day<=review.calibrationDue,
    'Choose a calibrated instrument valid for this inspection and storage location.');
    const item=c.siteConfig?.item??review;
    check(reject || (d.density>=item.densityMin && d.density<=item.densityMax),'Density is outside the item range. Reject or investigate this load.');
    const partial=d.decision==='Accept part, reject part', rejected=partial ? d.rejected??0 : 0;
    check(!partial || (rejected>0 && rejected<invoiceLitres),'Enter the rejected litres, less than the invoice quantity.');
    check(partial || !d.rejected,'Rejected litres apply only to Accept part, reject part.');
    let accepted=0;
    if (ug && !reject) {
      check(d.tank && d.before!==undefined && d.after>d.before,'Select a tank and enter increasing dips.');
      const location=c.siteConfig?.storage.find(row=>row.code===d.tank);
      const opening=litresAtDip(d.before,location?.chart), safe=location?.safe??review.tank.safe;
      const acceptedLitres=round(litresAtDip(d.after,location?.chart)-opening);
      check(opening+invoiceLitres<=safe && c.balance(d.tank)+invoiceLitres<=safe,'There is insufficient safe fill space.');
      accepted=acceptedLitres;
      check(accepted+rejected<=invoiceLitres,'Measured receipt and rejected litres exceed the invoice. Recheck dips.');
    }
    // Rejected litres go back to the supplier: they are neither stock nor shortage.
    const shortage=ug || reject ? round(invoiceLitres-accepted-rejected) : 0;
    const exception=reject || partial || shortage>invoiceLitres*po.result.transitTolerance/100;
    check(!shortage || reject || partial || d.decision==='Accept with shortage','Choose Accept with shortage.');
    check(!exception || d.reason,'Select a shortage or rejection reason.');
    return { accepted,shortage,invoiceLitres,...(partial?{rejected}:{}),openingTT:!ug&&!reject?round(invoiceLitres-rejected):0,generateGRN:ug&&!reject,
      approvals:exception?['Site In-charge','Project Manager']:['Site In-charge'] };
  },
};
