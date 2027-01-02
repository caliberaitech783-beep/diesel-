import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { purchaseOrderPdf, purchaseOrderSheet, purchaseOrdersPdf, registerPdf } from './purchase-order-pdf.mjs';
import { purchaseOrderExportRows, purchaseOrdersOnly } from './entry-register.mjs';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { review, roleKey } from './review-masters.mjs';
import { byId } from './catalog.mjs';
import { businessDay } from './entry-rules.mjs';
import { detailPage, registerPage } from './entry-page.mjs';
import { sourceChoices } from './entry-choices.mjs';
import { purchaseOrderTotals, rupeesInWords } from './assets/purchase-order-totals.js';

const day=businessDay();
const actor=(role,site='Jayant')=>({site,profile:roleKey(role),id:site+'-'+roleKey(role),name:role});
function setup(t) {
  const db=openDieselDatabase(':memory:');t.after(()=>db.close());
  const store=createEntryStore(db);
  const submit=(type,data,action='Submit')=>store.write(randomUUID(),actor(byId[type].maker),{type,rev:0,day,action,data});
  function approve(doc) {
    while(doc.status==='Awaiting approval') doc=store.write(doc.id,actor(doc.result.approvals[doc.stage]),{action:'Approve',rev:doc.rev});
    return doc;
  }
  const indent=approve(submit('E1',{litres:40000,requiredBy:0,reason:review.reasons[0]}));
  const order={indent:indent.id,supplier:review.supplier,depot:review.depot,basis:'Ex-depot',transporter:review.transporter,terms:'Advance',
    deliveryDate:day,undersigned:'Pratik Ashok Bisen',transactionType:'Inter State',supplyNature:'Non-GST Supplies',freightRate:6.2,loadingOnGross:'Yes',
    litres:40000,rateBefore:107.95274,rateAfter:107.95274,exciseRate:7.8,vatPercent:14.9,tolerance:0,shortageFrom:'Transporter',shortageMethod:'None',
    advanceAmount:1000000,deliveries:JSON.stringify([{date:day,location:'Jayant',litres:20000,vehicle:'MH34BZ4428'},{date:day,location:'Jayant',litres:'20000',vehicle:'mh 34 bz 5172',transporter:'Shree Vinayak Transport'}])};
  return {store,submit,approve,indent,order,db};
}

test('purchase order totals follow excise per litre, VAT on amount plus excise, and a whole-rupee round-off', () => {
  const {rows:legacyRows,dieselRate:_diesel,freightRate:_freight,...totals}=purchaseOrderTotals({litres:40000,rateAfter:107.95274,exciseRate:7.8,vatPercent:14.9});
  assert.deepEqual(legacyRows.map(row=>[row.head,row.legend,row.on,row.value]),[['Basic Excise Duty','OQA',40000,312000],['VAT','PRA',4630109.6,689886.33],['Round Off','LSA',null,0.07]]);
  assert.deepEqual(totals,{litres:40000,netRate:107.95274,amount:4318109.6,excise:312000,vatBase:4630109.6,vat:689886.33,roundOff:0.07,
    footer:1001886.4,total:5319996,landedRate:132.9999});
  assert.equal(rupeesInWords(5319996),'Rupees Fifty Three Lakh Nineteen Thousand Nine Hundred Ninety Six Only');
  assert.equal(rupeesInWords(120000000.5),'Rupees Twelve Crore and Fifty Paise Only');
  assert.equal(rupeesInWords(0),'');
  assert.equal(purchaseOrderTotals({}).total,0);
});

test('a single-page purchase order saves its schedule and carries rates forward per KL', t => {
  const {submit,approve,order}=setup(t);
  const po=submit('E2',order);
  assert.equal(po.status,'Awaiting approval');
  assert.equal(po.data.type,'Bulk');
  assert.equal(po.data.deliveries.length,2);
  assert.deepEqual(po.data.deliveries[1],{date:day,location:'Jayant',litres:20000,vehicle:'mh 34 bz 5172',transporter:'Shree Vinayak Transport'});
  const r=po.result;
  assert.deepEqual([r.litres,r.value,r.amount,r.excise,r.vatAmount,r.roundOff,r.footerHeads,r.landedRate],[40000,5319996,4318109.6,312000,689886.33,0.07,1001886.4,139.1999]);
  assert.deepEqual([r.rate,r.vat,r.freight,r.landed,r.invoiceDiscount,r.shortageRate,r.shortageParty,r.transitTolerance],
    [132999.9,14.9,6200,139199.9,0,0,review.transporter,0]);
  assert.equal(r.amountInWords,'Rupees Fifty Three Lakh Nineteen Thousand Nine Hundred Ninety Six Only');
  assert.deepEqual(r.approvals,['Head – Procurement']);
  assert.equal(approve(po).status,'Posted');
  // Payment advice still works against the PO amount.
  const advice=submit('E3',{po:po.id,amount:1000000});
  assert.equal(advice.result.amount,1000000);
});

test('a single-page purchase order is checked before it is saved', t => {
  const {submit,order}=setup(t);
  const rows=changes=>JSON.stringify(JSON.parse(order.deliveries).map((row,index)=>({...row,...(changes[index]??{})})));
  assert.throws(()=>submit('E2',{...order,deliveries:rows([{litres:15000}])}),/must total the Diesel Qty of 40,000 L/);
  assert.throws(()=>submit('E2',{...order,deliveries:rows([{vehicle:'TRUCK-1'}])}),/Delivery row 1: enter the vehicle number/);
  assert.throws(()=>submit('E2',{...order,deliveries:rows([{},{date:'2099-01-01'}])}),/Delivery row 2: the date must fall/);
  assert.throws(()=>submit('E2',{...order,deliveries:'not json'}),/Check the rows in Delivery \/ diversion schedule/);
  assert.throws(()=>submit('E2',{...order,litres:50000}),/remaining indent balance/);
  assert.throws(()=>submit('E2',{...order,rateAfter:120}),/cannot be higher/);
  // The Delivery Date is not chosen: it is the PO date plus 6 days in Madhya Pradesh (Jayant), whatever is sent.
  const later=days=>{const date=new Date(day+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);};
  assert.throws(()=>submit('E2',{...order,undersigned:''}),/undersigned/);
  assert.throws(()=>submit('E2',{...order,tolerance:2}),/can only be lowered/);
  assert.throws(()=>submit('E2',{...order,shortageMethod:'Fixed'}),/freight deduction rate/);
  assert.throws(()=>submit('E2',{...order,advanceAmount:6000000}),/amount to pay cannot be more than the PO amount/);
  assert.throws(()=>submit('E2',{...order,shortageMethod:'Fixed',freightDeductionRate:95}),/Fixed deduction the freight deduction rate is the Gross Invoice Rate ₹ 107\.95274 from the Rate Master, not ₹ 95/);
  const fixed=submit('E2',{...order,shortageMethod:'Fixed',freightDeductionRate:107.95274});
  assert.equal(fixed.result.shortageRate,107952.74);
  // The delivery date, the transporter and the delivery \/ diversion schedule are no longer needed, and a vendor comes from the Account Master.
  const {submit:again,order:plain}=setup(t);
  const lean=again('E2',{...plain,deliveryDate:undefined,transporter:undefined,deliveries:'',basis:'To Bill',freightRate:0,supplyNature:'Taxable Supplies',supplier:'SANDEEP GASOLENES'});
  assert.deepEqual([lean.status,lean.data.supplier,lean.data.basis,lean.result.freight,lean.result.shortageParty],['Awaiting approval','SANDEEP GASOLENES','To Bill',0,'Transporter']);
  assert.equal(lean.data.deliveryDate,later(6),'the Delivery Date is filled in as the PO date plus 6 days, though none was sent');
  // A draft can be kept half-filled.
  assert.equal(submit('E2',{indent:order.indent,litres:100},'Save draft').status,'Draft');
});

test('New entry on Purchase order opens the one-page form', t => {
  const {store,indent}=setup(t);
  const buyer={...actor('Procurement Executive'),businessDay:day,employee:{name:'Pratik Ashok Bisen',empId:'E100'}};
  const draft=store.fresh('E2',buyer);
  const html=detailPage(buyer,draft,[indent],[],null,store.definition('E2','Jayant'));
  for (const text of ['Diesel Purchase Order','Purchase Order Details','Vendor Details','Tax &amp; Supply','Freight &amp; Logistics','PO Posting Date','Expected Delivery Date',
    'Material Details','<th>Basic Rate','<th>Basic Amount','Gross Invoice Rate (₹/L)','P.O. Amount','Tolerance &amp; Shortage','>Payment</span>','Landing on Gross',
    'value="Save draft">Save as Draft<','value="Submit">Save PO<','purchase-order-form.js']) assert.ok(html.includes(text),text);
  // Save PO shows a preview first, and Preview opens it at any time.
  assert.match(html,/value="Save draft">Save as Draft<\/button><button class="secondary" type="button" data-po-preview>Preview<\/button><button class="primary" type="submit" value="Submit">Save PO</);
  assert.match(html,/<dialog class="po-preview" data-po-preview-dialog/);
  // The Lifting Location lists the chosen vendor's depots, so it is filled after the vendor and never blocks choosing or changing it.
  assert.equal((html.match(/data-fill-after="\[data-search-for=supplier\]"/g)??[]).length,2);
  const script=readFileSync(new URL('./assets/purchase-order-form.js',import.meta.url),'utf8');
  assert.match(script,/Save PO stays off until the order has been previewed/);
  assert.match(script,/ready\(false\);\n  const open/);
  assert.match(html,/data-delivery-window="\{&quot;CMPL Chandrapur&quot;:4,&quot;CMPL Madhya Pradesh&quot;:6,&quot;CMPL Nagpur&quot;:4\}"/);
  assert.match(html,/data-search-for="indent"[^>]*value=""/,'the indent starts blank and is searched');
  assert.ok(html.includes('&quot;value&quot;:&quot;'+indent.id+'&quot;') && html.includes('&quot;remaining&quot;:40000'));
  assert.match(html,/aria-label="Show approved indents"/);
  assert.match(html,/data-search-for="supplier"/);
  assert.match(html,/<option value="SANDEEP GASOLENES" data-value="SANDEEP GASOLENES" data-kind="RETAIL">/);
  // Transporter Name lists only the TRANSPORTER accounts of the Account Master.
  const transporters=[...(html.match(/<select name="transporter"[\s\S]*?<\/select>/)?.[0]??'').matchAll(/<option value="([^"]+)"/g)].map(match=>match[1]);
  assert.ok(transporters.includes('ASHOK ROADWAYS') && transporters.includes('VIP TRANSPORT'));
  assert.ok(!transporters.includes('NAYARA ENERGY LIMITED') && !transporters.includes('SANDEEP GASOLENES'),'suppliers and pumps are not transporters');
  assert.match(html,/SANDEEP GASOLENES&quot;:\{&quot;address&quot;:&quot;2, AT-GHUGGUS PHATA, GHUGGUS ROAD, CHANDRAPUR, MAHARASHTRA, 442401&quot;/);
  // A new order starts blank: the browser is told not to bring back earlier text, and nothing is preselected.
  assert.match(html,/<form id="entry-form"[^>]*autocomplete="off">/);
  assert.match(html,/<select name="type" data-required="true" ><option value="" selected>Select…<\/option><option value="Bulk">Bulk<\/option>/);
  assert.match(html,/<input type="hidden" name="terms" value="">/,'the payment answer is given on the payment page');
  assert.ok(!html.includes('Is Full Payment as Advance?'));
  // A new order offers no Percent shortage deduction; an order saved with one keeps it.
  assert.match(html,/<select name="shortageMethod"[^>]*><option value="" selected>Select…<\/option><option value="None">None<\/option><option value="Fixed">Fixed<\/option><\/select>/);
  assert.match(detailPage(buyer,{...draft,data:{...draft.data,shortageMethod:'Percent'}},[indent],[],null,store.definition('E2','Jayant')),/<option value="Percent" selected>Percent<\/option>/);
  for (const gone of ['Final Calculation','Add footer row','data-foot=','Net Rate','Landed Rate (per Litre)','Total Footer Heads']) assert.ok(!html.includes(gone),gone);
  for (const gone of ['data-deliveries','Add delivery row','>Paid<','GST Supplies<','Loading on Gross']) assert.ok(!html.includes(gone)||gone==='GST Supplies<'&&!html.includes('>GST Supplies<'),gone);
  assert.match(html,/<option value="Taxable Supplies">Taxable Supplies<\/option>/);
  // Freight Type offers FOR, To Pay (In House) and To Pay (Outsourced); Freight by records who carries a To Pay load.
  assert.match(html,/<option value="Delivered" data-by="">FOR \(Delivered\)<\/option><option value="Ex-depot" data-by="In House">To Pay \(In House\)<\/option><option value="Ex-depot" data-by="Outsourced">To Pay \(Outsourced\)<\/option><\/select><input type="hidden" name="freightBy" value="">/);
  assert.match(html,/data-in-house="CALIBER MINING AND LOGISTICS LIMITED"/);
  assert.match(html,/<option value="CALIBER MINING AND LOGISTICS LIMITED">CALIBER MINING AND LOGISTICS LIMITED<\/option>/,'the in-house transporter is on the list for To Pay (In House)');
  assert.match(html,/data-loading-gross checked><input type="hidden" name="loadingOnGross" value="Yes">Landing on Gross/);
  assert.match(html,/<label><span>Expected Delivery Date<\/span><input name="deliveryDate" type="date" readonly tabindex="-1"/);
  assert.ok(!html.includes('Record Information'),'record information is in the top-right strip only');
  assert.match(html,/id="rail-toggle"/);
  assert.match(html,/name="undersigned" type="hidden"[^>]*value="Pratik Ashok Bisen · E100"/);
  assert.ok(html.indexOf('class="po-employee"') < html.indexOf('<form id="entry-form"'), 'employee is outside the form');
  const {employee:_none,...unmatched}=buyer;
  assert.match(detailPage({...unmatched,requestedBy:'SIDDHARTH HOONKA'},draft,[indent],[],null,store.definition('E2','Jayant')),/name="undersigned" type="hidden"[^>]*value="SIDDHARTH HOONKA"/);
  assert.match(html,/<option value="Ex-depot" data-by="Outsourced">To Pay \(Outsourced\)<\/option>/);
  assert.doesNotMatch(html,/name="kl"/);
  assert.doesNotMatch(html,/data-step/);
});

test('the maker reopens a purchase order awaiting approval, edits it and sends it again', t => {
  const {store,submit,approve,order,db}=setup(t);
  let po=submit('E2',order);
  assert.equal(po.status,'Awaiting approval');
  const maker=actor('Procurement Executive'), number=po.number;
  assert.match(detailPage(maker,po,store.list('Jayant'),[]),/value="Edit">Edit PO<\/button>/);
  const other=detailPage(actor('Site Store'),po,store.list('Jayant'),[]);
  assert.doesNotMatch(other,/value="Edit"/);
  assert.match(other,/<button>Edit as Procurement Executive<\/button>/);
  assert.throws(()=>store.write(po.id,actor('Site Store'),{action:'Edit',rev:po.rev}),/original maker/);
  po=store.write(po.id,actor(po.result.approvals[0]),{action:'Approve',rev:po.rev});
  if (po.status==='Awaiting approval') {
    po=store.write(po.id,maker,{action:'Edit',rev:po.rev});
    assert.deepEqual([po.status,po.stage,po.number],['Draft',0,number]);
    assert.match(detailPage(maker,po,store.list('Jayant'),[]),/value="Submit">Save PO<\/button>/);
    po=store.write(po.id,maker,{type:'E2',action:'Submit',rev:po.rev,day,data:{...order,tolerance:1}});
    assert.deepEqual([po.status,po.stage,po.number,Number(po.data.tolerance)],['Awaiting approval',0,number,1]);
  }
  const posted=submit('E1',{litres:100,requiredBy:0,reason:review.reasons[0]});
  // Any other saved entry can be reopened by the person who made it while nothing has been made from it.
  assert.throws(()=>store.write(posted.id,{...actor('Site In-charge'),id:'someone-else'},{action:'Edit',rev:posted.rev}),/only the person who made it, or a Diesel administrator/);

  // After approval the order is final: no Edit button and no way to reopen it.
  po=approve(po.status==='Draft'?store.write(po.id,maker,{type:'E2',action:'Submit',rev:po.rev,day,data:order}):po);
  assert.equal(po.status,'Posted');
  assert.doesNotMatch(detailPage(maker,po,store.list('Jayant'),[]),/value="Edit"|Edit as Procurement Executive/);
  assert.throws(()=>store.write(po.id,maker,{action:'Edit',rev:po.rev}),/An approved purchase order cannot be edited/);
});

test('footer heads and legends chosen on the order decide how each amount is worked out', t => {
  const rows=[{head:'Basic Excise Duty',legend:'OQA',rate:2},{head:'Discount',legend:'PAD',rate:10},{head:'VAT',legend:'PRA',rate:10},
    {head:'Cess',legend:'LSA',rate:50.4},{head:'',legend:''},{head:'Round Off',legend:'LSA'}];
  const totals=purchaseOrderTotals({litres:100,rateAfter:90,footerRows:rows});
  // 9,000 basic; +200 excise on quantity; -900 discount on the basic amount; +830 VAT on the running 8,300; +50.40 lump sum; rounded.
  assert.deepEqual(totals.rows.map(row=>[row.on,row.value]),[[100,200],[9000,-900],[8300,830],[null,50.4],[null,0],[null,-0.4]]);
  assert.deepEqual([totals.amount,totals.excise,totals.vat,totals.vatBase,totals.roundOff,totals.footer,totals.total,totals.landedRate],[9000,200,830,8300,-0.4,180,9180,91.8]);
  assert.equal(purchaseOrderTotals({litres:100,rateAfter:90,footerRows:[{head:'Cess',legend:'OQD',rate:0.255}]}).total,8974.5,'without Round Off the amount is not rounded');

  const {submit,order,store}=setup(t);
  const {exciseRate,vatPercent,...base}=order;
  assert.throws(()=>submit('E2',{...base,footerRows:JSON.stringify([{head:'Octroi',legend:'LSA',rate:1}])}),/Footer row 1: choose a footer head from the list/);
  assert.throws(()=>submit('E2',{...base,footerRows:JSON.stringify([{head:'VAT',legend:'XYZ',rate:1}])}),/Footer row 1: choose a legend from the list/);
  assert.throws(()=>submit('E2',{...base,footerRows:JSON.stringify([{head:'VAT',legend:'PRA',rate:101}])}),/a percent cannot be more than 100/);
  assert.throws(()=>submit('E2',{...base,footerRows:JSON.stringify([{head:'VAT',legend:'PRA'}])}),/enter the rate or percent/);

  const po=submit('E2',{...base,depot:'IOCL Tadali depot',footerRows:JSON.stringify(rows.filter(row=>row.head)),advanceAmount:100});
  assert.deepEqual([po.status,po.data.depot,po.result.vat,po.result.excise,po.result.vatAmount,po.data.footerRows.length],['Awaiting approval','IOCL Tadali depot',10,80000,396629.86,5]);
  const buyer={...actor('Procurement Executive'),businessDay:day};
  const html=detailPage(buyer,store.fresh('E2',buyer),[],[],null,store.definition('E2','Jayant'));
  // A new order has no vendor yet, so the address box and the Lifting Location are empty.
  assert.match(html,/<p data-vendor-address>Select a vendor to see its address\.<\/p><p data-vendor-contact><\/p>/);
  assert.match(html,/<select data-lifting-pick[^>]*><option value="">Select a vendor first<\/option><\/select>/);
  // A saved order shows the lifting location and the vendor's address it was saved with: the page draws them,
  // because the boxes of a saved record are locked and the form's script does not fill them.
  const saved=detailPage(buyer,po,store.list('Jayant'),[],null,store.definition('E2','Jayant'));
  assert.match(saved,/data-locked disabled/,'the saved order opens locked');
  assert.match(saved,/<select data-lifting-pick[^>]*><option value="">Select lifting location<\/option><option value="IOCL Tadali depot" selected>IOCL Tadali depot<\/option><\/select>/);
  assert.doesNotMatch(saved,/<p data-vendor-address>Select a vendor to see its address\.<\/p>/,'the vendor of a saved order is known, so its address or the reason there is none is shown');
  // Lifting Location is chosen under the vendor; the order keeps the choice in a hidden field.
  assert.match(html,/<input type="hidden" name="depot" value="">/);
  assert.match(html,/<label class="po-lifting"><span>Lifting Location<b class="req" aria-hidden="true">\*<\/b><\/span>\s*<select data-lifting-pick data-required="true"/);
  assert.ok(html.indexOf('data-lifting-pick')>html.indexOf('Vendor Details')&&html.indexOf('data-lifting-pick')<html.indexOf('Material Details'),'the choice sits in the Vendor card');
  assert.doesNotMatch(html,/Freight Contract No\.|name="freightContract"/);
  // Footer heads are no longer entered on the form; an order saved earlier with them keeps them.
  assert.doesNotMatch(html,/data-foot=|Add footer row|Final Calculation/);
  assert.match(html,/<input type="hidden" name="footerRows" value="\[\]">/);
  assert.match(detailPage(buyer,{...po,status:'Draft'},store.list('Jayant'),[],null,store.definition('E2','Jayant')),/name="footerRows" value="\[\{&quot;head&quot;:&quot;Basic Excise Duty&quot;/);
  assert.doesNotMatch(html,/name="exciseRate"|name="vatPercent"/);
});

test('a purchase order download has a column for every field, its totals, and who created it and when', t => {
  const {store,order,indent,db}=setup(t);
  const maker={...actor('Procurement Executive'),requestedBy:'SIDDHARTH HOONKA'};
  const {exciseRate,vatPercent,...base}=order;
  let po=store.write(randomUUID(),maker,{type:'E2',action:'Submit',rev:0,day,data:{...base,depot:'IOCL Tadali',basis:'Ex-depot',freightRate:1.5,
    footerRows:JSON.stringify([{head:'Basic Excise Duty',legend:'OQA',rate:7.8},{head:'VAT',legend:'PRA',rate:14.9},{head:'Round Off',legend:'LSA'}])}});
  assert.equal(po.createdBy,'SIDDHARTH HOONKA');
  // Another person in the same role opening or saving it later does not become the creator.
  po=store.write(po.id,{...maker,requestedBy:'Someone Else'},{action:'Edit',rev:po.rev});
  po=store.write(po.id,{...maker,requestedBy:'Someone Else'},{type:'E2',action:'Save draft',rev:po.rev,day,data:{...po.data,footerRows:JSON.stringify(po.data.footerRows),deliveries:JSON.stringify(po.data.deliveries??[])}});
  assert.equal(po.createdBy,'SIDDHARTH HOONKA');
  assert.match(detailPage({...maker,requestedBy:'Someone Else'},po,store.list('Jayant'),[]),/<span>Created By<\/span><b>SIDDHARTH HOONKA<\/b>/);

  const sources=store.list('Jayant'), orders=sources.filter(row=>row.type==='E2'&&row.id===po.id);
  assert.equal(purchaseOrdersOnly(orders),true);
  assert.equal(purchaseOrdersOnly(sources),false);
  const [head,row]=purchaseOrderExportRows(orders,sources), cell=name=>row[head.indexOf(name)];
  assert.equal(head.length,row.length);
  assert.equal(new Set(head).size,head.length);
  // The columns follow the form: one Landed Rate and the P.O. Amount, then the breakup by rate component.
  // An order saved with footer heads keeps its amount; its heads read as rate components.
  assert.deepEqual(['PO No.','Indent No.','Party / Vendor Name','Lifting Location','Freight Type','Freight Rate (₹/L)','Diesel Qty (L)','Landed Rate','P.O. Amount',
    'Basic rate (₹/L)','Basic Excise Duty (₹/L)','VAT (₹/L)','Round Off (₹/L)','Created By'].map(cell),
    [po.number,cell('Indent No.'),order.supplier,'IOCL Tadali','To Pay (Outsourced)',1.5,40000,132.9999,5319996,107.95274,7.8,17.2472,0,'SIDDHARTH HOONKA']);
  for (const gone of ['Footer Head 1','Legend 1','Total Footer Heads','Total (Before Footer Heads)','Is Full Payment as Advance?','Advance Amount (₹)']) assert.ok(!head.includes(gone),gone);
  assert.ok(head.indexOf('Transaction Type')<head.indexOf('Diesel Qty (L)')&&head.indexOf('P.O. Amount')<head.indexOf('Freight Type'),'tax comes before the material, freight after the amount');
  assert.match(cell('Indent No.'),/IND|E1-/);
  assert.match(cell('PO Amount in Words'),/^Rupees Fifty Three Lakh/);
  assert.match(cell('Creation Date'),/^\d{2}-\d{2}-\d{4}$/);
  assert.match(cell('Creation Time'),/^\d{2}:\d{2} [AP]M$/);
});

test('a saved purchase order downloads as a PDF with every section of the form', async t => {
  const {store,order,submit}=setup(t);
  const {exciseRate,vatPercent,...base}=order;
  const po=submit('E2',{...base,supplier:'SANDEEP GASOLENES',depot:'IOCL Tadali',
    footerRows:JSON.stringify([{head:'Basic Excise Duty',legend:'OQA',rate:7.8},{head:'VAT',legend:'PRA',rate:14.9},{head:'Round Off',legend:'LSA'}])});
  const sheet=purchaseOrderSheet(po,store.list('Jayant'));
  assert.deepEqual([...sheet.sections,...sheet.closing].map(([title])=>title),['Purchase Order Details','Indent','Vendor Details','Tax & Supply','Material Details','Freight & Logistics','Tolerance & Shortage','Record Information']);
  // An order saved with footer heads is shown in today's layout: no footer table, the heads as rows of the breakup, the same amount.
  assert.equal(sheet.footer,undefined);
  assert.deepEqual(sheet.breakup,[['Basic rate','','107.9527','43,18,109.60'],['Basic Excise Duty','','7.8000','3,12,000.00'],['VAT','14.9%','17.2472','6,89,886.33'],['Round Off','','0.0000','0.07'],['Gross Invoice Rate / P.O. Amount','','132.9999','53,19,996.00']]);
  assert.deepEqual(Object.fromEntries(sheet.sections[4][1]),{Particular:review.item,'Diesel Qty (L)':40000,'Gross Invoice Rate':132.9999,'P.O. Amount':'53,19,996.00'});
  assert.deepEqual(sheet.totals,[['P.O. Amount','53,19,996.00']]);
  assert.match(Object.fromEntries(sheet.sections[2][1]).Address,/GHUGGUS ROAD, CHANDRAPUR/);
  assert.match(sheet.words,/^Rupees Fifty Three Lakh/);
  const bytes=await purchaseOrderPdf(po,store.list('Jayant'));
  assert.equal(Buffer.from(bytes.slice(0,5)).toString(),'%PDF-');
  assert.ok(bytes.length>2000);
  const maker=actor('Procurement Executive');
  assert.match(detailPage(maker,po,store.list('Jayant'),[]),new RegExp('href="/entries/record/'+po.id+'/purchase-order.pdf">⬇ Download PDF</a>'));
  // The register downloads every purchase order in one file, and any other register as a list.
  const { PDFDocument }=await import('pdf-lib');
  const both=await PDFDocument.load(await purchaseOrdersPdf([po,po],store.list('Jayant')));
  assert.equal(both.getPageCount(),2*(await PDFDocument.load(bytes)).getPageCount());
  const list=await PDFDocument.load(await registerPdf('Diesel entries',['Document','Entry','Site','Date','Status'],Array.from({length:120},(_,index)=>['E1-'+index,'Diesel indent','Jayant',day,'Posted'])));
  assert.equal(list.getPageCount(),3);
  assert.match(registerPage(maker,store.list('Jayant'),'E2'),/href="\/entries\/export\.pdf\?[^"]*">PDF<\/a>/);
  assert.doesNotMatch(detailPage({...maker,businessDay:day},store.fresh('E2',maker),[],[],null,store.definition('E2','Jayant')),/Download PDF/);
});

test('E4 Delivery \/ Diversion Schedule dispatches an approved purchase order within its quantity', t => {
  const {store,submit,approve,order}=setup(t);
  assert.deepEqual([byId.E4.name,byId.E4.group,byId.E4.maker],['Delivery \/ Diversion Schedule','Buy','Procurement Executive']);
  const waiting=submit('E2',order);
  const schedule={po:waiting.id,deliveryDate:day,deliveryLocation:'Jayant OC',deliveryAddress:'Jayant camp storage',item:review.item,litres:14000,vehicleNo:'mh34 bz 4428',transporter:'SANDEEP GASOLENES'};
  assert.throws(()=>submit('E4',schedule),/The Purchase order .* is awaiting approval\. It can be used once it is approved\./,'the purchase order must be approved first');
  const po=approve(waiting);
  // Approval makes Pulse's schedule of the whole PO (00001); a schedule typed afterwards replaces it.
  const auto=store.read(po.result.schedule.id,'Jayant');
  assert.deepEqual([auto.number,auto.status,auto.result.litres],['CMLL/DSD/JOC/'+po.number.split('/')[3]+'/00001','Posted',40000]);
  const first=submit('E4',schedule);
  assert.equal(store.read(auto.id,'Jayant').status,'Superseded','the typed schedule replaces the automatic one');
  const financialYear=po.number.split('/')[3];
  assert.deepEqual([first.status,first.number,first.result.litres,first.result.vehicle,first.result.balance,first.result.order],['Posted','CMLL/DSD/JOC/'+financialYear+'/00002',14000,'MH34BZ4428',26000,po.number]);
  assert.throws(()=>submit('E4',{...schedule,vehicleNo:'TRUCK'}),/vehicle number like MH34BZ4428/);
  assert.throws(()=>submit('E4',{...schedule,deliveryDate:'2000-01-01'}),/delivery date on or after/);
  assert.throws(()=>submit('E4',{...schedule,deliveryLocation:'Nowhere'}),/Delivery location/);
  assert.throws(()=>submit('E4',{...schedule,litres:26001}),/26,000 L is left to schedule/);
  assert.equal(submit('E4',{...schedule,litres:26000,deliveryLocation:'CMPL Nagpur'}).result.balance,0);
  assert.throws(()=>submit('E4',{...schedule,litres:1}),/0 L is left to schedule/);

  const buyer={...actor('Procurement Executive'),businessDay:day};
  const form=detailPage(buyer,store.fresh('E4',buyer),store.list('Jayant'),[],null,store.definition('E4','Jayant'));
  // The only item to deliver is already in the Item Name box on a new schedule; nothing else is chosen in advance.
  assert.match(form,/<select name="item" data-required="true"><option value="">Select item<\/option><option value="[^"]+" selected>/);
  for (const label of ['<h1>Delivery \/ Diversion Schedule</h1>','Create a new Diesel Delivery \/ Diversion Schedule','New Delivery \/ Diversion Schedule','Schedule Information','Delivery Details','Location','Posting Date','Purchase Order No.',
    'Expected Delivery Date','Delivery Location','☷&nbsp; List','Item Name','DSL Quantity (L)','Vehicle No.','Transporter','value="Submit">Save<','>Cancel</a>']) assert.ok(form.includes(label),label);
  assert.doesNotMatch(form,/Delivery Address|name="deliveryAddress"/);
  // A schedule is saved against a purchase order, never kept as a draft; its number shows only in the top-right strip.
  assert.doesNotMatch(form,/Save as Draft|Dispatch Details|List of Purchase Orders|class="ds-number"/);
  // With no location chosen the purchase order cannot be picked.
  assert.match(form,/data-dispatch-po-number[^>]*placeholder="Select a location first" value="" disabled>/);
  assert.match(form,/<input type="hidden" name="po" value="">/);
  assert.match(form,/name="vehicleNo"[^>]*list="dispatch-vehicles"/);
  assert.match(form,/<datalist id="dispatch-vehicles">(<option value="[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{4}">)+<\/datalist>/);
  assert.match(form,/<option value="CMPL Nagpur">CMPL Nagpur<\/option>/);
  assert.match(form,/href="\/entries\/type\/E4">Cancel<\/a>/);
  // A saved schedule reads like its form: the same two sections with the same fields.
  const saved=detailPage(buyer,first,store.list('Jayant'),[],null,store.definition('E4','Jayant'));
  assert.match(saved,/<div class="ds-shell order-dispatch order-view-record">.*<h2 class="ds-head">Schedule Information<\/h2><dl class="order-view-list">.*<h2 class="ds-head">Delivery Details<\/h2><dl class="order-view-list">/s);
  for (const label of ['Location','Posting Date','Purchase Order No.','Expected Delivery Date','Delivery Location','Item Name','DSL Quantity (L)','Vehicle No.','Transporter','Supplier'])
    assert.ok(saved.includes('<dt>'+label+'</dt>'),label);
  assert.ok(!saved.includes('Calculated and carried forward')&&!saved.includes('<h2>Entry details</h2>'));
  assert.doesNotMatch(form,new RegExp('value="'+po.id+'"'),'a fully scheduled order is no longer offered');
  assert.ok(registerPage(buyer,store.list('Jayant'),'E4').includes('CMLL/DSD/JOC/'+financialYear+'/00003'));
});

test('purchase orders are numbered CMLL/POD/site/financial year/five digit serial and count up one by one', t => {
  const {store,order}=setup(t);
  const maker=actor('Procurement Executive');
  const save=()=>store.write(randomUUID(),maker,{type:'E2',action:'Submit',rev:0,day,data:{...order,litres:1000,deliveries:'',advanceAmount:undefined}}).number;
  const first=save();
  assert.match(first,/^CMLL\/POD\/JOC\/\d{2}-\d{2}\/00001$/,'numbered by the site');
  assert.deepEqual([save(),save()],[first.replace(/00001$/,'00002'),first.replace(/00001$/,'00003')]);
  const draft=store.write(randomUUID(),maker,{type:'E2',action:'Save draft',rev:0,day,data:{}});
  assert.equal(draft.number,'','a draft takes no number');
  assert.match(detailPage(maker,store.list('Jayant').find(row=>row.number===first),store.list('Jayant'),[]),new RegExp(first.replaceAll('/','\\/')));
});

test('Delivery \/ Diversion Schedule numbers are unique by site and financial year and independent of PO numbers',t=>{
  const {db,order}=setup(t);
  let today='2026-03-31';
  const store=createEntryStore(db,{calendarFor:()=>({day:()=>today})});
  function save(site,day) {
    today=day;
    const indent=store.write(randomUUID(),actor('Site In-charge',site),{type:'E1',action:'Save indent',rev:0,day,
      data:{litres:5000,requiredBy:0,reason:review.reasons[0]}});
    store.approveIndent(indent.id,{sanctioned:5000,by:'Approver'});
    const maker=actor('Procurement Executive',site);
    let po=store.write(randomUUID(),maker,{type:'E2',action:'Submit',rev:0,day,
      data:{...order,indent:indent.id,deliveryDate:day,litres:1000,deliveries:'',advanceAmount:undefined}});
    while(po.status==='Awaiting approval') po=store.write(po.id,actor(po.result.approvals[po.stage],site),{action:'Approve',rev:po.rev});
    // The approved PO's Delivery \/ Diversion Schedule is made by Pulse and numbered in the schedule series.
    assert.ok(po.result.schedule?.id,'approving the PO makes its Delivery \/ Diversion Schedule');
    const doc=store.read(po.result.schedule.id,site);
    assert.deepEqual([doc.type,doc.status,doc.result.auto,doc.data.po,doc.result.litres],['E4','Posted',true,po.id,1000]);
    return {doc,po};
  }
  const first=save('Jayant','2026-03-31');
  assert.equal(first.doc.number,'CMLL/DSD/JOC/25-26/00001');
  assert.equal(first.po.number,'CMLL/POD/JOC/25-26/00001','PO keeps its separate series');
  db.prepare('DELETE FROM entry_review_numbers WHERE site=? AND type=? AND year=?').run('JOC','E4','25-26');
  assert.equal(save('Jayant OC','2026-03-31').doc.number,'CMLL/DSD/JOC/25-26/00002','aliases share the series and an existing number cannot be reused');
  assert.equal(save('Sasti','2026-03-31').doc.number,'CMLL/DSD/SCO/25-26/00001');
  assert.equal(save('Jayant','2026-04-01').doc.number,'CMLL/DSD/JOC/26-27/00001');
  assert.equal(store.read(first.doc.id,'Jayant').number,first.doc.number,'existing schedules keep their assigned numbers');
  assert.equal(store.write(randomUUID(),actor('Procurement Executive'),{type:'E4',action:'Save draft',rev:0,day:today,data:{}}).number,'');
});

test('PO numbering skips existing site numbers and keeps each site and financial year separate', t=>{
  const {db,order}=setup(t);
  let today='2026-03-31';
  const store=createEntryStore(db,{calendarFor:()=>({day:()=>today})});
  const save=(site,day)=>{
    today=day;
    const maker=actor('Site In-charge',site);
    const indent=store.write(randomUUID(),maker,{type:'E1',action:'Save indent',rev:0,day,data:{litres:5000,requiredBy:0,reason:review.reasons[0]}});
    store.approveIndent(indent.id,{sanctioned:5000,by:'Approver'});
    return store.write(randomUUID(),actor('Procurement Executive',site),{type:'E2',action:'Submit',rev:0,day,
      data:{...order,indent:indent.id,deliveryDate:day,litres:1000,deliveries:'',advanceAmount:undefined}});
  };
  const first=save('Jayant','2026-03-31');
  assert.equal(first.number,'CMLL/POD/JOC/25-26/00001');
  db.prepare('DELETE FROM entry_review_numbers WHERE site=? AND type=? AND year=?').run('JOC','E2','25-26');
  assert.equal(save('Jayant OC','2026-03-31').number,'CMLL/POD/JOC/25-26/00002','site aliases share the series and existing numbers are never reused');
  assert.equal(save('Dudhichua OC','2026-03-31').number,'CMLL/POD/DOB/25-26/00001','sites under the same office have separate numbers');
  assert.equal(save('Jayant','2026-04-01').number,'CMLL/POD/JOC/26-27/00001','the April financial year starts a new sequence');
  assert.equal(store.read(first.id,'Jayant').number,first.number,'an assigned PO number is retained');
});

test('an indent approved on Telegram or in Diesel can be ordered against, up to the sanctioned quantity', async t => {
  const {store,order}=setup(t);
  const inCharge=actor('Site In-charge'), buyer=actor('Procurement Executive');
  const indent=store.write(randomUUID(),inCharge,{type:'E1',action:'Save indent',rev:0,day,data:{litres:900,requiredBy:0,reason:review.reasons[0],remarks:'Approved on Telegram'}});
  assert.equal(indent.status,'Saved');
  const choices=()=>sourceChoices(byId.E2.fields.find(field=>field.key==='indent'),store.fresh('E2',buyer),store.list('Jayant'),buyer).map(row=>row.id);
  assert.ok(!choices().includes(indent.id),'a saved indent waits for its approval');
  assert.equal(store.approveIndent(indent.id,{sanctioned:600,by:'Siddharth'}),true);
  assert.equal(store.approveIndent(indent.id,{sanctioned:600,by:'Siddharth'}),false,'carried over once');
  const approved=store.read(indent.id,'Jayant');
  assert.deepEqual([approved.status,approved.result.litres,approved.result.requested,approved.result.sanctioned],['Posted',600,900,600]);
  assert.ok(choices().includes(indent.id));
  const raise=litres=>store.write(randomUUID(),buyer,{type:'E2',action:'Submit',rev:0,day,data:{...order,indent:indent.id,litres,deliveries:'',advanceAmount:undefined}});
  assert.throws(()=>raise(700),/exceeds the remaining indent balance/);
  // Once approved, the indent is final: it cannot be changed, before or after an order uses it.
  assert.throws(()=>store.write(indent.id,inCharge,{type:'E1',action:'Save indent',rev:approved.rev,day,data:{litres:800,requiredBy:0,reason:review.reasons[0],remarks:'Changed'}}),
    /The Diesel indent \S+ is approved and cannot be edited\./);
  const { detailPage }=await import('./entry-page.mjs');
  const opened=detailPage({...inCharge,businessDay:day},store.read(indent.id,'Jayant'),store.list('Jayant'),[],null,store.definition('E1','Jayant'));
  assert.doesNotMatch(opened,/value="Save indent"|<summary>Site stock<\/summary>/,'an approved indent shows no save button and no site stock');
  assert.equal(raise(600).status,'Awaiting approval');
  assert.ok(!choices().includes(indent.id),'fully ordered');
});

test('location and site are separate: indents go by site, purchase orders by the site’s location', async t => {
  const { locations, locationOf, locationName } = await import('./site-locations.mjs');
  assert.deepEqual(locations.map(location=>[location.name,location.code,location.sites.length]),[['CMPL Chandrapur','CCH',0],['CMPL Madhya Pradesh','CMP',3],['CMPL Nagpur','CNG',5]]);
  assert.deepEqual(['Jayant','Jayant OC','Dudhichua OC','Dudhichua East OC'].map(locationName),Array(4).fill('CMPL Madhya Pradesh'));
  assert.deepEqual(['Sasti','Majri OC','Dhoptala OC (2nd)','Gauri Pauni OC (2nd)','Lalpeth OC','CMPL Nagpur'].map(locationName),Array(6).fill('CMPL Nagpur'));
  assert.equal(locationName('CMPL Chandrapur'),'CMPL Chandrapur');
  assert.equal(locationOf('Somewhere new'),undefined);

  const {store,order}=setup(t);
  const buyer={...actor('Procurement Executive'),businessDay:day};
  // A new order opens with no location or site chosen; they show once the person has picked the site.
  const blank=detailPage(buyer,store.fresh('E2',buyer),store.list('Jayant'),[],null,store.definition('E2','Jayant'));
  assert.doesNotMatch(blank.match(/<select data-order-location[\s\S]*?<\/select>/)[0]+blank.match(/<select data-order-site[\s\S]*?<\/select>/)[0],/ selected>/);
  const form=detailPage(buyer,{...store.fresh('E2',buyer),selectedSite:'Jayant'},store.list('Jayant'),[],null,store.definition('E2','Jayant'));
  assert.match(form,/<select data-order-location data-required="true"><option value="">Select location<\/option><option value="CMPL Chandrapur">CMPL Chandrapur<\/option><option value="CMPL Madhya Pradesh" selected>CMPL Madhya Pradesh<\/option><option value="CMPL Nagpur">CMPL Nagpur<\/option><\/select>/);
  assert.match(form,/<select data-order-site data-required="true" data-role="[^"]+"><option value="">Select site<\/option><option value="Jayant" data-location="CMPL Madhya Pradesh" selected>Jayant OC<\/option><option value="Sasti" data-location="CMPL Nagpur">Sasti OC<\/option>/);
  const po=store.write(randomUUID(),buyer,{type:'E2',action:'Submit',rev:0,day,data:{...order,litres:1000,deliveries:'',advanceAmount:undefined}});
  const saved=detailPage(buyer,{...po,status:'Draft'},store.list('Jayant'),[],null,store.definition('E2','Jayant'));
  assert.match(saved,/Location<input type="text" readonly tabindex="-1"  value="CMPL Madhya Pradesh">/);
  assert.match(saved,/Site<input type="text" readonly tabindex="-1"  value="Jayant OC">/);
  const [head,row]=purchaseOrderExportRows([po],store.list('Jayant'));
  assert.deepEqual([row[head.indexOf('Location')],row[head.indexOf('Site')]],['CMPL Madhya Pradesh','Jayant']);
  const sheet=Object.fromEntries(purchaseOrderSheet(po,store.list('Jayant')).sections[0][1]);
  assert.deepEqual([sheet.Location,sheet.Site],['CMPL Madhya Pradesh','Jayant']);
});

test('E7 Goods receipt note is the merged gate entry and GRN form, and Gate entry is off the menu', async t => {
  const {store,submit,approve,order}=setup(t);
  assert.deepEqual([byId.E7.name,byId.E7.group,byId.E7.maker],['GRN & Department Inspection','Receive','Site Store']);
  const po=approve(submit('E2',order));
  const keeper={...actor('Site Store'),businessDay:day};
  const form=detailPage(keeper,store.fresh('E7',keeper),store.list('Jayant'),[],null,store.definition('E7','Jayant'));
  for (const part of ['Freight Rate (₹/L)</span><output data-grn-rate="freightRateShown">','Freight Cost (₹)</span><output data-grn="freightCost">','Landed Rate (₹/L)</span><output data-grn-rate="landedRate">','Landed Cost (₹)</span><output class="grn-landed-total" data-grn="landedCost">']) assert.ok(form.includes(part),part);
  for (const label of ['<h1>GRN &amp; Department Inspection</h1>','Diesel Department · Goods Receipt','GRN &amp; Document Details','<span>Site <b','Select site','Jayant OC','Sasti OC','Document Type','Posting Date','<div class="doc-strip" aria-label="Document details"><div class="pend"><span>GRN No.</span><b>Auto-generated</b>','name="materialIn" data-grn-material-in','Purchase Order No.',
    'Supplier &amp; Vehicle Details','Party Name','Transporter Name','Vehicle No.','Driver Name','LR No.','LR Date','Freight Type','Freight Rate','Unloaded By',
    'Invoice &amp; Reference Details','Invoice / Reference Document No.','Invoice / Reference Date','Invoice / Reference Amount (₹)','Freight Voucher No.',
    'Inspection &amp; Measurement Details','At supplier depot','Unloading at site','Temperature (°C)',
    'Material Details','Material Name','Diesel Invoice Qty (L)','Diesel Received Qty (L)','Discrepancy Type','Diesel Rate (₹/L)','Amount (₹)',
    '＋ Add Material','Storage Allocation','Storage Location','Diesel Qty (L)','＋ Add Allocation','Attachments','Unloading Slip','Invoice','Save as Draft','✓ Save &amp; Submit','✕ Cancel',
    '<select name="docType" data-required="true" data-smart','<option>GRN</option></select>','name="unloadedBy" data-grn-unloaded','data-grn-fetch-note']) {
    assert.ok(form.includes(label),label);
  }
  assert.ok(!form.includes('Dip Time')&&!form.includes('name="dipTime"'),'no Dip Time on the GRN');
  // A new receipt opens with no location chosen, six empty compartment rows, and none of the earlier inspection boxes.
  assert.match(form,/<select name="receivingSite" data-grn-site data-required="true"><option value="" selected>Select site<\/option>/);
  assert.doesNotMatch(form,/Unloader|Freight Include in Bill|Reference Document Type|Freight Entry No\.|Other Substance|Diesel Compartment Details|Add Compartment|name="compartments"|name="unloader"|name="freightInBill"|name="refDocType"|name="otherSubstance"/,'the removed boxes and the compartment block are gone');
  // Unloaded By is a list of the Employee Master's people, by site; nobody is chosen on a new receipt. Freight Contract is gone,
  // the attachments are optional, and a figure may carry as many decimals as are typed.
  const crewed=detailPage({...keeper,siteEmployees:[{name:'Ravi Kumar',site:'Jayant OB'},{name:'Asha Rao',site:'JAYANT OC'},{name:'Far Away',site:'Sasti'}]},store.fresh('E7',keeper),store.list('Jayant'),[],null,store.definition('E7','Jayant'));
  assert.match(crewed,/<select name="unloadedBy" data-grn-unloaded data-employees="\{&quot;jayant ob&quot;:\[&quot;Asha Rao&quot;,&quot;Ravi Kumar&quot;\],&quot;sasti ob&quot;:\[&quot;Far Away&quot;\]\}"><option value="">Select a site first<\/option><\/select>/,'names by site, each site under one spelling');
  assert.doesNotMatch(form,/Freight Contract|step="0\.01"|step="0\.001"|Invoice <b class="req"/);
  assert.match(form,/Unloading Slip <b class="req"/);
  // The Diesel Rate is fetched from the purchase order and cannot be typed; the purchase order must be chosen.
  assert.match(form,/data-col="rate" type="number" min="0" step="any" readonly tabindex="-1"/);
  assert.match(form,/<select name="po" data-grn-order data-required="true">/);
  assert.doesNotMatch(form,/Inspection No\.|Accepted Qty|name="inspector"|Vehicle Type|DS No\./);
  assert.match(form,new RegExp('<option value="'+po.id+'" data-rate="'+String(po.data.rateAfter??po.result.landedRate??po.result.rate/1000).replace('.','\\.')+'">'),'an approved purchase order can be chosen, and carries its Landed Rate for the Diesel Rate');
  // Storage Allocation lists the storages of the Site chosen on the GRN. Nothing is listed until a site is chosen;
  // every site's list travels with the page, so the list follows the Site box.
  assert.match(form,/<select data-col="storage"><option value="">Select a site first<\/option><\/select>/,'a new GRN lists no storage until its site is chosen');
  const carried=JSON.parse(form.match(/data-site-storages="([^"]*)"/)[1].replaceAll('&quot;','"').replaceAll('&amp;','&'));
  assert.ok(carried['Jayant OC'].some(place=>place.code==='JCS 1'&&place.label==='JCS 1 · JAYANT CAMP STORAGE 1'),'storage comes from the Storage Location Master for the site');
  assert.ok(carried['Majri OC'].some(place=>place.code==='MCS')&&!carried['Majri OC'].some(place=>place.code==='JCS 1'),'each site carries its own storages');
  // A purchase order of one site diverted to another: the GRN is filed under the first and stores at the second.
  const diverted=detailPage(keeper,{...store.fresh('E7',keeper),data:{receivingSite:'Majri OC'}},store.list('Jayant'),[],null,store.definition('E7','Jayant'));
  assert.match(diverted,/<select data-col="storage"><option value="">Select Storage Location<\/option><option value="MCS"/,'the storages of the chosen Site are listed');
  assert.doesNotMatch(diverted.match(/<table data-grn-rows="storage"[\s\S]*?<\/template>/)[0].replace(/data-site-storages="[^"]*"/,''),/JCS 1/,'not those of the site the GRN is filed under');
  assert.doesNotMatch(form,/href="\/entries\/type\/E5"/);
  assert.match(form,/href="\/entries\/type\/E7"/);

  const file=name=>[{name,base64:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')}];
  const grn={docType:'Purchase',supplier:'SANDEEP GASOLENES',po:po.id,transporter:'SANDEEP GASOLENES',vehicleNo:'mh34 bz 4428',vehicleType:'Tanker',freightType:'To Pay',freightRate:1.5,refDocNo:'INV-77',
    materials:JSON.stringify([{material:review.item,invoiceQty:12000,receivedQty:11950,rate:92.5}]),storage:JSON.stringify([{storage:'JCS 1',litres:5000},{storage:'JCS 2',litres:6900}]),
    acceptedQty:11900,inspector:'R. Verma',unloadingSlip:file('slip.pdf'),invoiceFile:file('invoice.pdf')};
  const save=data=>store.write(randomUUID(),keeper,{type:'E7',action:'Submit',rev:0,day,data});
  assert.throws(()=>save({...grn,acceptedQty:12000,storage:JSON.stringify([{storage:'JCS 1',litres:12000}])}),/accepted quantity cannot be more than the 11,950 L received/);
  assert.throws(()=>save({...grn,storage:JSON.stringify([{storage:'JCS 1',litres:5000}])}),/Storage rows total 5,000 L\. They must total the accepted quantity of 11,900 L/);
  // The diesel is stored at the Site chosen on the GRN: a storage of another site is refused with the reason.
  assert.throws(()=>save({...grn,receivingSite:'Majri OC'}),/Storage location JCS 1 is not at Majri OC, the Site chosen on this GRN.*Choose a storage location of Majri OC, or change the Site/);
  assert.throws(()=>save({...grn,vehicleNo:'TANKER'}),/vehicle number like MH34BZ4428/);
  const saved=save(grn);
  // Landed cost: freight on the received quantity added to the diesel amount, and that cost per litre received.
  assert.deepEqual([saved.result.value,saved.result.freightCost,saved.result.landedCost,saved.result.landedRate],[1105375,17925,1123300,94]);
  assert.deepEqual([saved.status,saved.number,saved.result.invoiceLitres,saved.result.received,saved.result.accepted,saved.result.shortage,saved.result.discrepancy,saved.result.rate,saved.result.freight,saved.result.landed,saved.result.value,saved.result.vehicle,saved.result.basis],
    ['Posted','CMLL/GRN/JOC/26-27/00001',12000,11950,11900,100,'Shortage',92500,1500,94000,1105375,'MH34BZ4428',po.data.basis]);
  assert.deepEqual(saved.result.stockBookedTo,['JCS 1','JCS 2']);
  // Posting the GRN makes its purchase Journal voucher at the net (accepted) 11,900 L: ₹92.50 cost and ₹1.50 To Pay freight a litre.
  const purchase=store.list('Jayant').find(row=>row.type==='E21'&&row.data.grn===saved.id);
  assert.equal(saved.result.voucher.id,purchase.id);
  assert.deepEqual([purchase.status,purchase.maker,purchase.data.voucherType,purchase.data.autoRef],['Posted','Pulse','Journal','CMLL/GRN/JOC/26-27/00001']);
  assert.deepEqual(purchase.data.lines.map(line=>[line.side,line.account,line.amount]),[['Dr','INVENTORY DIESEL',1118600],['Cr','GR/IR ACCOUNT COST',1100750],['Cr','GR/IR ACCOUNT FREIGHT',17850]]);
  // The inspection form: everything received is accepted, storage totals the received quantity, and the compartments are kept.
  const rest={...grn}; delete rest.acceptedQty; delete rest.inspector; delete rest.vehicleType;
  const inspected={...rest,location:'CMPL Madhya Pradesh',docType:'Other',refDocType:'Bill',refDocDate:day,refAmount:1105375,driverName:'R. Singh',lrNo:'LR-9',lrDate:day,otherSubstance:'No',unloadedBy:'Required',freightInBill:'Yes',
    loadingDate:day,loadingTime:'06:30',loadingDensity:0.832,loadingTemperature:27.5,receiveDate:day,receiveTime:'14:10',unloadingDensity:0.831,unloadingTemperature:29,dipTime:'14:25',vehicleNo:'MH34BZ5172',refDocNo:'INV-78',
    compartments:JSON.stringify([{compartment:'C1',loadQty:6000,recvQty:5980,dipLevel:'OK',shortMm:2,shortLitres:20},{compartment:'C2',loadQty:6000,recvQty:5970,dipLevel:'Not OK',shortLitres:30,remark:'Seal loose'}]),
    storage:JSON.stringify([{storage:'JCS 1',litres:7000},{storage:'JCS 2',litres:4950}])};
  assert.throws(()=>save({...inspected,storage:JSON.stringify([{storage:'JCS 1',litres:7000}])}),/They must total the received quantity of 11,950 L/);
  // The form no longer has a compartment block, so a receipt saves without one.
  const plain=save({...inspected,compartments:'',vehicleNo:'MH34BZ7001',refDocNo:'INV-80',storage:JSON.stringify([{storage:'JCS 3',litres:11950}])});
  assert.deepEqual([plain.status,plain.result.compartments,plain.result.accepted],['Posted',undefined,11950]);
  assert.throws(()=>save({...inspected,compartments:JSON.stringify([{compartment:'C1',loadQty:6000,recvQty:5980}])}),/Compartment row 1: choose the dip level/);
  assert.throws(()=>save({...inspected,loadingDate:day,receiveDate:'2026-01-01'}),/receiving date cannot be before the loading date/);
  const done=save(inspected);
  // A saved receipt opens in the layout of its form, every box locked; attached files are links, and what an older
  // receipt holds that the form has no box for is listed below, so nothing saved is hidden.
  const opened=detailPage(keeper,done,store.list('Jayant'),[],null,store.definition('E7','Jayant'));
  assert.match(opened,/Purchase Voucher No\.<\/span><b>CMLL\/VCH\/JOC\/26-27\/\d+<\/b><small>Journal · GR\/IR<\/small>/,'the GRN shows its purchase voucher, which opens on double-click');
  // The document number sits at the top right with the site, and dates read as DD-MM-YYYY.
  const short=day.replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3-$2-$1');
  // The number shows once, in the document strip; the bar keeps the site and date.
  assert.ok(opened.includes('<span>Jayant · '+short+'</span>'),'site and date at the right');
  assert.ok(!opened.includes('class="record-number"'),'the number is not repeated in the bar');
  assert.ok(opened.includes('<div class="bar record-bar"><strong><span class="status-pill posted">Posted</span></strong>'));
  assert.match(opened,new RegExp('<input name="day" type="text" data-required="true" value="'+short+'">'));
  assert.doesNotMatch(opened.match(/<fieldset class="record-locked"[\s\S]*?<\/fieldset>/)[0],/type="date"/);
  // A receipt saves without its attachments.
  const {invoiceFile:_bill,...bare}=inspected, {unloadingSlip:_slip,...noSlip}=bare;
  assert.throws(()=>save({...noSlip,vehicleNo:'MH34BZ3283',refDocNo:'INV-79'}),/The GRN was not saved: the Unloading Slip is not attached/);
  assert.equal(save({...bare,vehicleNo:'MH34BZ3283',refDocNo:'INV-79'}).status,'Posted');
  assert.match(opened,/<fieldset class="record-locked" data-locked disabled><div class="grn-sheet">/);
  for (const part of ['Supplier &amp; Vehicle Details','Material Details','value="LR-9"','Attached files','>slip.pdf</a>','<section class="print-only"><h2>Entry details</h2>'])assert.ok(opened.includes(part),part);
  assert.doesNotMatch(opened,/value="Submit"|value="Save draft"/,'a saved receipt has no save buttons');
  const older=detailPage(keeper,saved,store.list('Jayant'),[],null,store.definition('E7','Jayant'));
  assert.match(older,/Other saved details<\/h3><dl>.*<dt>Inspector<\/dt><dd>R\. Verma<\/dd>/s);
  assert.match(older,new RegExp('<option value="'+po.id+'"[^>]* selected>'),'the purchase order still shows in its box after it is received');
  assert.deepEqual([done.status,done.result.accepted,done.result.compartments,done.result.tankLoaded,done.result.tankReceived,done.result.tankShortage,done.data.freightInBill,done.data.dipTime],['Posted',11950,2,12000,11950,50,'Yes','14:25']);
  // GRN numbers follow the purchase order pattern, and a Material In No. must be a saved Material In/Gate Entry.
  assert.match(done.number,/^CMLL\/GRN\/JOC\/\d{2}-\d{2}\/00003$/);
  assert.match(po.number,/^CMLL\/POD\/JOC\/\d{2}-\d{2}\/\d{5}$/);
  assert.throws(()=>save({...inspected,vehicleNo:'MH34BZ9999',refDocNo:'INV-79',receivingSite:'Jayant OC',materialIn:'CMLL/MTI/JOC/26-27/00009'}),/Choose a saved Material In No\. of the selected site/);
  const { correctionTypes }=await import('./catalog.mjs');
  assert.ok(!correctionTypes.includes('E7'));
});

test('with the gate entry merged, Inspection shows as E5 and the goods receipt note as E6', t => {
  const {store}=setup(t);
  const keeper={...actor('Site Store'),businessDay:day};
  const page=registerPage(keeper,store.list('Jayant'),'E7');
  // The short menu lists no entries or codes: entries are opened from Diesel Workspace, where Inspection no longer appears.
  assert.ok(!page.includes('/entries/type/E6')&&!page.includes('<small>E6</small>'));
  assert.match(page,/<p class="heading-meta">Receive<\/p><h1>GRN &amp; Department Inspection<\/h1>/);
  assert.match(page,/<a href="\/entries\/dashboard">Home<\/a><i aria-hidden="true">›<\/i><a href="\/entries\/workspace">Diesel Workspace<\/a><i aria-hidden="true">›<\/i>(<a href="\/entries\/type\/E7">|<span aria-current="page">)GRN &amp; Department Inspection/,'the page path names the entry instead of its code, as Home › Diesel Workspace › the entry');
  assert.deepEqual([byId.E2.code,byId.E6.code,byId.E7.code,byId.E8.code],['E2','E5','E6','E8']);
});

test('a saved purchase order opens in the layout of its form, every box locked', t => {
  const {store,submit,order}=setup(t);
  const po=submit('E2',{...order,supplier:'SANDEEP GASOLENES'});
  const page=detailPage(actor('Head – Procurement'),po,store.list('Jayant'),[]);
  assert.match(page,/<fieldset class="record-locked" data-locked disabled>/);
  for (const title of ['Purchase Order Details','Vendor Details','Material Details','Freight &amp; Logistics','Tolerance &amp; Shortage']) assert.ok(page.includes(title),title);
  assert.ok(page.includes('SANDEEP GASOLENES'));
  assert.ok(page.includes('<caption>Breakup of the P.O. Amount</caption>'));
  assert.ok(page.includes('/entries/record/'+po.id+'/payment'),'the payment section opens from the record');
  assert.doesNotMatch(page,/<div class="po-layout order-view">/,'not the older card view');
  assert.match(page,/value="Approve"/,'the approver still has the actions below');
});

test('landed rate is the order amount per litre plus the freight rate on To Pay and To Bill, never on FOR', t => {
  const base={litres:500,rateAfter:92.5,freightRate:1.5,footerRows:[{head:'Basic Excise Duty',legend:'OQA',rate:7.8},{head:'VAT',legend:'PRA',rate:14.9},{head:'Round Off',legend:'LSA'}]};
  const rate=basis=>purchaseOrderTotals({...base,basis});
  assert.deepEqual(['Ex-depot','To Bill','Delivered',undefined].map(basis=>rate(basis).landedRate),[116.744,116.744,115.244,115.244]);
  assert.deepEqual([rate('Ex-depot').total,rate('Delivered').total,rate('Ex-depot').dieselRate],[57622,57622,115.244],'the order amount itself does not change');
  assert.equal(purchaseOrderTotals({...base,basis:'To Bill',freightRate:''}).landedRate,115.244);

  const {submit,order,store}=setup(t);
  // FOR and To Bill carry no freight on the order: a rate above 0 is refused, and 0 is saved.
  assert.throws(()=>submit('E2',{...order,basis:'To Bill',freightRate:2}),/freight rate is 0 for a FOR or To Bill purchase/);
  assert.throws(()=>submit('E2',{...order,basis:'Delivered',freightRate:2}),/freight rate is 0 for a FOR or To Bill purchase/);
  const po=submit('E2',{...order,basis:'To Bill',freightRate:0});
  assert.equal(po.result.landedRate,Math.round((5319996/40000)*10000)/10000);
  const sheet=purchaseOrderSheet(po,store.list('Jayant'));
  assert.deepEqual(sheet.totals.map(([label])=>label),['P.O. Amount'],'the landed rate is the order’s own rate now, not a separate total');
});

test('a round off can be typed in, and an order saved earlier keeps it', t => {
  const rows=head=>[{head:'Basic Excise Duty',legend:'OQA',rate:7.8},head];
  const total=round=>purchaseOrderTotals({litres:500,rateAfter:92.555,footerRows:rows(round)});
  assert.deepEqual([total({head:'Round Off',legend:'LSA'}).total,total({head:'Round Off',legend:'LSA'}).roundOff],[50178,0.5],'blank still rounds to a whole rupee');
  assert.deepEqual([total({head:'Round Off',legend:'LSA',rate:'0.25'}).total,total({head:'Round Off',legend:'LSA',rate:'0.25'}).rows[1].value],[50177.75,0.25]);
  assert.deepEqual([total({head:'Round Off',legend:'LSD',rate:0.5}).total,total({head:'Round Off',legend:'LSD',rate:0.5}).rows[1].value],[50177,-0.5]);
  assert.equal(total({head:'Round Off',legend:'LSD',rate:0}).total,50177.5,'a typed zero means no rounding');

  const {submit,order,store}=setup(t);
  const {exciseRate,vatPercent,advanceAmount,...base}=order;
  const footerRows=JSON.stringify([{head:'Round Off',legend:'LSD',rate:0.6}]);
  // Payment advice details may be filled whether or not the full payment is an advance.
  const po=submit('E2',{...base,footerRows,terms:'Credit'});
  assert.deepEqual([po.result.value,po.result.roundOff],[4318109,0]);
  const buyer={...actor('Procurement Executive'),businessDay:day};
  const form=detailPage(buyer,{...po,status:'Draft'},store.list('Jayant'),[],null,store.definition('E2','Jayant'));
  assert.match(form,/name="footerRows" value="\[\{&quot;head&quot;:&quot;Round Off&quot;,&quot;legend&quot;:&quot;LSD&quot;,&quot;rate&quot;:0\.6\}\]"/,'an earlier order keeps its round off');
});

test('a purchase order is approved or declined by its listed approvers, and an approved one is final', t => {
  const {store,submit,order}=setup(t);
  const maker=actor('Procurement Executive');
  const part={...order,litres:20000,advanceAmount:undefined,deliveries:''};
  let po=submit('E2',part);
  assert.equal(store.decideOrder(po.id,{status:'declined',by:'Asha Rao',reason:'Rate too high'}),true);
  po=store.read(po.id,'Jayant');
  assert.deepEqual([po.status,po.result.declinedBy],['Returned','Asha Rao']);
  assert.equal(store.decideOrder(po.id,{status:'approved',by:'Asha Rao'}),false,'a returned order waits to be saved again');
  po=store.write(po.id,maker,{type:'E2',action:'Submit',rev:po.rev,day,data:{...part,deliveries:''}});
  assert.equal(po.status,'Awaiting approval');
  assert.equal(store.decideOrder(po.id,{status:'approved',by:'Asha Rao'}),true);
  po=store.read(po.id,'Jayant');
  assert.deepEqual([po.status,po.result.approvedBy],['Posted','Asha Rao']);
  assert.throws(()=>store.write(po.id,maker,{action:'Edit',rev:po.rev}),/An approved purchase order cannot be edited/);

  // The page: an approver sees Approve and Decline; the review roles do not; the outcome shows in the heading.
  const waiting=submit('E2',{...order,litres:1000,advanceAmount:undefined,deliveries:''});
  const request={doc:waiting.id,litres:1000};
  const pending={status:'pending',label:'Awaiting approval',detail:'Sent to 1 approver on Telegram'};
  const forApprover=detailPage(actor('Head – Procurement'),{...waiting,approval:pending,decide:request},store.list('Jayant'),[]);
  assert.match(forApprover,/<h2>Approve this purchase order<\/h2>[^]*<form class="indent-decision no-quantity" method="post" action="\/po-approvals\/decide">/);
  assert.doesNotMatch(forApprover,/name="sanctioned"|value="Approve"|value="Return"|Review as /);
  // The approval state shows once, in the banner, not again in the bar above it.
  assert.doesNotMatch(forApprover,/class="indent-approval/);
  assert.match(forApprover,/class="approval-banner is-pending"[\s\S]*Waiting for approval · Sent to 1 approver on Telegram/);
  const forOthers=detailPage(actor('Head – Procurement'),{...waiting,approval:pending},store.list('Jayant'),[]);
  assert.doesNotMatch(forOthers,/Approve this purchase order|value="Approve"/);
  assert.match(detailPage(maker,{...waiting,approval:pending},store.list('Jayant'),[]),/value="Edit">Edit PO<\/button>/,'the maker may still take it back while it waits');
  const done=detailPage(maker,{...store.read(po.id,'Jayant'),approval:{status:'approved',label:'Approved',detail:'by Asha Rao · 25 Nov 2026'}},store.list('Jayant'),[]);
  assert.match(done,/<strong><span class="status-pill posted">Approved<\/span><\/strong>/);
  assert.match(done,/class="approval-banner is-approved"[\s\S]*Approved by Asha Rao/);
});

test('an entry dated before the entry it is made against says which one and from which date', t => {
  const {store,submit,order}=setup(t);
  const earlier=new Date(Date.parse(day)-86400000).toISOString().slice(0,10), shown=value=>value.replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3-$2-$1');
  assert.throws(()=>store.write(randomUUID(),{...actor('Procurement Executive'),businessDay:day},{type:'E2',action:'Submit',rev:0,day:earlier,data:order}),
    new RegExp('This entry is dated '+shown(earlier)+', before the Diesel indent \\S+ dated '+shown(day)+'\\. Choose '+shown(day)+' or a later date\\.'));
  assert.throws(()=>submit('E2',{...order,indent:randomUUID()}),/The chosen Diesel indent could not be found\. It may have been deleted\. Choose it again\./);
  const {indent:_none,...unlinked}=order;
  assert.throws(()=>submit('E2',unlinked),/indent/i);
});

test('delivery days by location: 4 for Chandrapur and Nagpur, 6 for Madhya Pradesh', async () => {
  const { deliveryDays, deliveryWindow, addDays } = await import('./site-locations.mjs');
  assert.deepEqual(deliveryWindow, { 'CMPL Chandrapur': 4, 'CMPL Madhya Pradesh': 6, 'CMPL Nagpur': 4 });
  assert.equal(deliveryDays('Somewhere else'), null);
  assert.equal(addDays('2026-12-30', 4), '2027-01-03');
});

test('a purchase order saved as a draft and reopened can be saved: its delivery rows go back as a list, not as quoted text',t=>{
  const {store,order}=setup(t);
  const maker=actor(byId.E2.maker), id=randomUUID();
  const draft=store.write(id,maker,{type:'E2',rev:0,day,action:'Save draft',data:{...order,deliveries:'[]'}});
  const page=detailPage(maker,store.read(id,maker.site,maker),store.list(maker.site),[],null);
  const sent=page.match(/<input type="hidden" name="deliveries" value="([^"]*)">/)[1].replace(/&quot;/g,'"');
  assert.equal(sent,'[]');
  const saved=store.write(id,maker,{type:'E2',rev:draft.rev,day,action:'Submit',data:{...order,deliveries:sent}});
  assert.equal(saved.status,'Awaiting approval');
});

test('a draft purchase order with no footer heads reopens and saves: its empty footer is not refilled with rate-less rows',t=>{
  const {store,order}=setup(t);
  const maker=actor(byId.E2.maker), id=randomUUID();
  const plain={...order}; delete plain.exciseRate; delete plain.vatPercent; delete plain.footerRows;
  const draft=store.write(id,maker,{type:'E2',rev:0,day,action:'Save draft',data:{...plain,deliveries:'[]',footerRows:'[]'}});
  const page=detailPage(maker,store.read(id,maker.site,maker),store.list(maker.site),[],null);
  const footer=page.match(/<input type="hidden" name="footerRows" value="([^"]*)">/)?.[1].replace(/&quot;/g,'"');
  assert.ok(footer===undefined || footer==='[]', 'no footer rows go back to the form, got '+footer);
  const saved=store.write(id,maker,{type:'E2',rev:draft.rev,day,action:'Submit',data:{...plain,deliveries:'[]',...(footer===undefined?{}:{footerRows:footer})}});
  assert.equal(saved.status,'Awaiting approval');
});

test('a PO lists only vendors with a Vendor Type, each tagged so Bulk shows BULK and Retail shows RETAIL', async () => {
  const { vendorTypeOf, vendorTypeForOrder } = await import('./account-vendors.mjs');
  assert.equal(vendorTypeOf({ 'A/C Code': '2857' }), 'BULK', 'NAYARA ENERGY LIMITED is a bulk vendor');
  assert.equal(vendorTypeOf({ 'A/C Code': '2708' }), '', 'INVENTORY DIESEL is a ledger account, not a vendor');
  assert.equal(vendorTypeOf({ 'A/C Code': '2708', 'Vendor Type': 'retail' }), 'RETAIL', 'a type saved in the Account Master wins');
  assert.deepEqual([vendorTypeForOrder('Bulk'), vendorTypeForOrder('Retail')], ['BULK', 'RETAIL']);
});

test('the PO script finds the vendor box, so it runs to the end and the preview gate locks Save PO', async () => {
  const { readFile } = await import('node:fs/promises');
  const script = await readFile(new URL('./assets/purchase-order-form.js', import.meta.url), 'utf8');
  // The Indent Details box shares the vendor-contact style; only the vendor box carries the accounts.
  assert.doesNotMatch(script, /querySelector\('\.vendor-contact'\)/);
  assert.match(script, /querySelector\('\.vendor-contact\[data-accounts\]'\)/);
  assert.match(script, /ready\(false\);/, 'Save PO starts off until the order is previewed');
  assert.match(script, /save\.hidden = true/, 'the footer shows no Save PO; it is pressed in the preview');
});

test('Freight Type names: FOR, To Pay (In House), To Pay (Outsourced); an older To Pay order reads as Outsourced', async () => {
  const { freightTypeName } = await import('./freight-modes.mjs');
  assert.equal(freightTypeName({ basis: 'Delivered' }), 'FOR (Delivered)');
  assert.equal(freightTypeName({ basis: 'Ex-depot', freightBy: 'In House' }), 'To Pay (In House)');
  assert.equal(freightTypeName({ basis: 'Ex-depot', freightBy: 'Outsourced' }), 'To Pay (Outsourced)');
  assert.equal(freightTypeName({ basis: 'Ex-depot' }), 'To Pay (Outsourced)');
});

test('a GRN storage line can take no more than the storage capacity less the diesel already in it', async () => {
  const { storageRoom } = await import('./grn-fields.mjs');
  const room = storageRoom('Jayant', []);
  for (const [, place] of room) assert.ok(place.room === null || place.room === place.capacity, 'an empty storage can take its whole capacity');
});

test('a purchase order with a typed transporter saves, is approved and its edit form and schedule show the name',t=>{
  const {submit,approve,order,store}=setup(t);
  const po=approve(submit('E2',{...order,transporter:'New Shree Roadlines'}));
  assert.deepEqual([po.status,po.data.transporter,po.result.shortageParty],['Posted','NEW SHREE ROADLINES','NEW SHREE ROADLINES']);
  const draft=submit('E2',{...order,litres:1000,deliveries:undefined,advanceAmount:undefined,transporter:'NEW SHREE ROADLINES'},'Save draft');
  const maker=actor(byId.E2.maker), name=/<option value="NEW SHREE ROADLINES" selected>/;
  assert.match(detailPage(maker,draft,store.list('Jayant'),[],null,store.definition('E2','Jayant')),name);
  const dispatcher=actor(byId.E4.maker), schedule=store.fresh('E4',dispatcher);
  assert.match(detailPage(dispatcher,schedule,store.list('Jayant'),[],null,store.definition('E4','Jayant')),/<option value="NEW SHREE ROADLINES">/);
});
