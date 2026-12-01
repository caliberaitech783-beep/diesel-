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
  assert.deepEqual(receive.modules.map(module=>module.name),['Material In/Gate Entry','Goods receipt note']);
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
