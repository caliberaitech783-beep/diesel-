import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from '../entries/entry-store.mjs';
import { createEntriesRouter } from '../entries/routes.mjs';
import { roleKey, review } from '../entries/review-masters.mjs';
import { businessDay, evaluate } from '../entries/entry-rules.mjs';
import { paymentReferences, allocatedToOrder } from './payment-references.mjs';
import { detailPage } from '../entries/entry-page.mjs';
import { entryExportRows } from '../entries/entry-register.mjs';
import { sourceChoices } from '../entries/entry-choices.mjs';
import { paymentAdviceCsvRows } from './payment-export.mjs';
import { paymentOrderPanel } from './payment-order-panel.mjs';
import { orderPaymentSummary } from './payment-references.mjs';

const day=businessDay(),supplier=review.supplier;
const actor=(role='Accounts Executive',site='Jayant')=>({id:site+'-'+roleKey(role),profile:roleKey(role),site,requestedBy:role+' User',businessDay:day});
const attachment={name:'payment.pdf',base64:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')};
function setup(t) {
  const db=openDieselDatabase(':memory:'),store=createEntryStore(db);t.after(()=>db.close());
  const put=(type,data,result,extra={})=>{
    const doc={id:randomUUID(),type,site:'Jayant',day,status:'Posted',number:type+'-'+randomUUID().slice(0,8),data,result,...extra};
    db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(doc.id,JSON.stringify(doc));return doc;
  };
  const order=(value=1000,party=supplier,extra={})=>put('E2',{supplier:party,terms:'Advance'},{value,vat:10,litres:1000},extra);
  const bill=(order,value=400,extra={})=>{
    const receipt=put('E7',{po:order?.id},{supplier:order?.data.supplier??supplier});
    return put('E8',{grn:receipt.id,bill:'BILL-'+randomUUID().slice(0,8),billDate:day,vat:10},{amount:value,supplier:receipt.result.supplier},extra);
  };
  const submit=(refs,extra={})=>store.write(randomUUID(),actor(),{type:'E3',action:'Submit',rev:0,day,data:{references:refs,...extra}});
  const choose=(source,amount,kind=source.type==='E8'?'Bill':'Order')=>({reference:source.id,kind,amount});
  const approve=doc=>{
    while(doc.status==='Awaiting approval')doc=store.write(doc.id,actor(doc.result.approvals[doc.stage]),{action:'Approve',rev:doc.rev});
    return doc;
  };
  return {db,store,put,order,bill,submit,choose,approve};
}

test('multiple PO references save, approve, confirm UTR and reopen as one advice, and bills cannot join them',t=>{
  const w=setup(t),first=w.order(),second=w.order(2000),bill=w.bill(second);
  assert.throws(()=>w.submit([w.choose(first,300),w.choose(bill,200)]),/bills or purchase orders, not both/);
  const advice=w.submit([w.choose(first,300),w.choose(second,200)],{evidence:[attachment],remarks:'Two references'});
  assert.equal(advice.result.amount,500);assert.equal(advice.result.allocations.length,2);
  assert.ok(advice.result.valueBeforeVat>0,'the value before VAT is kept as the base for the Tax Master (TDS) rate');
  assert.equal(advice.data.evidence[0].name,'payment.pdf');assert.ok(advice.number);
  assert.equal(advice.paymentPreparer.name,'Accounts Executive User');
  const waiting=w.approve(advice);assert.equal(waiting.status,'Awaiting Treasury');
  const paid=w.store.write(waiting.id,actor('Treasury'),{paymentMode:'RTGS',paymentBank:'SBI NAGPUR CA',bankCharges:0,paymentNotes:'Paid by Treasury',utrEvidence:[{name:'utr.png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}],action:'Confirm UTR',rev:waiting.rev,utr:'TEST-MULTI-UTR',paymentDate:day,
    paymentMode:'RTGS',paymentBank:'Treasury Bank',paymentNotes:'Paid after approval',utrEvidence:[attachment]});
  assert.equal(paid.status,'Posted');assert.equal(paid.result.utr,'TEST-MULTI-UTR');assert.equal(paid.data.utrEvidence[0].name,'payment.pdf');
  assert.equal(paid.result.confirmedBy,'Treasury User');assert.ok(paid.result.confirmedAt);
  assert.equal(allocatedToOrder([paid],first.id),300);assert.equal(allocatedToOrder([paid],second.id),200);
  const html=detailPage(actor('Treasury'),paid,w.store.list('Jayant'),w.store.history(paid.id),null,w.store.definition('E3','Jayant'));
  for(const value of ['Payment advice details','Reference details','Amount and TDS','Payment, UTR and attachments',first.number,second.number,'TEST-MULTI-UTR','Treasury Bank','payment.pdf'])assert.ok(html.includes(value),value);
  assert.doesNotMatch(html,/name="utr"|data-payment-open/);
  const exportRows=entryExportRows([paid],w.store.list('Jayant'));
  assert.equal(exportRows[1][exportRows[0].indexOf('UTR / bank reference')],'TEST-MULTI-UTR');
  assert.equal(exportRows[1][exportRows[0].indexOf('Net bank payment (₹)')],paid.result.net);
  assert.ok(exportRows[1][exportRows[0].indexOf('Payment references')].includes(second.number));
  const treasuryRows=paymentAdviceCsvRows(paid,w.store.list('Jayant'));
  assert.equal(treasuryRows[1][treasuryRows[0].indexOf('UTR')],'TEST-MULTI-UTR');
  assert.ok(treasuryRows[1][treasuryRows[0].indexOf('References')].includes(second.number));
});

test('server rejects mixed parties, sites, repeated references, future sources and excess allocations',t=>{
  const w=setup(t),first=w.order(),other=w.order(500,'Other party'),elsewhere=w.order(500,supplier,{site:'Sasti'}),future=w.order(500,supplier,{day:'2099-01-01'}),bill=w.bill(first);
  assert.throws(()=>w.submit([w.choose(first,100),w.choose(other,100)]),/same party: this advice is for/);
  // One advice pays the vendor's items at several sites; each allocation keeps its site.
  const across=w.submit([w.choose(w.order(),100),w.choose(elsewhere,100)]);
  assert.deepEqual(across.result.allocations.map(row=>row.site),['Jayant','Sasti']);
  const limited={...actor(),assignments:[{site:'Jayant',profile:roleKey('Accounts Executive')}]};
  assert.throws(()=>w.store.write(randomUUID(),limited,{type:'E3',action:'Submit',rev:0,day,data:{references:[w.choose(elsewhere,100)]}}),/You do not prepare payments at Sasti/,'another site only where the maker prepares payments');
  assert.throws(()=>w.submit([w.choose(future,100)]),/posted bill or purchase order/);
  assert.throws(()=>w.submit([w.choose(first,100),w.choose(first,100)]),/only once/);
  assert.throws(()=>w.submit([w.choose(first,1001)]),/available balance/);
  assert.throws(()=>w.submit([w.choose(first,700),w.choose(bill,400)]),/bills or purchase orders, not both/);
  assert.throws(()=>w.submit([w.choose(first,100.001)]),/invalid/);
  assert.throws(()=>w.submit([w.choose(first,100,'Bill')]),/posted bill or purchase order/);
  assert.throws(()=>w.submit([w.choose(first,100)],{amount:99}),/equal the selected/);
  assert.throws(()=>w.submit([w.choose(first,100)],{po:first.id}),/either payment references/);
});

test('earlier single-PO advices and pending allocations reduce bills and PO balances together',t=>{
  const w=setup(t),order=w.order(),bill=w.bill(order);
  w.put('E3',{po:order.id},{amount:200},{status:'Posted'});
  const pending=w.submit([w.choose(order,100)]);
  const query={id:'new',site:'Jayant',day};
  let rows=paymentReferences(query,w.store.list('Jayant'));
  const ref=rows.find(row=>row.id===bill.id);
  assert.deepEqual([ref.total,ref.paid,ref.reserved,ref.balance],[440,200,100,140]);
  assert.equal(rows.find(row=>row.id===order.id).balance,700);
  assert.throws(()=>w.submit([w.choose(bill,141)]),/available balance/);
  w.store.write(pending.id,actor('Head – Accounts'),{action:'Return',rev:pending.rev,reason:'Correct the reference'});
  rows=paymentReferences(query,w.store.list('Jayant'));
  assert.equal(rows.find(row=>row.id===bill.id).balance,240,'returned advice releases its reservation');
  assert.equal(paymentReferences({...query,id:pending.id},w.store.list('Jayant')).find(row=>row.id===order.id).balance,800);
});

test('PO advances are applied once across its oldest bills; recorded credit notes reduce the bill balance',t=>{
  const w=setup(t),order=w.order(2000),first=w.bill(order,400,{day}),second=w.bill(order,600,{day});
  first.data.billDate='2026-11-20';second.data.billDate='2026-11-21';
  w.db.prepare('UPDATE entry_review_docs SET document=? WHERE id=?').run(JSON.stringify(first),first.id);
  w.db.prepare('UPDATE entry_review_docs SET document=? WHERE id=?').run(JSON.stringify(second),second.id);
  w.put('E3',{po:order.id},{amount:500});
  const refs=paymentReferences({id:'new',site:'Jayant',day},w.store.list('Jayant'));
  assert.equal(refs.find(row=>row.id===first.id).balance,0);
  assert.equal(refs.find(row=>row.id===second.id).balance,600);
  second.result.creditReceived=100;
  w.db.prepare('UPDATE entry_review_docs SET document=? WHERE id=?').run(JSON.stringify(second),second.id);
  assert.equal(paymentReferences({id:'new',site:'Jayant',day},w.store.list('Jayant')).find(row=>row.id===second.id).balance,500);
});

test('multi-reference allocations keep legacy PO payments and gate choices within balance',t=>{
  const w=setup(t),order=w.order(),second=w.order();
  const advice=w.approve(w.submit([w.choose(order,1000),w.choose(second,200)]));
  assert.throws(()=>w.store.write(randomUUID(),actor(),{type:'E3',action:'Submit',rev:0,day,data:{po:order.id,amount:1}}),/unpaid PO balance/);
  const before=sourceChoices({source:'E2'}, {id:'gate',type:'E5',day},w.store.list('Jayant'),actor('Site Store'));
  assert.equal(before.some(row=>row.id===order.id),false,'awaiting Treasury is not a confirmed payment');
  w.store.write(advice.id,actor('Treasury'),{paymentMode:'RTGS',paymentBank:'SBI NAGPUR CA',bankCharges:0,paymentNotes:'Paid by Treasury',utrEvidence:[{name:'utr.png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}],action:'Confirm UTR',rev:advice.rev,utr:'TEST-GATE-MULTI',paymentDate:day});
  assert.equal(sourceChoices({source:'E2'},{id:'gate',type:'E5',day},w.store.list('Jayant'),actor('Site Store')).some(row=>row.id===order.id),true);
});

test('an advance deducts TDS on the Basic amount for TDS typed for it, once, to the nearest rupee',t=>{
  const w=setup(t),first=w.order(10000),second=w.order(10000),doc={id:'preview',type:'E3',site:'Jayant',day,data:{references:[w.choose(first,1100),w.choose(second,2200)],tdsBasic:3000}};
  const config={accounts:[{code:supplier,tds:true,tdsNature:'194Q',tdsPayee:'Company',bankVerified:true,pan:true,tdsFromFirstDay:true}],
    tdsRules:[{id:'tax',revision:3,kinds:['purchase'],single:0,aggregate:0,withPan:0.1,withoutPan:5,section:'194Q',names:['194q'],payee:'company',from:'2026-01-01'}]};
  const result=evaluate(doc,w.store.list('Jayant'),[],undefined,config);
  assert.deepEqual([result.amount,result.valueBeforeVat,result.tdsBase,result.tdsRate,result.tds,result.net,result.tdsBasic],[3300,3000,3000,0.1,3,3297,3000]);
  assert.throws(()=>evaluate({...doc,data:{...doc.data,tdsBasic:undefined}},w.store.list('Jayant'),[],undefined,config),/Enter the Basic amount for TDS/);
  assert.throws(()=>evaluate({...doc,data:{...doc.data,tdsBasic:4000}},w.store.list('Jayant'),[],undefined,config),/cannot be more than the advance/);
  assert.equal(evaluate({...doc,data:{...doc.data,tdsBasic:2500}},w.store.list('Jayant'),[],undefined,config).tds,3,'₹ 2.50 rounds to ₹ 3');
  // Accounts may type the TDS amount; surcharge and cess on TDS come off the bank payment as well.
  const typed=evaluate({...doc,data:{...doc.data,tds:10,surcharge:2,cess:1}},w.store.list('Jayant'),[],undefined,config);
  assert.deepEqual([typed.tds,typed.tdsWorked,typed.surcharge,typed.cess,typed.net],[10,3,2,1,3287]);
  assert.throws(()=>evaluate({...doc,data:{...doc.data,tds:3300,cess:1}},w.store.list('Jayant'),[],undefined,config),/cannot be more than the amount to pay/);
  assert.throws(()=>evaluate(doc,w.store.list('Jayant'),[],undefined,{...config,accounts:[{...config.accounts[0],bankVerified:false}]}),/Verify the supplier bank/);
});

test('preview validates and never writes a document, file, history entry or number',t=>{
  const w=setup(t),order=w.order();
  const count=table=>w.db.prepare('SELECT count(*) AS n FROM '+table).get().n;
  const tables=['entry_review_docs','entry_review_files','entry_review_history','entry_review_numbers'],before=tables.map(count);
  const result=w.store.previewPayment(actor(),{day,data:{references:[w.choose(order,100)]}});
  assert.equal(result.amount,100);assert.deepEqual(tables.map(count),before);
  assert.throws(()=>w.store.previewPayment(actor('Treasury'),{day,data:{references:[w.choose(order,100)]}}),/initiator role/);
  assert.throws(()=>w.store.previewPayment({...actor('Accounts Executive','Sasti'),assignments:[{site:'Sasti',profile:roleKey('Accounts Executive')}]},{day,data:{references:[w.choose(order,100)]}}),/You do not prepare payments at Jayant/);
});

test('50 references persist without truncation and invalid UTR evidence rolls back the confirmation',t=>{
  const w=setup(t),refs=Array.from({length:50},()=>w.choose(w.order(),1));
  const draft=w.store.write(randomUUID(),actor(),{type:'E3',action:'Save draft',rev:0,day,data:{references:refs}});
  const advice=w.store.write(draft.id,actor(),{action:'Submit',rev:draft.rev,day,data:{references:refs}});
  assert.equal(advice.result.allocations.length,50);assert.equal(advice.result.amount,50);
  const pending=w.approve(advice);
  assert.throws(()=>w.store.write(pending.id,actor('Treasury'),{paymentMode:'RTGS',paymentBank:'SBI NAGPUR CA',bankCharges:0,paymentNotes:'Paid by Treasury',utrEvidence:[{name:'utr.png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}],action:'Confirm UTR',rev:pending.rev,utr:'TEST-EVIDENCE-UTR',paymentDate:day,utrEvidence:[{name:'bad.pdf',base64:'YWJj'}]}),/PDF/);
  assert.equal(w.store.read(pending.id,'Jayant').status,'Awaiting Treasury');
  assert.equal(w.db.prepare('SELECT count(*) AS n FROM entry_review_files').get().n,0);
});

test('payment reference and preview routes enforce the maker role and site scope',async t=>{
  const w=setup(t),order=w.order();
  const app=express();app.use((req,res,next)=>{req.dieselActor=actor(req.get('x-role')??'Accounts Executive',req.get('x-site')??'Jayant');next();});
  app.use('/entries',createEntriesRouter(w.db));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const list=await fetch(base+'/entries/payment-advice/references?day='+day);assert.equal(list.status,200);assert.equal(list.headers.get('cache-control'),'no-store');assert.ok((await list.json()).references.some(row=>row.id===order.id));
  assert.equal((await fetch(base+'/entries/payment-advice/references?day='+day,{headers:{'x-role':'Treasury'}})).status,403);
  const outside=await fetch(base+'/entries/payment-advice/references?day='+day,{headers:{'x-site':'Sasti'}});assert.deepEqual((await outside.json()).references,[]);
  const result=await fetch(base+'/entries/payment-advice/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({day,data:{references:[w.choose(order,100)]}})});
  assert.equal(result.status,200);assert.equal((await result.json()).result.amount,100);
});

test('the new form uses the supplied section layout and escapes party and reference text',t=>{
  const w=setup(t),order=w.order(1000,'<script>party</script>');
  order.number='<img src=x onerror=alert(1)>';w.db.prepare('UPDATE entry_review_docs SET document=? WHERE id=?').run(JSON.stringify(order),order.id);
  const a=actor(),html=detailPage(a,w.store.fresh('E3',a),w.store.list('Jayant'),[],null,w.store.definition('E3','Jayant'));
  for(const part of ['payment-advice.css','payment-advice.js','advice-sheet','data-payment-dialog','data-payment-open','Amount and TDS'])assert.ok(html.includes(part),part);
  assert.ok(!html.includes('Generated on submission')&&!html.includes('<span>Prepared by</span>'),'the number and maker are in the top-right strip only');
  assert.ok(!html.includes('Supporting documents')&&!html.includes('name="remarks"'),'no Supporting documents or Remarks on the advice');
  // A new advice opens with no location chosen and no site shown, so no party or reference is offered yet.
  assert.match(html,/<select name="location" data-payment-location required><option value="">Select location<\/option><option value="CMPL Chandrapur">CMPL Chandrapur<\/option><option value="CMPL Madhya Pradesh">CMPL Madhya Pradesh<\/option><option value="CMPL Nagpur">CMPL Nagpur<\/option><\/select>/);
  assert.doesNotMatch(html,/<span>Site<\/span>|party&lt;/);
  assert.ok(!html.includes('Is urgent')&&!html.includes('data-payment-urgent'),'the Is urgent option is gone');
  for(const part of ['Doc type','Reference Module','Amount to Be Paid','Amount to Debit','Net amount','Cash / Bank','Narration'])assert.ok(html.includes(part),part);
  // The maker types no UTR: Treasury records it after paying.
  assert.doesNotMatch(html,/UTR number|name="utrNo"/);
  // Every Account Master party is offered, the amount to debit may be typed, and surcharge, cess and print name are gone.
  // Each party carries its A/C code and city, so the party search finds it by either.
  assert.match(html,/<option value="RELIANCE INDUSTRIES LTD\(BG\)" data-extra="A\/C [0-9]+[^"]*">RELIANCE INDUSTRIES LTD\(BG\)<\/option>/);
  assert.match(html,/<input name="amount" type="number" step="0\.01" min="0\.01" data-payment-amount value="">/);
  assert.doesNotMatch(html,/Surcharge on TDS|Cess on TDS|Print name|Payment details<\/h2>/);
  // While the advice is made, the payment section stays out of sight (Treasury fills it); its narration is still saved.
  assert.doesNotMatch(html,/Payment, UTR and attachments<\/h2>/);
  assert.match(html,/<div hidden><div class="advice-grid advice-grid-4"><label>Mode<select name="mode"/);
  const fresh=w.store.fresh('E3',a),chosen=detailPage(a,{...fresh,data:{location:'CMPL Madhya Pradesh'}},w.store.list('Jayant'),[],null,w.store.definition('E3','Jayant'));
  assert.ok(chosen.includes('&lt;script&gt;party&lt;/script&gt;'));assert.doesNotMatch(chosen,/<script>party|<img src=x/);
  assert.doesNotMatch(html,/PA-2026-0001|ABC Enterprises|name="tdsRate"/);
});

test('Treasury rechecks adjusted bills before confirmation and can return an unpaid advice for correction',t=>{
  const w=setup(t),order=w.order(),bill=w.bill(order),pending=w.approve(w.submit([w.choose(bill,440)]));
  bill.result.creditReceived=100;w.db.prepare('UPDATE entry_review_docs SET document=? WHERE id=?').run(JSON.stringify(bill),bill.id);
  assert.throws(()=>w.store.write(pending.id,actor('Treasury'),{paymentMode:'RTGS',paymentBank:'SBI NAGPUR CA',bankCharges:0,paymentNotes:'Paid by Treasury',utrEvidence:[{name:'utr.png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}],action:'Confirm UTR',rev:pending.rev,utr:'TEST-CREDIT-CHANGED',paymentDate:day}),/available balance/);
  assert.throws(()=>w.store.write(pending.id,actor(),{action:'Return to Accounts',rev:pending.rev,reason:'Credit note received'}),/Only Treasury/);
  const returned=w.store.write(pending.id,actor('Treasury'),{action:'Return to Accounts',rev:pending.rev,reason:'Credit note received'});
  assert.equal(returned.status,'Returned');
  const corrected=w.store.write(returned.id,actor(),{action:'Submit',rev:returned.rev,day,data:{references:[w.choose(bill,340)]}});
  assert.equal(corrected.result.amount,340);assert.equal(corrected.status,'Awaiting approval');
});

test('the PO payment summary reads actual allocations and UTRs without changing the order',t=>{
  const w=setup(t),order=w.order(),other=w.order(),before=JSON.stringify(order);
  const advice=w.approve(w.submit([w.choose(order,300),w.choose(other,100)]));
  const waiting=orderPaymentSummary(order,w.store.list('Jayant'));
  assert.deepEqual([waiting.paid,waiting.pending,waiting.balance],[0,300,700]);
  w.store.write(advice.id,actor('Treasury'),{paymentMode:'RTGS',paymentBank:'SBI NAGPUR CA',bankCharges:0,paymentNotes:'Paid by Treasury',utrEvidence:[{name:'utr.png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}],action:'Confirm UTR',rev:advice.rev,utr:'TEST-PO-SUMMARY',paymentDate:day});
  const after=orderPaymentSummary(order,w.store.list('Jayant'));
  assert.deepEqual([after.paid,after.pending,after.balance],[300,0,700]);
  const panel=paymentOrderPanel(order,w.store.list('Jayant'));
  assert.match(panel,/Linked payment advices and UTRs/);assert.match(panel,/TEST-PO-SUMMARY/);assert.ok(panel.includes(advice.id));
  assert.equal(paymentOrderPanel(order,undefined),'','the route can omit payment data for a role that cannot view advices');
  assert.equal(JSON.stringify(order),before);
});

test('references are listed by location across its sites, and one advice is filed under the site of its references',async t=>{
  const { paymentWriter, paymentSites } = await import('./payment-sites.mjs');
  const w=setup(t),order=w.order(),other=w.put('E2',{supplier,terms:'Advance'},{value:500,vat:10,litres:500},{site:'Dudhichua OC'});
  const person={...actor('Accounts Executive','Dudhichua OC'),entrySites:[{site:'Jayant',name:'Jayant OC'},{site:'Dudhichua OC',name:'Dudhichua OC'},{site:'Sasti',name:'Sasti OC'}]};
  assert.deepEqual(paymentSites(person,'CMPL Madhya Pradesh').map(row=>row.site),['Jayant','Dudhichua OC']);
  const siteOf=id=>({[order.id]:'Jayant',[other.id]:'Dudhichua OC'})[id];
  assert.equal(paymentWriter(person,{location:'CMPL Madhya Pradesh',references:JSON.stringify([w.choose(order,100)]),siteOf}).writer.site,'Jayant');
  // One vendor's references at two sites go on one advice, filed under the first; a site the person cannot pay at is refused.
  const both=paymentWriter(person,{location:'CMPL Madhya Pradesh',references:[w.choose(order,100),w.choose(other,100)],siteOf});
  assert.deepEqual([both.writer.site,both.sites],['Jayant',['Jayant','Dudhichua OC']]);
  assert.equal(paymentWriter(person,{references:[w.choose(order,100),w.choose(other,100)],siteOf,saved:'Dudhichua OC'}).writer.site,'Dudhichua OC','a saved advice stays filed where it was');
  assert.throws(()=>paymentWriter({...actor('Accounts Executive','Jayant'),assignments:[{site:'Jayant',profile:roleKey('Accounts Executive')}]},{references:[w.choose(order,100),w.choose(other,100)],siteOf}),/You do not prepare payments at Dudhichua OC/);
  // References of any location may be paid: the advice is filed under their site and takes its location.
  const moved=paymentWriter(person,{location:'CMPL Nagpur',references:[w.choose(order,100)],siteOf});
  assert.deepEqual([moved.writer.site,moved.location],['Jayant','CMPL Madhya Pradesh']);
  assert.deepEqual((({writer,location})=>[writer.site,location])(paymentWriter(person,{location:'CMPL Nagpur',references:'',siteOf})),['Sasti','CMPL Nagpur'],'on account, the first site of the chosen location');
  assert.deepEqual(paymentSites(person).map(row=>[row.site,row.location]),[['Jayant','CMPL Madhya Pradesh'],['Dudhichua OC','CMPL Madhya Pradesh'],['Sasti','CMPL Nagpur']]);
  const app=express();app.use(express.json());app.use((req,res,next)=>{req.dieselActor=person;req.activateEntryContext=context=>{app.locals.switched=context;return true;};next();});
  app.use('/entries',createEntriesRouter(w.db));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const listed=(await (await fetch(base+'/entries/payment-advice/references?'+new URLSearchParams({day,location:'CMPL Nagpur'}))).json()).references;
  assert.deepEqual(listed.map(row=>[row.id,row.siteName,row.location]).sort(),[[order.id,'Jayant OC','CMPL Madhya Pradesh'],[other.id,'Dudhichua OC','CMPL Madhya Pradesh']].sort(),'every location\'s references are listed, whatever location is chosen');
  const preview=await fetch(base+'/entries/payment-advice/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({day,site:'Jayant',data:{references:[w.choose(order,100)]}})});
  assert.equal((await preview.json()).result.amount,100);
  const id=randomUUID(),save=await fetch(base+'/entries/record/'+id,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({actor:person.id,type:'E3',action:'Submit',rev:0,day,data:{location:'CMPL Nagpur',references:JSON.stringify([w.choose(order,100)]),urgent:'Yes',mode:'RTGS',narration:'Being amount paid'}})});
  assert.equal(save.status,200,JSON.stringify(await save.clone().json()));
  const saved=w.store.list('Jayant').find(row=>row.id===id);
  assert.deepEqual([saved.site,saved.data.location,saved.data.urgent ?? 'gone',saved.data.mode,saved.result.amount],['Jayant','CMPL Madhya Pradesh','gone','RTGS',100]);
  assert.equal(app.locals.switched.site,'Jayant','the person is taken to the site the advice was filed under');
  const view=detailPage(actor(),saved,w.store.list('Jayant'),[],null,w.store.definition('E3','Jayant'));
  assert.match(view,/<span>Location<\/span><strong >CMPL Madhya Pradesh<\/strong>/);assert.doesNotMatch(view,/<span>Site<\/span>/);
});

test('each party carries its TDS rate from the Tax Master (TDS), and a saved advice shows the fetched percent and base',t=>{
  const w=setup(t),order=w.order(1100,'A R PETROLEUM'),a={...actor(),tdsRates:[{names:['TDS ON PURCHASE'],payee:'',rate:0.1}]};
  const fresh=w.store.fresh('E3',a),form=detailPage(a,{...fresh,data:{location:'CMPL Madhya Pradesh'}},w.store.list('Jayant'),[],null,w.store.definition('E3','Jayant'));
  const accounts=JSON.parse(form.match(/data-payment-accounts="([^"]*)"/)[1].replaceAll('&quot;','"').replaceAll('&amp;','&'));
  assert.equal(accounts['A R PETROLEUM'].tdsRate,0.1);
  // TDS nature is a list of the Tax Master (TDS) records; the saved choice shows on the advice.
  const listed={...a,tdsRates:[{names:['Sec 194Q'],label:'Purchase of Goods · Sec 194Q',payee:'',rate:0.1},{names:['Sec 194C'],label:'Transporter · Sec 194C',payee:'',rate:2}]};
  const picker=detailPage(listed,{...fresh,data:{location:'CMPL Madhya Pradesh',tdsNature:'Transporter · Sec 194C'}},w.store.list('Jayant'),[],null,w.store.definition('E3','Jayant'));
  assert.match(picker,/<select name="tdsNature" data-payment-nature-pick><option value="" data-rate="">Select…<\/option><option value="Purchase of Goods · Sec 194Q" data-rate="0\.1">Purchase of Goods · Sec 194Q · 0\.1%<\/option><option value="Transporter · Sec 194C" data-rate="2" selected>Transporter · Sec 194C · 2%<\/option><\/select>/);
  assert.match(form,/<input type="hidden" name="tdsPercent" value=""><input type="hidden" name="tdsBase" value="">/);
  const saved=w.submit([w.choose(order,1100)],{location:'CMPL Madhya Pradesh',tds:1,tdsPercent:0.1,tdsBase:1000,tdsBasic:1000,tdsNature:'Purchase of Goods · Sec 194Q'});
  assert.deepEqual([saved.result.valueBeforeVat,saved.result.tds,saved.result.net],[1000,1,1099]);
  const view=detailPage(actor(),saved,w.store.list('Jayant'),[],null,w.store.definition('E3','Jayant'));
  assert.match(view,/<span>TDS nature<\/span><strong data-payment-nature>Purchase of Goods · Sec 194Q<\/strong>/);
  assert.match(view,/<strong data-payment-rate>0\.1%<\/strong><\/div>[^]*?Basic amount for TDS \(₹\) · advance[^]*?<div class="advice-field"><span>TDS deductible amount \(₹\)<\/span><strong data-payment-base>1,000\.00<\/strong>/);assert.match(view,/TDS at 0\.1% from the Tax Master \(TDS\)\./);
});

test('the party’s bank details come from the Account Master, and the form no longer shows the value before VAT',async t=>{
  const { accountBankRows } = await import('../entries/diesel-rates.mjs');
  const banks=accountBankRows([{status:'saved',values:{'A/C Name':'A R PETROLEUM','Bank Name':'SAMPLE BANK','IFSC Code':'SAMP0001234','Account Type':'Current','Account No':'000111222333','TDS / TCS Applicable':'Yes','TDS Nature':'TDS ON PURCHASE','TDS Payee Category':'Company'}},
    {status:'deleted',values:{'A/C Name':'GONE','Bank Name':'X'}}]);
  assert.deepEqual(banks,{'A R PETROLEUM':{bankName:'SAMPLE BANK',ifsc:'SAMP0001234',accountType:'Current',accountNo:'000111222333',tdsNature:'TDS ON PURCHASE',tdsPayee:'Company'}});
  const w=setup(t),order=w.order(1100,'A R PETROLEUM'),a={...actor(),accountBanks:banks};
  const form=detailPage(a,{...w.store.fresh('E3',a),data:{location:'CMPL Madhya Pradesh'}},w.store.list('Jayant'),[],null,w.store.definition('E3','Jayant'));
  const accounts=JSON.parse(form.match(/data-payment-accounts="([^"]*)"/)[1].replaceAll('&quot;','"').replaceAll('&amp;','&'));
  assert.deepEqual([accounts['A R PETROLEUM'].bankName,accounts['A R PETROLEUM'].accountNo,accounts['A R PETROLEUM'].tdsPayee],['SAMPLE BANK','000111222333','Company']);
  for(const part of ['Vendor bank name','Vendor IFSC code','Account type','Account number','data-payment-account-no'])assert.ok(form.includes(part),part);
  assert.doesNotMatch(form,/Supplier bank verification|Value before VAT/);
  const saved=w.submit([w.choose(order,1100)],{location:'CMPL Madhya Pradesh'});
  const view=detailPage(a,saved,w.store.list('Jayant'),[],null,w.store.definition('E3','Jayant'));
  assert.match(view,/<span>Account number<\/span><strong data-payment-account-no>000111222333<\/strong>/);
});

test('a payment on account needs a party, an amount and a remark, allocates to no order and is marked in lists',t=>{
  const w=setup(t),order=w.order(1000),pay=data=>w.store.write(randomUUID(),actor(),{type:'E3',action:'Submit',rev:0,day,data});
  assert.throws(()=>pay({location:'CMPL Madhya Pradesh',party:supplier,amount:500}),/Add a narration saying why/);
  assert.ok(pay({location:'CMPL Madhya Pradesh',party:supplier,amount:400,narration:'Being amount paid on account'}),'the narration gives the reason');
  assert.throws(()=>pay({location:'CMPL Madhya Pradesh',amount:500,remarks:'Advance'}),/Choose the party name/);
  assert.throws(()=>pay({location:'CMPL Madhya Pradesh',party:supplier,remarks:'Advance'}),/amount/i);
  const advice=pay({location:'CMPL Madhya Pradesh',party:supplier,amount:500,remarks:'Advance on account',tds:5});
  assert.deepEqual([advice.result.onAccount,advice.result.supplier,advice.result.amount,advice.result.tds,advice.result.net,advice.result.allocations],[true,supplier,500,5,495,[]]);
  const typedBasic=pay({location:'CMPL Madhya Pradesh',party:supplier,amount:500,remarks:'Advance on account',tdsBasic:300,tdsPercent:1});
  assert.deepEqual([typedBasic.result.tdsBase,typedBasic.result.tdsBasic],[300,300],'on account, TDS is worked on the basic amount typed');
  assert.throws(()=>pay({location:'CMPL Madhya Pradesh',party:supplier,amount:500,remarks:'Advance',tdsBasic:900}),/cannot be more than the amount to debit/);
  assert.equal(allocatedToOrder([advice],order.id),0,'it takes nothing off any purchase order');
  assert.equal(paymentReferences({id:'next',site:'Jayant',day},w.store.list('Jayant')).find(row=>row.id===order.id).balance,1000);
  const view=detailPage(actor(),advice,w.store.list('Jayant'),[],null,w.store.definition('E3','Jayant'));
  assert.match(view,/advice-on-account">On account<\/span>/);assert.match(view,/On account · no bill or purchase order/);
  const done=w.store.write(advice.id,actor('Treasury'),{paymentMode:'RTGS',paymentBank:'SBI NAGPUR CA',bankCharges:0,paymentNotes:'Paid by Treasury',utrEvidence:[{name:'utr.png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}],action:'Confirm UTR',rev:w.approve(advice).rev,utr:'UTR-12345',paymentDate:day});
  assert.equal(done.status,'Posted');
});

test('a paid Payment Advice downloads as a PDF in the company layout with the Diesel ledger balance', async () => {
  const { paymentAdvicePdf, dieselLedgerBalance } = await import('./payment-advice-pdf.mjs');
  const vouchers = [
    { type: 'E21', status: 'Posted', result: { lines: [{ side: 'Cr', account: 'BPCL AC 3017FA2009637693(NGP)', amount: 5000000 }, { side: 'Dr', account: 'GR/IR', amount: 5000000 }] } },
    { type: 'E21', status: 'Posted', result: { lines: [{ side: 'Dr', account: 'BPCL AC 3017FA2009637693(NGP)', amount: 2700000 }] } },
    { type: 'E21', status: 'Draft', result: { lines: [{ side: 'Dr', account: 'BPCL AC 3017FA2009637693(NGP)', amount: 999 }] } }];
  assert.deepEqual(dieselLedgerBalance(vouchers, 'BPCL AC 3017FA2009637693(NGP)'), { amount: 2300000, side: 'Cr' });
  const doc = { id: 'pa', type: 'E3', site: 'Sasti', status: 'Posted', number: 'CMLL/PAD/SCO/26-27/00011', day: '2026-12-17',
    data: { location: 'CMPL Nagpur', narration: 'BPCL CARD' },
    result: { supplier: 'BPCL AC 3017FA2009637693(NGP)', amount: 2700000, net: 2700000, tds: 0, allocations: [{ kind: 'Account', amount: 2700000 }], utr: 'UTR123456', paymentMode: 'RTGS', paymentDate: '2026-12-17' } };
  const bytes = await paymentAdvicePdf(doc, { rows: vouchers, bank: { bankName: 'SBI', accountNo: '123', ifsc: 'SBIN0000001' } });
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-');
});

test('a party ledger starts from the Account Master opening and adds Diesel entries from its date', async () => {
  const { partyLedger } = await import('./party-ledger.mjs');
  const records = [{ status: 'active', values: { 'A/C Code': '2902', 'A/C Name': 'BPCL CARD', 'Opening Balance (₹)': '1000000', 'Opening Dr/Cr': 'Cr', 'Opening as on': '2026-04-01' } }];
  const rows = [
    { id: 'v1', type: 'E21', status: 'Posted', day: '2026-03-31', number: 'OLD', result: { lines: [{ side: 'Dr', account: 'BPCL CARD', amount: 999 }] } },
    { id: 'v2', type: 'E21', status: 'Posted', day: '2026-12-16', number: 'CMLL/VCH/SCO/26-27/00016', data: { voucherType: 'Journal' }, result: { lines: [{ side: 'Cr', account: 'BPCL CARD', amount: 3230046.05 }] } },
    { id: 'v3', type: 'E21', status: 'Posted', day: '2026-12-17', number: 'CMLL/VCH/SCO/26-27/00020', data: { voucherType: 'Payment' }, result: { lines: [{ side: 'Dr', account: 'BPCL CARD', amount: 2700000 }] } }];
  const ledger = partyLedger(rows, 'BPCL CARD', records, { today: '2026-12-17' });
  assert.deepEqual([ledger.opening.amount, ledger.opening.side, ledger.debit, ledger.credit, ledger.balance.amount, ledger.balance.side, ledger.code],
    [1000000, 'Cr', 2700000, 3230046.05, 1530046.05, 'Cr', '2902']);
  assert.deepEqual(ledger.entries.map(row => row.id), ['v3', 'v2'], 'newest first, nothing before the opening date');
  assert.deepEqual(ledger.entries.map(row => [row.balance.amount, row.balance.side]), [[1530046.05, 'Cr'], [4230046.05, 'Cr']], 'running balance per entry');
  assert.equal(partyLedger(rows, 'NO SUCH PARTY', records).opening, null);
});

test('the ledger opening is always the balance on 1 April of the current financial year', async () => {
  const { partyLedger, financialYearStart } = await import('./party-ledger.mjs');
  assert.equal(financialYearStart('2027-02-10'), '2026-04-01');
  assert.equal(financialYearStart('2026-04-01'), '2026-04-01');
  const records = [{ status: 'active', values: { 'A/C Name': 'NAYARA', 'Opening Balance (₹)': '500', 'Opening Dr/Cr': 'Dr', 'Opening as on': '2025-06-01' } }];
  const rows = [
    { id: 'a', type: 'E21', status: 'Posted', day: '2025-09-01', number: 'A', result: { lines: [{ side: 'Cr', account: 'NAYARA', amount: 800 }] } },
    { id: 'b', type: 'E21', status: 'Posted', day: '2026-05-01', number: 'B', result: { lines: [{ side: 'Dr', account: 'NAYARA', amount: 100 }] } }];
  const ledger = partyLedger(rows, 'NAYARA', records, { today: '2026-12-17' });
  assert.deepEqual([ledger.opening.amount, ledger.opening.side, ledger.opening.asOn], [300, 'Cr', '2026-04-01']);
  assert.deepEqual(ledger.entries.map(row => row.id), ['b'], 'only this year\'s entries are listed');
  assert.deepEqual([ledger.balance.amount, ledger.balance.side, ledger.entries[0].balance.amount], [200, 'Cr', 200]);
});

test('the Bank Master holds the company bank accounts and a payment advice offers them', async () => {
  const { companyBanks } = await import('./company-banks.mjs');
  const banks = companyBanks();
  assert.equal(banks.length, 24, 'all 24 accounts from the Bank Details workbook');
  assert.ok(banks.some(row => row.value === 'HDFC BANK LTD · SADAR · 8014' && /A\/c 50200015538014 · HDFC0001248/.test(row.label)));
  const saved = [{ code: '50200015538014', status: 'approved', values: { 'Account No.': '50200015538014', 'Bank Account': 'HDFC SADAR CA', 'Ledger (Account Master)': 'HDFC BANK', Status: 'Active' } },
    { code: '923030014643418', status: 'deleted', values: { 'Account No.': '923030014643418', 'Bank Account': 'AXIS', Status: 'Active' } }];
  const merged = companyBanks(saved);
  assert.equal(merged.length, 23, 'a deleted saved record hides its built-in account');
  assert.ok(merged.some(row => row.value === 'HDFC BANK') && !merged.some(row => row.value === 'HDFC BANK LTD · SADAR · 8014'), 'the saved record stands over the built-in one, by its ledger');
});

test('for now a payment advice can be dated back to 20-12-2026 by anyone who makes one; other entries keep the three-day limit',async t=>{
  const {earliestDayFor,entryDayMin}=await import('../entries/entry-rules.mjs');
  assert.equal(earliestDayFor('E3','2026-12-29'),'2026-12-20');assert.equal(earliestDayFor('E2','2026-12-29'),'2026-12-20','every entry is opened back to that day for now');
  assert.equal(earliestDayFor('E3','2026-12-21'),'2026-12-18','the usual limit stays when it reaches further back');
  assert.equal(entryDayMin('2026-12-29',{type:'E3',rev:0,day:'2026-12-29'}),'2026-12-20','the calendar offers it');
  assert.equal(entryDayMin('2026-12-29',{type:'E8',rev:0,day:'2026-12-29'}),'2026-12-20');
  if(day<'2026-12-24')return;
  const w=setup(t),order=w.order(1000,supplier,{day:'2026-12-20'});
  const save=(date,who=actor(),action='Submit')=>w.store.write(randomUUID(),who,{type:'E3',action,rev:0,day:date,data:{references:[w.choose(order,100)]}});
  const advice=save('2026-12-20');assert.equal(advice.day,'2026-12-20');assert.ok(advice.number);
  assert.equal(w.approve(advice).status,'Awaiting Treasury');
  assert.throws(()=>save('2026-12-19'),/Choose a date from 20-12-2026 to today\. Older dates are not allowed\./);
  assert.ok(w.store.paymentReferences(actor(),{day:'2026-12-20'}).some(row=>row.id===order.id||row.reference===order.id),'its references open for that date');
  assert.throws(()=>w.store.write(randomUUID(),{id:'Jayant-site',site:'Jayant',profile:'entry-0',name:'Site'},{type:'E1',rev:0,day:'2026-12-19',action:'Save draft',data:{litres:100,requiredBy:2}}),/Choose a date from 20-12-2026 to today/);
});
