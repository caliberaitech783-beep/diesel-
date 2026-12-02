import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { openDieselDatabase } from '../../data/database.mjs';
import { createLocalWorkspace } from '../local-workspace/app.mjs';
import { createEntryStore } from './entry-store.mjs';
import { businessDay } from './entry-rules.mjs';
import { review, roleKey } from './review-masters.mjs';
import { materialInSchedules, materialInSelection } from './material-in-schedules.mjs';
import { workspaceFor } from './workspace-map.mjs';

const day=businessDay(), location='CMPL Madhya Pradesh', site='Jayant OC', keeper=roleKey('Site Store');
const account=(site,role)=>({site,profile:roleKey(role),id:site+'-'+roleKey(role)});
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

test('Material In takes party, material, quantity and order from its Delivery Schedule and is recorded once',t=>{
  const db=openDieselDatabase(':memory:'), store=createEntryStore(db); t.after(()=>db.close());
  const {jay,dudh}=seed(store), actor=account('Jayant','Site Store');
  const rows=[...store.list('Jayant'),...store.list('Dudhichua OC'),...store.list('Sasti')];
  const offered=materialInSchedules(actor,rows,{site,day});
  assert.deepEqual(new Set(offered.map(row=>row.id)),new Set([jay.schedule.id,dudh.schedule.id]),'only schedules delivering to the chosen site');
  const mine=offered.find(row=>row.id===jay.schedule.id);
  assert.deepEqual([mine.litres,mine.party,mine.material,mine.vehicle,mine.transporter,mine.freightType,mine.order,mine.selectable],
    [500,review.supplier,review.item,'MH34BZ4428','SANDEEP GASOLENES','To Pay',jay.order.number,true]);
  assert.equal(materialInSelection(actor,rows,{ds:dudh.schedule.id,site,day}).site,'Dudhichua OC');
  assert.throws(()=>materialInSelection(actor,rows,{ds:jay.schedule.id,site:'Sasti OC',day}),/selected site/);
  assert.throws(()=>materialInSelection(actor,rows,{ds:jay.order.id,site,day}),/permitted site/);

  const write=data=>store.write(randomUUID(),actor,{type:'E18',action:'Submit',day,rev:0,data});
  assert.throws(()=>write({ds:jay.schedule.id,vehicleNo:'TRUCK'}),/vehicle number/);
  assert.throws(()=>write({ds:jay.schedule.id,invoiceDate:'2099-01-01'}),/invoice date cannot be after/);
  assert.throws(()=>write({ds:dudh.schedule.id}),/posted E4/,'a schedule of another site is not received here');
  const saved=write({ds:jay.schedule.id,receivingSite:site,invoiceNo:'INV-1',invoiceDate:day,invoiceAmount:51000,freightType:'To Pay',transporter:'SANDEEP GASOLENES',lrNo:'LR-9',lrDate:day});
  assert.equal(saved.status,'Posted');
  assert.match(saved.number,/^CMLL\/MTI\/JOC\/\d{2}-\d{2}\/00001$/);
  assert.deepEqual(saved.result,{litres:500,site,schedule:jay.schedule.number,scheduled:500,order:jay.order.number,orderId:jay.order.id,
    party:review.supplier,material:review.item,vehicle:'MH34BZ4428',approvals:[]});
  assert.throws(()=>write({ds:jay.schedule.id}),/already recorded/);
  const after=materialInSchedules(actor,store.list('Jayant'),{site,day}).find(row=>row.id===jay.schedule.id);
  assert.deepEqual([after.selectable,after.reason],[false,'Material In is already recorded for this Delivery Schedule.']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM entry_review_moves WHERE doc=?').get(saved.id).n,0,'Material In books no stock');
});

test('a GRN picks its Material In No. from the chosen site, once, and is numbered like the purchase order',async t=>{
  const { grnFields, grnHeading } = await import('./grn-fields.mjs');
  const db=openDieselDatabase(':memory:'), store=createEntryStore(db); t.after(()=>db.close());
  const {jay}=seed(store), actor={...account('Jayant','Site Store'),businessDay:day};
  const materialIn=store.write(randomUUID(),actor,{type:'E18',action:'Submit',day,rev:0,data:{ds:jay.schedule.id,receivingSite:site,invoiceNo:'INV-1'}});
  const fresh=store.fresh('E7',actor), form=grnFields(actor,fresh,store.definition('E7','Jayant'),store.list('Jayant'));
  assert.match(form,new RegExp('<option value="'+materialIn.id+'" data-site="Jayant OC">'+materialIn.number.replace(/\//g,'\\/')+' · '));
  const file=name=>[{name,base64:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')}];
  const grn={location:site,materialIn:materialIn.id,docType:'Purchase',supplier:'SANDEEP GASOLENES',transporter:'SANDEEP GASOLENES',vehicleNo:'MH34BZ4428',
    materials:JSON.stringify([{material:review.item,invoiceQty:500,receivedQty:500,rate:92.5}]),storage:JSON.stringify([{storage:'JCS 1',litres:500}]),unloadingSlip:file('slip.pdf'),invoiceFile:file('invoice.pdf')};
  const save=data=>store.write(randomUUID(),actor,{type:'E7',action:'Submit',day,rev:0,data});
  assert.throws(()=>save({...grn,location:'Dudhichua OC'}),/Material In No\. of the selected site/);
  const saved=save(grn);
  assert.match(saved.number,/^CMLL\/GRN\/JOC\/\d{2}-\d{2}\/00001$/,'the same scheme as CMLL/POD/JOC/<year>/<sequence>');
  assert.match(jay.order.number,/^CMLL\/POD\/JOC\/\d{2}-\d{2}\/\d{5}$/);
  assert.throws(()=>save(grn),/already recorded for this Material In No\./);
  assert.doesNotMatch(grnFields(actor,store.fresh('E7',actor),store.definition('E7','Jayant'),store.list('Jayant')),new RegExp(materialIn.id),'a received Material In is not offered again');
  assert.match(grnHeading(saved),new RegExp('<strong>'+saved.number.replace(/\//g,'\\/')+'</strong>'));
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
  for (const text of ['<h1>Material In/Gate Entry</h1>','Delivery reference','Invoice details','Transport details','Dispatched Quantity (L)','data-mi="material"','data-mi-open>Next →','Delivery Schedule Selection',
    'name="ds" value=""','name="invoiceFile"','Scan QR Code','material-in-form.js','material-in.css','value="Submit">Save<']) assert.ok(form.includes(text),text);
  assert.match(form,/<span>Site <b class="req"/);
  assert.match(form,/<select id="mi-location" name="receivingSite" data-mi-location data-required="true"><option value="">Select site<\/option>/);
  for (const name of ['Jayant OC','Sasti OC','Majri OC','Dhoptala OC (2nd)','Gauri Pauni OC (2nd)','Lalpeth OC','Dudhichua OC','Dudhichua East OC']) assert.ok(form.includes('<option value="'+name+'">'),name+' is offered');
  assert.doesNotMatch(form,/<option value="CMPL|name="location"|<option value="[^"]+" selected>[^<]*OC/,'sites, not locations, and none chosen on a new entry');
  assert.doesNotMatch(form,/value="Save draft"/);
  // One page: four and five boxes to a row under a single heading, with no helper lines repeated under the dates.
  for (const text of ['material-in-workspace','order-grid mi-four','order-grid mi-five','class="mi-attach"']) assert.ok(form.includes(text),text);
  assert.equal(form.split('Type the date as DD-MM-YYYY').length-1,0);
  assert.doesNotMatch(form,/Material received|Scheduled Quantity|name="litres"|Diesel Qty/,'the quantity is the dispatched quantity of the schedule, not typed');
  assert.ok(form.indexOf('Purchase Order No.')<form.indexOf('Material Name')&&form.indexOf('Material Name')<form.indexOf('Invoice details'),'Material Name sits in Delivery reference after the PO number');
  assert.deepEqual(await (await get('/entries/material-in/schedules.json?'+new URLSearchParams({site:'Sasti OC',day}))).json().then(rows=>rows.map(row=>row.id)),[sasti.schedule.id]);
  const list=await (await get('/entries/material-in/schedules.json?'+new URLSearchParams({site,day}))).json();
  assert.deepEqual(new Set(list.map(row=>row.id)),new Set([jay.schedule.id,dudh.schedule.id]));
  assert.equal(list.find(row=>row.id===jay.schedule.id).litres,500,'the diesel quantity the form fetches');
  const write=(id,data)=>fetch(origin+'/entries/record/'+id,{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},
    body:JSON.stringify({actor:'Jayant-'+keeper,type:'E18',action:'Submit',day,rev:0,data})});
  assert.equal((await write(randomUUID(),{receivingSite:site,litres:10})).status,422,'no Delivery Schedule, no Material In');
  assert.equal((await write(randomUUID(),{ds:sasti.schedule.id,receivingSite:site,litres:10})).status,422,'a schedule delivering to another site is rejected');
  const id=randomUUID(), saved=await write(id,{ds:dudh.schedule.id,receivingSite:site,invoiceNo:'INV-88',vehicleNo:'mh 34 bz 5172'});
  assert.equal(saved.status,200);
  const doc=store.list('Dudhichua OC').find(row=>row.id===id);
  assert.deepEqual([doc.site,doc.status,doc.result.scheduled,doc.result.difference,doc.result.vehicle],['Dudhichua OC','Posted',750,undefined,'MH34BZ5172']);
  // Saving moved this session to the schedule's site.
  const moved=saved.headers.get('set-cookie')?.split(';')[0]??cookie;
  const view=await (await fetch(origin+'/entries/record/'+id,{headers:{Cookie:moved}})).text();
  for (const text of ['Material In No.','Delivery Schedule No.','INV-88','MH34BZ5172','Dispatched Quantity (L)','Material Name']) assert.ok(view.includes(text),text);
  // On screen the number shows once, in its own block; the top right carries who made the entry and when.
  const screen=view.slice(view.indexOf('class="bar"'));
  assert.equal(screen.split(doc.number).length-1,1,'the number shows in one place');
  assert.match(view,/<div class="bar"><strong>Posted<\/strong>/);
  assert.match(view,/<span class="ds-number-inline mi-created">(Created by [^<]+ · )?\d{2} \w{3} \d{4}, \d{2}:\d{2} [ap]m<\/span>/);
  assert.doesNotMatch(view,/Material received|Difference from schedule|Diesel Qty/);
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
  for(const part of ['data-mi-start-upload','data-mi-start-camera','capture="environment"','data-mi-start-manual','Upload invoice','Scan live','Enter manually','name="sealNos"','name="driverLicence"','name="rateCst"','data-mi-po="rateBasic"'])assert.ok(fresh.includes(part),part);
  const saved=store.write(randomUUID(),actor,{type:'E18',action:'Submit',day,rev:0,data:{ds:jay.schedule.id,receivingSite:site,invoiceNo:'184756',supplierName:'SAMPLE ENERGY LIMITED',dcpiNo:'606189756',invoiceKl:40,
    sealNos:'NG00421X2,NG00425X8',driverName:'TEST DRIVER',loadingDensity:831.5,rateBasic:112.92775,rateSpecial:0,rateCst:17.98843}});
  assert.deepEqual([saved.data.dcpiNo,saved.data.invoiceKl,saved.data.rateSpecial,saved.data.rateCst],['606189756',40,0,17.98843]);
  const view=detailPage(actor,saved,rows,[],null,store.definition('E18','Jayant'));
  for(const part of ['Quality and rates on the invoice','SAMPLE ENERGY LIMITED','NG00421X2,NG00425X8','TEST DRIVER'])assert.ok(view.includes(part),part);
  assert.doesNotMatch(detailPage(actor,{...saved,status:'Draft'},rows,[],null,store.definition('E18','Jayant')),/data-mi-stage="start"/,'a saved entry opens on its form');
  assert.ok(dudh.schedule.id);
});
