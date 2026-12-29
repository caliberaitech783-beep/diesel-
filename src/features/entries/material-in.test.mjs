import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { openDieselDatabase } from '../../data/database.mjs';
import { createLocalWorkspace } from '../local-workspace/app.mjs';
import { createEntryStore } from './entry-store.mjs';
import { businessDay } from './entry-rules.mjs';
import { review, roleKey } from './review-masters.mjs';
import { gateLock, materialInNumbers, materialInSchedules, materialInSelection, orderLandedRate, paymentHold } from './material-in-schedules.mjs';
import { workspaceFor } from './workspace-map.mjs';

const day=businessDay(), location='CMPL Madhya Pradesh', site='Jayant OC', keeper=roleKey('Site Store');
const account=(site,role)=>({site,profile:roleKey(role),id:site+'-'+roleKey(role)});
// The tests below are about the Material In form itself; the payment lock has its own test.
gateLock.on=false;
test('Material In waits until a payment against the purchase order is confirmed on a Payment advice',t=>{
  gateLock.on=true; t.after(()=>{gateLock.on=false;});
  const db=openDieselDatabase(':memory:'),store=createEntryStore(db,{siteConfig:true}),{jay}=seed(store),actor=account('Jayant','Site Store');
  assert.throws(()=>store.write(randomUUID(),actor,{type:'E18',action:'Submit',day,rev:0,data:{ds:jay.schedule.id,receivingSite:site}}),/Payment for purchase order .* is not made yet\. Material In opens after the payment is confirmed/);
  const rows=[jay.order,jay.schedule], advice=status=>({id:'pa',type:'E3',status,site:'Sasti',data:{po:jay.order.id},result:{amount:100}});
  assert.match(paymentHold(jay.schedule,rows),/not made yet/,'no advice at all');
  assert.match(paymentHold(jay.schedule,[...rows,advice('Awaiting payment')]),/not made yet/,'approved but not paid');
  assert.equal(paymentHold(jay.schedule,[...rows,advice('Posted')]),'','a paid advice of any site opens it');
  assert.equal(paymentHold(jay.schedule,[...rows,{id:'m',type:'E18',status:'Posted',data:{ds:jay.schedule.id}}],'m'),'','a Material In already posted keeps its schedule');
  db.close();
});

function seed(store) {
  const makeSchedule=(site,litres,vehicleNo='MH34BZ4428')=>{
    const indent=store.write(randomUUID(),account(site,'Site In-charge'),{type:'E1',action:'Save indent',day,rev:0,data:{litres,requiredBy:0,reason:review.reasons[0]}});
    store.approveIndent(indent.id,{sanctioned:litres,by:'Approver'});
    let order=store.write(randomUUID(),account(site,'Procurement Executive'),{type:'E2',action:'Submit',day,rev:0,
      data:{indent:indent.id,type:'Bulk',supplier:review.supplier,depot:review.depot,basis:'Ex-depot',transporter:review.transporter,kl:litres/1000,terms:'Credit'}});
    while(order.status==='Awaiting approval') order=store.write(order.id,account(site,order.result.approvals[order.stage]),{action:'Approve',rev:order.rev});
    const schedule=store.write(randomUUID(),account(site,'Procurement Executive'),{type:'E4',action:'Submit',day,rev:0,
      data:{po:order.id,location:site==='Sasti'?'CMPL Nagpur':location,litres,deliveryDate:day,deliveryLocation:site==='Sasti'?'Sasti OC':'Jayant OC',item:review.item,vehicleNo,transporter:'SANDEEP GASOLENES'}});
    return {order,schedule};
  };
  return {jay:makeSchedule('Jayant',500),dudh:makeSchedule('Dudhichua OC',750,'MH34BZ5172'),sasti:makeSchedule('Sasti',300)};
}

test('Material In sits before the goods receipt note under Receive',()=>{
  const receive=workspaceFor({site:'Jayant',profile:keeper,id:'x'}).find(category=>category.id==='receive');
  assert.deepEqual(receive.modules.map(module=>module.name),['Material In/Gate Entry','GRN & Department Inspection']);
});

test('Material In takes party, material, quantity and order from its Delivery \/ Diversion Schedule and is recorded once',t=>{
  const db=openDieselDatabase(':memory:'), store=createEntryStore(db); t.after(()=>db.close());
  const {jay,dudh}=seed(store), actor=account('Jayant','Site Store');
  const rows=[...store.list('Jayant'),...store.list('Dudhichua OC'),...store.list('Sasti')];
  const offered=materialInSchedules(actor,rows,{site,day});
  assert.deepEqual(new Set(offered.map(row=>row.id)),new Set([jay.schedule.id,dudh.schedule.id]),'only schedules delivering to the chosen site');
  const mine=offered.find(row=>row.id===jay.schedule.id);
  assert.deepEqual([mine.litres,mine.party,mine.material,mine.vehicle,mine.transporter,mine.freightType,mine.order,mine.selectable],
    [500,review.supplier,review.item,'MH34BZ4428','Sample carrier','To Pay (Outsourced)',jay.order.number,true]);
  assert.equal(materialInSelection(actor,rows,{ds:dudh.schedule.id,site,day}).site,'Dudhichua OC');
  assert.throws(()=>materialInSelection(actor,rows,{ds:jay.schedule.id,site:'Sasti OC',day}),/selected site/);
  assert.throws(()=>materialInSelection(actor,rows,{ds:jay.order.id,site,day}),/permitted site/);

  const write=data=>store.write(randomUUID(),actor,{type:'E18',action:'Submit',day,rev:0,data});
  assert.throws(()=>write({ds:jay.schedule.id,vehicleNo:'TRUCK'}),/vehicle number/);
  assert.throws(()=>write({ds:jay.schedule.id,invoiceDate:'2099-01-01'}),/invoice date cannot be after/);
  assert.throws(()=>write({ds:dudh.schedule.id}),/The Delivery \/ Diversion Schedule .* belongs to another site \(Dudhichua OC\)/,'a schedule of another site is not received here');
  assert.throws(()=>write({ds:jay.schedule.id,gateTime:'13:30',gateAmPm:'PM'}),/Gate Entry Time as hh:mm/,'the time is typed on a 12-hour clock');
  assert.throws(()=>write({ds:jay.schedule.id,gateTime:'09:45'}),/Choose AM or PM/);
  const saved=write({ds:jay.schedule.id,receivingSite:site,gateTime:'09:45',gateAmPm:'AM',invoiceNo:'INV-1',invoiceDate:day,invoiceAmount:51000,freightType:'To Pay (Outsourced)',transporter:'SANDEEP GASOLENES',lrNo:'LR-9',lrDate:day});
  assert.equal(saved.status,'Posted');
  assert.deepEqual([saved.data.gateTime,saved.data.gateAmPm],['09:45','AM']);
  assert.match(saved.number,/^CMLL\/MTI\/JOC\/\d{2}-\d{2}\/00001$/);
  assert.deepEqual(saved.result,{litres:500,site,schedule:jay.schedule.number,scheduled:500,order:jay.order.number,orderId:jay.order.id,
    party:review.supplier,material:review.item,vehicle:'MH34BZ4428',
    // The order's Delivery Date (PO date + 6 days at Jayant) and how late the tanker came, for a late-delivery report.
    deliveryDue:saved.result.deliveryDue,lateDays:0,approvals:[]});
  assert.match(saved.result.deliveryDue,/^\d{4}-\d{2}-\d{2}$/);
  assert.throws(()=>write({ds:jay.schedule.id}),/already recorded/);
  const after=materialInSchedules(actor,store.list('Jayant'),{site,day}).find(row=>row.id===jay.schedule.id);
  assert.deepEqual([after.selectable,after.reason],[false,'Material In is already recorded for this Delivery \/ Diversion Schedule.']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM entry_review_moves WHERE doc=?').get(saved.id).n,0,'Material In books no stock');
});

test('the Material In form lists the site\'s schedules and saves under the schedule\'s site',async t=>{
  const db=openDieselDatabase(':memory:'), store=createEntryStore(db), {jay,dudh,sasti}=seed(store);
  const server=createLocalWorkspace(db).listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  const signIn=await fetch(origin+'/workspace/role',{method:'POST',redirect:'manual',headers:{Origin:origin},body:new URLSearchParams({role:keeper,site:'Jayant',returnTo:'/entries/new/E18'})});
  const cookie=signIn.headers.get('set-cookie').split(';')[0];
  const get=path=>fetch(origin+path,{headers:{Cookie:cookie}});
  const form=await (await get('/entries/new/E18')).text();
  for (const text of ['<h1>Material In/Gate Entry</h1>','Delivery reference','Invoice details','Transport details','Dispatched Quantity (L)','data-mi="material"','Delivery \/ Diversion Schedule Selection','Posting Date',
    'name="ds" value=""','name="invoiceFile"','Scan QR Code','material-in-form.js','material-in.css','value="Submit">Save<']) assert.ok(form.includes(text),text);
  assert.match(form,/<span>Site <b class="req"/);
  assert.ok(!form.includes('data-mi-open')&&!form.includes('class="mi-meta"'),'no Next button and no second Material In No. and time');
  assert.match(form,/<select id="mi-location" name="receivingSite" data-mi-location data-required="true"><option value="">Select site<\/option>/);
  for (const name of ['Jayant OC','Sasti OC','Majri OC','Dhoptala OC (2nd)','Gauri Pauni OC (2nd)','Lalpeth OC','Dudhichua OC','Dudhichua East OC']) assert.ok(form.includes('<option value="'+name+'">'),name+' is offered');
  // The Site list offers sites only (Account Master names such as CMPL BRANCH OFFICE … belong to other lists).
  const siteList=form.match(/<select id="mi-location"[\s\S]*?<\/select>/)[0];
  assert.doesNotMatch(siteList,/<option value="CMPL|<option value="[^"]+" selected>/,'sites, not locations, and none chosen on a new entry');
  assert.doesNotMatch(form,/name="location"/);
  assert.doesNotMatch(form,/value="Save draft"/);
  // One page: four and five boxes to a row under a single heading, with no helper lines repeated under the dates.
  for (const text of ['material-in-workspace','order-grid mi-four','order-grid mi-five','class="mi-attach"']) assert.ok(form.includes(text),text);
  assert.equal(form.split('Type the date as DD-MM-YYYY').length-1,0);
  // The invoice document sits in the last block, Attachment, after the rates; Invoice details holds only its boxes.
  const blocks=['Delivery reference','Invoice details','Transport details','Quality and rates on the invoice','Attachment'].map((title,index)=>form.indexOf('<span class="mi-num">0'+(index+1)+'</span>'+title));
  assert.ok(blocks.every((at,index)=>at>0&&(index===0||at>blocks[index-1])),'the five blocks come in order, Attachment last');
  assert.ok(form.indexOf('name="invoiceFile"')>blocks[4]&&form.indexOf('data-mi-scan>')>blocks[4]&&form.indexOf('data-mi-camera')>blocks[4],'upload, scan and camera are inside Attachment');
  assert.doesNotMatch(form.slice(blocks[1],blocks[2]),/mi-attach|invoiceFile/);
  assert.doesNotMatch(form,/Material received|Scheduled Quantity|name="litres"|Diesel Qty/,'the quantity is the dispatched quantity of the schedule, not typed');
  assert.ok(form.indexOf('Purchase Order No.')<form.indexOf('Material Name')&&form.indexOf('Material Name')<form.indexOf('Invoice details'),'Material Name sits in Delivery reference after the PO number');
  assert.deepEqual(await (await get('/entries/material-in/schedules.json?'+new URLSearchParams({site:'Sasti OC',day}))).json().then(rows=>rows.map(row=>row.id)),[sasti.schedule.id]);
  const list=await (await get('/entries/material-in/schedules.json?'+new URLSearchParams({site,day}))).json();
  assert.deepEqual(new Set(list.map(row=>row.id)),new Set([jay.schedule.id,dudh.schedule.id]));
  assert.equal(list.find(row=>row.id===jay.schedule.id).litres,500,'the diesel quantity the form fetches');
  const write=(id,data)=>fetch(origin+'/entries/record/'+id,{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},
    body:JSON.stringify({actor:'Jayant-'+keeper,type:'E18',action:'Submit',day,rev:0,data})});
  assert.equal((await write(randomUUID(),{receivingSite:site,litres:10})).status,422,'no Delivery \/ Diversion Schedule, no Material In');
  assert.equal((await write(randomUUID(),{ds:sasti.schedule.id,receivingSite:site,litres:10})).status,422,'a schedule delivering to another site is rejected');
  const id=randomUUID(), saved=await write(id,{ds:dudh.schedule.id,receivingSite:site,invoiceNo:'INV-88',vehicleNo:'mh 34 bz 5172'});
  assert.equal(saved.status,200);
  const doc=store.list('Dudhichua OC').find(row=>row.id===id);
  assert.deepEqual([doc.site,doc.status,doc.result.scheduled,doc.result.difference,doc.result.vehicle],['Dudhichua OC','Posted',750,undefined,'MH34BZ5172']);
  // Saving moved this session to the schedule's site.
  const moved=saved.headers.get('set-cookie')?.split(';')[0]??cookie;
  const view=await (await fetch(origin+'/entries/record/'+id,{headers:{Cookie:moved}})).text();
  for (const text of ['Material In No.','Delivery \/ Diversion Schedule No.','INV-88','MH34BZ5172','Dispatched Quantity (L)','Material Name']) assert.ok(view.includes(text),text);
  // On screen the number shows once, in its own block; the top right carries who made the entry and when.
  // (The Linked documents strip and the Document Reference table list it again among its chain.)
  const screen=view.slice(view.indexOf('class="bar"')).split(/<nav class="doc-chain"|<section class="doc-references"/)[0];
  assert.doesNotMatch(view,/class="doc-chain"/,'no Linked documents strip: the Document Reference at the bottom shows the flow');
  assert.match(view,/<h2>Document Reference<\/h2>[\s\S]*Delivery \/ Diversion Schedule[\s\S]*\(this document\)/,'the record ends with its chain');
  assert.equal(screen.split(doc.number).length-1,0,'below the heading the number is not repeated: it is in the top-right strip');
  assert.match(view,/<div class="bar"><strong><span class="status-pill posted">Posted<\/span><\/strong>/);
  assert.doesNotMatch(view,/mi-created/,'who made it and when are in the top-right strip only');
  assert.doesNotMatch(view,/Material received|Difference from schedule|Diesel Qty/);
  // The GRN's Material In No. list: this site's Material In numbers that no GRN has received yet.
  const numbers=path=>fetch(origin+'/entries/material-in/numbers.json?'+new URLSearchParams(path),{headers:{Cookie:moved}}).then(response=>response.json());
  assert.deepEqual((await numbers({site})).map(row=>[row.number,row.vehicle]),[[doc.number,'MH34BZ5172']]);
  // The GRN takes the purchase order and the gate details from the chosen Material In.
  const [fetched]=await numbers({site});
  assert.deepEqual([fetched.orderId,fetched.order,fetched.party,fetched.freightType,fetched.invoiceNo,fetched.invoiceLitres],[dudh.order.id,dudh.order.number,review.supplier,'To Pay (Outsourced)','INV-88',750]);
  assert.equal(fetched.landedRate,orderLandedRate(dudh.order),'the Diesel Rate the GRN takes is the Landed Rate of the purchase order');
  assert.equal(fetched.transporter,review.transporter,'the transporter comes from the purchase order');
  // The GRN shows the Material In's invoice under its Invoice box; the GRN save attaches it when no new file is chosen.
  const withInvoice=materialInNumbers(account('Dudhichua OC','Site Store'),store.list('Dudhichua OC').map(row=>row.number===doc.number?{...row,data:{...row.data,invoiceFile:[{id:'f-inv',name:'invoice.pdf',type:'application/pdf'}]}}:row),{site})[0];
  assert.deepEqual(withInvoice.invoiceFiles,[{id:'f-inv',name:'invoice.pdf'}]);
  assert.deepEqual(fetched.invoiceFiles,[],'no invoice on the Material In: nothing to show');
  const typed=materialInNumbers(account('Dudhichua OC','Site Store'),store.list('Dudhichua OC').map(row=>row.number===doc.number?{...row,data:{...row.data,transporter:'Ashok Roadways'}}:row),{site})[0];
  assert.equal(typed.transporter,review.transporter,'a name typed at the gate does not hide the PO\'s transporter');
  assert.ok(fetched.landedRate>0);
  assert.deepEqual([orderLandedRate({data:{rateAfter:107.95274}}),orderLandedRate({result:{landedRate:132.9999}}),orderLandedRate({result:{rate:92500}}),orderLandedRate({})],[107.95274,132.9999,92.5,'']);
  assert.deepEqual(await numbers({site:'Sasti OC'}),[]);
  const everything=[...store.list('Dudhichua OC'),{id:'g1',type:'E7',site:'Dudhichua OC',status:'Posted',data:{materialIn:doc.number}}];
  const receiver=account('Dudhichua OC','Site Store');
  assert.deepEqual(materialInNumbers(receiver,everything,{site}),[],'a Material In already on a GRN is not offered again');
  assert.equal(materialInNumbers(receiver,everything,{site,recordId:'g1'}).length,1,'the GRN that holds it still sees it');
  const register=await (await fetch(origin+'/entries/type/E18',{headers:{Cookie:moved}})).text();
  assert.ok(register.includes(doc.number));
});

// A one-page PDF in the plain form a supplier's billing system prints: each piece of text placed at its own spot.
const samplePdf=lines=>Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length 0 >>\nstream\n'+lines.map(([x,y,text])=>`/F1 8 Tf BT ${x} ${y} Td <${Buffer.from(text,'latin1').toString('hex')}>Tj ET`).join('\n')+'\nendstream\nendobj\n%%EOF','latin1');
const invoicePage=[[447,800,'Invoice No:184756'],[246,790,'SAMPLE ENERGY LIMITED'],[30,700,'Description of goods : Automotive Diesel Fuel BS VI'],[330,700,'Date of Invoice'],[450,700,': 26.11.2026'],
  [330,690,'Date & Time of removal of goods : 26.11.2026 07:44:16'],[330,680,'DCPI No'],[450,680,': 606189756'],[30,660,'CALIBER MINING AND LOGISTICS LIMITED'],
  [30,640,"Transporter's Name"],[110,640,': EXMI'],[330,640,'Motor Vehicle Registration No  : MH34BZ4428'],[330,650,'LR / RR / BL NO & Date   : 00223000210'],
  [30,600,'1'],[60,600,'195455903'],[120,600,'Automotive Diesel Fuel BS VI'],[300,600,'OWN_B21'],[350,600,'BULK'],[400,600,'40.000'],[450,600,'112927.75'],[520,600,'4,517,110.00'],
  [120,580,'Basic Excise Duty'],[450,580,'1.800Rs/L'],[520,580,'72,000.00'],[120,570,'Addl.Duty of Excise (R&I Cess)'],[450,570,'2.000Rs/L'],[520,570,'80,000.00'],
  [120,560,'Special Add Duty'],[450,560,'0.000Rs/L'],[520,560,'0.00'],[120,550,'AID Cess'],[450,550,'4.00Rs/L'],[520,550,'160,000.00'],[120,540,'IN A/R CST'],[450,540,'14.900%'],[520,540,'719,537.00'],
  [120,520,'Total Value of Goods:'],[520,520,'5,548,647.00'],[30,480,'Seal No : NG00421X2,NG00425X8'],[30,470,'Shipment Number : 20375228'],[250,470,'Control Serial No : 0000105757'],
  [30,460,'Density@15c : 831.50'],[150,460,'Loading Temperature : 26.89'],[30,300,'Driver Name: TEST DRIVER'],[30,290,'License no.:XX0020150000000'],[200,290,"Receiver's Signature"]];

test('an invoice PDF is read for the details a Material In holds; a photo or an unreadable file gives none',async()=>{
  const { pdfLines, invoiceDetails, readInvoiceFile } = await import('./invoice-pdf.mjs');
  const lines=pdfLines(samplePdf(invoicePage));
  assert.ok(lines.includes('Date & Time of removal of goods : 26.11.2026 07:44:16'));
  assert.deepEqual(invoiceDetails(lines),{supplierName:'SAMPLE ENERGY LIMITED',invoiceNo:'184756',invoiceDate:'2026-11-26',dispatchAt:'26-11-2026 07:44',dcpiNo:'606189756',deliveryNo:'195455903',
    invoiceKl:40,invoiceAmount:5548647,vehicleNo:'MH34BZ4428',transporter:'EXMI',lrNo:'00223000210',shipmentNo:'20375228',sealNos:'NG00421X2,NG00425X8',driverName:'TEST DRIVER',
    driverLicence:'XX0020150000000',loadingDensity:831.5,loadingTemperature:26.89,rateBasic:112.92775,rateExcise:1.8,rateAddlExcise:2,rateSpecial:0,rateAid:4,rateCstPercent:14.9,rateCst:17.98843});
  assert.equal(readInvoiceFile(samplePdf(invoicePage)).read,true);
  assert.deepEqual(readInvoiceFile(Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3])),{read:false,reason:'photo'});
  assert.deepEqual(readInvoiceFile(samplePdf([[10,10,'Nothing of use here']])),{read:false,reason:'unreadable'});
});

test('a new Material In starts with upload, scan or manual entry, matches the schedule by vehicle and keeps the invoice details',async t=>{
  const { materialInMatches, orderRates } = await import('./material-in-schedules.mjs');
  const { detailPage } = await import('./entry-page.mjs');
  const db=openDieselDatabase(':memory:'), store=createEntryStore(db); t.after(()=>db.close());
  const {jay,dudh}=seed(store), actor={...account('Jayant','Site Store'),businessDay:day};
  const rows=[...store.list('Jayant'),...store.list('Dudhichua OC'),...store.list('Sasti')];
  assert.deepEqual(materialInMatches(actor,rows,{vehicle:'mh 34 bz-5172',day}).map(row=>[row.id,row.receivingSite]),[[dudh.schedule.id,site]],'the vehicle on the invoice finds its schedule and site');
  assert.equal(materialInMatches(actor,rows,{vehicle:'MH34BZ4428',day}).length,2,'a vehicle with schedules at two sites is left for the person to pick');
  assert.deepEqual(materialInMatches(actor,rows,{vehicle:'GJ39TA0550',day}),[]);assert.deepEqual(materialInMatches(actor,rows,{vehicle:'',day}),[]);
  assert.deepEqual(orderRates({data:{rateBreakup:JSON.stringify([{label:'Basic rate',rate:113},{label:'Less: Discount on Basic price',rate:1},{label:'Excise duty',rate:1.8},{label:'AID',rate:4},{label:'CST',rate:17.9}])}}),
    {rateBasic:112,rateExcise:1.8,rateAddlExcise:0,rateSpecial:0,rateAid:4,rateCst:17.9});
  assert.equal(orderRates({data:{}}),null,'an order without a saved breakup has nothing to compare');
  const fresh=detailPage(actor,store.fresh('E18',actor),rows,[],null,store.definition('E18','Jayant'));
  assert.match(fresh,/data-mi-stage="start"/);
  for(const part of ['data-mi-start-upload','data-mi-start-camera','capture="environment"','data-mi-start-manual','Upload invoice','Scan live','(Mobile scanning)','Enter manually','name="sealNos"','name="driverLicence"','name="rateCst"','data-mi-po="rateBasic"'])assert.ok(fresh.includes(part),part);
  const saved=store.write(randomUUID(),actor,{type:'E18',action:'Submit',day,rev:0,data:{ds:jay.schedule.id,receivingSite:site,invoiceNo:'184756',supplierName:'SAMPLE ENERGY LIMITED',dcpiNo:'606189756',invoiceQty:40000,
    sealNos:'NG00421X2,NG00425X8',driverName:'TEST DRIVER',loadingDensity:831.5,rateBasic:112.92775,rateSpecial:0,rateCst:17.98843}});
  assert.deepEqual([saved.data.dcpiNo,saved.data.invoiceQty,saved.data.rateSpecial,saved.data.rateCst],['606189756',40000,0,17.98843]);
  const view=detailPage(actor,saved,rows,[],null,store.definition('E18','Jayant'));
  for(const part of ['Quality and rates on the invoice','SAMPLE ENERGY LIMITED','NG00421X2,NG00425X8','TEST DRIVER'])assert.ok(view.includes(part),part);
  assert.doesNotMatch(detailPage(actor,{...saved,status:'Draft'},rows,[],null,store.definition('E18','Jayant')),/data-mi-stage="start"/,'a saved entry opens on its form');
  assert.ok(dudh.schedule.id);
  // The invoice quantity is in litres everywhere; one saved earlier in kilolitres opens in litres.
  assert.match(view,/Invoice Quantity \(L\)/); assert.doesNotMatch(view,/\(KL\)/);
  const older=detailPage(actor,{...saved,status:'Draft',data:{...saved.data,invoiceQty:undefined,invoiceKl:35}},rows,[],null,store.definition('E18','Jayant'));
  assert.match(older,/name="invoiceQty" type="number"[^>]*value="35000"/);
  assert.throws(()=>store.write(randomUUID(),actor,{type:'E18',action:'Submit',day,rev:0,data:{ds:jay.schedule.id,receivingSite:site,invoiceQty:35000000}}),/Invoice Quantity is in litres and 3,50,00,000 L is more than a tanker carries/);
});

test('the built-in reader comes first; Gemini is asked only for what it cannot read, and only sound values are kept',async t=>{
  const { default: express } = await import('express');
  const { createEntriesRouter } = await import('./routes.mjs');
  const { createInvoiceAi, soundDetails, invoiceKind } = await import('./invoice-ai.mjs');
  assert.deepEqual([invoiceKind(Buffer.from('%PDF-1.4')),invoiceKind(Buffer.from([0xff,0xd8,0xff])),invoiceKind(Buffer.from([0x89,0x50,0x4e,0x47])),invoiceKind(Buffer.from('hello'))],['application/pdf','image/jpeg','image/png',null]);
  assert.deepEqual(soundDetails({invoiceNo:' 184756 ',invoiceDate:'2026-11-26',vehicleNo:'gj 39 ta-0550',invoiceAmount:5548647,invoiceKl:40,rateBasic:112.927754,transporter:'null',driverName:null,loadingDensity:5,rateAid:'4'},'2026-12-02'),
    {invoiceNo:'184756',invoiceDate:'2026-11-26',vehicleNo:'GJ39TA0550',invoiceAmount:5548647,invoiceKl:40,rateBasic:112.92775});
  assert.deepEqual(soundDetails({invoiceDate:'2027-01-01',vehicleNo:'TANKER',invoiceNo:'<b>x</b>',invoiceKl:4000},'2026-12-02'),{},'a future date, a wrong vehicle pattern, markup and an impossible quantity are dropped');
  assert.equal(createInvoiceAi({key:''}).enabled,false);
  const calls=[];
  const send=async (url,options)=>{ calls.push({url,headers:options.headers,body:JSON.parse(options.body)});
    return {ok:true,json:async()=>({id:'x',steps:[{type:'model_output',content:[{type:'text',text:JSON.stringify({invoiceNo:'55001',invoiceDate:'2026-11-30',invoiceAmount:900000,vehicleNo:'MH34BZ5172',supplierName:'OTHER OIL LIMITED',driverName:null})}]}]})}; };
  const db=openDieselDatabase(':memory:'); createEntryStore(db); t.after(()=>db.close());
  const serve=async invoiceAi=>{ const app=express(); app.use((req,res,next)=>{req.dieselActor={...account('Jayant','Site Store'),businessDay:day};next();}); app.use('/entries',createEntriesRouter(db,{invoiceAi}));
    const server=app.listen(0,'127.0.0.1'); await once(server,'listening'); t.after(()=>new Promise(resolve=>server.close(resolve)));
    return async bytes=>(await fetch('http://127.0.0.1:'+server.address().port+'/entries/material-in/invoice.json',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:bytes.toString('base64')})})).json(); };
  const read=await serve(createInvoiceAi({key:'test-key',model:'test-model',send})), photo=Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3]);
  const own=await read(samplePdf(invoicePage));
  assert.deepEqual([own.read,own.by,own.details.invoiceNo,calls.length],[true,'reader','184756',0],'a readable system PDF never leaves the server');
  const seen=await read(photo);
  assert.deepEqual([seen.read,seen.by,seen.details],[true,'gemini',{invoiceNo:'55001',invoiceDate:'2026-11-30',invoiceAmount:900000,vehicleNo:'MH34BZ5172',supplierName:'OTHER OIL LIMITED'}]);
  assert.deepEqual([calls[0].url,calls[0].headers['x-goog-api-key'],calls[0].body.model,calls[0].body.store,calls[0].body.input[0].type,calls[0].body.input[0].mime_type,calls[0].body.response_format.mime_type],
    ['https://generativelanguage.googleapis.com/v1beta/interactions','test-key','test-model',false,'image','image/jpeg','application/json']);
  assert.ok(!JSON.stringify(seen).includes('test-key'),'the key is never sent back to the browser');
  const partial=await read(samplePdf([[30,700,'Invoice No:184756'],[30,690,'Date of Invoice : 26.11.2026'],[30,680,'DCPI No : 606189756']]));
  assert.deepEqual([partial.by,partial.details.invoiceNo,partial.details.vehicleNo,calls[1].body.input[0].type],['gemini','184756','MH34BZ5172','document'],'what the built-in reader found stands over the service');
  assert.deepEqual(await read(Buffer.from('not a file')),{read:false,reason:'unreadable'});
  const off=await serve(createInvoiceAi({key:'',send}));
  assert.deepEqual(await off(photo),{read:false,reason:'photo'},'without a key a photo is attached and typed by hand');
  const failing=await serve(createInvoiceAi({key:'k',send:async()=>({ok:false,json:async()=>({})})}));
  assert.deepEqual(await failing(photo),{read:false,reason:'unreadable'},'a failed call opens the form for typing');
});

test('every Freight Type box offers the purchase order three, and older values read as their new name', async () => {
  const { freightTypes, freightTypeOf, freightPaidByBuyer, freightChoices } = await import('./freight-modes.mjs');
  assert.deepEqual(freightTypes, ['FOR (Delivered)', 'To Pay (In House)', 'To Pay (Outsourced)']);
  assert.deepEqual(['FOR', 'Paid', 'To Pay', 'EX-PLANT', 'To Be Billed'].map(freightTypeOf), ['FOR (Delivered)', 'FOR (Delivered)', 'To Pay (Outsourced)', 'To Pay (Outsourced)', 'To Bill']);
  assert.deepEqual(['FOR (Delivered)', 'To Pay (In House)', 'To Pay', 'To Bill'].map(freightPaidByBuyer), [false, true, true, false]);
  assert.deepEqual(freightChoices('To Bill').at(-1), 'To Bill');
});

test('the transporter on a Material In is fetched from the purchase order, then the schedule', async () => {
  const { scheduleDetails } = await import('./material-in-schedules.mjs');
  const po = { id: 'po', type: 'E2', number: 'CMLL/POD/GPO2/26-27/00003', data: { supplier: 'NAYARA ENERGY LIMITED', transporter: 'SHREE BHAGWATI HANDLING', basis: 'To Pay (Outsourced)' } };
  const schedule = { id: 'ds', type: 'E4', site: 'Gauri', data: { po: 'po', transporter: 'OTHER CARRIER', vehicleNo: 'GJ12BY3800' }, result: {} };
  const picked = scheduleDetails(schedule, [po, schedule]);
  assert.deepEqual([picked.transporter, picked.transporterFromOrder], ['SHREE BHAGWATI HANDLING', true]);
  const noPo = scheduleDetails({ ...schedule, data: { ...schedule.data, po: 'none' } }, [schedule]);
  assert.deepEqual([noPo.transporter, noPo.transporterFromOrder], ['OTHER CARRIER', false]);
});
