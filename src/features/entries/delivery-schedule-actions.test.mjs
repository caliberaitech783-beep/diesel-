import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { roleKey, review } from './review-masters.mjs';
import { openDieselDatabase } from '../../data/database.mjs';
import { createLocalWorkspace } from '../local-workspace/app.mjs';
import { createEntryStore } from './entry-store.mjs';
import { businessDay } from './entry-rules.mjs';

const location='CMPL Madhya Pradesh', day=businessDay(), buyer=roleKey('Procurement Executive');

test('a Delivery \/ Diversion Schedule clicked in its records list is edited or deleted from the end of its row or the foot of the schedule',async t=>{
  const db=openDieselDatabase(':memory:'), store=createEntryStore(db);
  const account=(site,role)=>({site,profile:roleKey(role),id:site+'-'+roleKey(role)});
  const indent=store.write(randomUUID(),account('Jayant','Site In-charge'),{type:'E1',action:'Save indent',day,rev:0,data:{litres:500,requiredBy:0,reason:review.reasons[0]}});
  store.approveIndent(indent.id,{sanctioned:500,by:'Approver'});
  let order=store.write(randomUUID(),account('Jayant','Procurement Executive'),{type:'E2',action:'Submit',day,rev:0,
    data:{indent:indent.id,type:'Bulk',supplier:review.supplier,depot:review.depot,basis:'Delivered',kl:0.5,terms:'Credit'}});
  while(order.status==='Awaiting approval') order=store.write(order.id,account('Jayant',order.result.approvals[order.stage]),{action:'Approve',rev:order.rev});
  const server=createLocalWorkspace(db).listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  const signIn=await fetch(origin+'/workspace/role',{method:'POST',redirect:'manual',headers:{Origin:origin},
    body:new URLSearchParams({role:buyer,site:'Jayant',returnTo:'/entries/new/E4'})});
  const cookie=signIn.headers.get('set-cookie').split(';')[0], me='Jayant-'+buyer;
  const post=(path,body)=>fetch(origin+path,{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const save=(id,litres,rev=0)=>post('/entries/record/'+id,{actor:me,type:'E4',action:'Submit',day,rev,data:{po:order.id,location,litres,
    deliveryDate:day,deliveryLocation:'Jayant OC',item:review.item,vehicleNo:'MH34BZ4428',transporter:'SANDEEP GASOLENES'}});
  const first=randomUUID(), second=randomUUID();
  assert.equal((await save(first,200)).status,200);
  assert.equal((await save(second,300)).status,200);
  assert.match(store.read(second,'Jayant').number,/\/00003$/);

  // Edit and Delete sit at the end of each row of the records list; the row itself still opens the schedule.
  const list=await (await fetch(origin+'/entries/type/E4',{headers:{Cookie:cookie}})).text();
  assert.match(list,/<th>Status<\/th><th class="row-actions-head">Actions<\/th><\/tr>/);
  assert.match(list,new RegExp('<tr data-record="'+second+'" data-kind="E4" data-number="[^"]*00003">[\\s\\S]*?<td class="row-actions"><button type="button" class="row-action" data-schedule-edit>Edit</button><button type="button" class="row-action danger" data-schedule-delete>Delete</button></td></tr>'));
  assert.match(list,/<dialog class="ds-actions" id="schedule-actions"/); assert.match(list,/data-schedule-delete-yes>Yes</);
  assert.match(list,/delivery-schedule-actions\.js/);
  const orders=await (await fetch(origin+'/entries/type/E2',{headers:{Cookie:cookie}})).text();
  // Other registers have Edit and Delete links that open the document, not the schedule's window.
  assert.doesNotMatch(orders,/id="schedule-actions"|data-schedule-edit/);
  assert.match(orders,/#edit">Edit<\/a>/);
  // A saved schedule carries the same two buttons at its foot.
  const saved=await (await fetch(origin+'/entries/record/'+second,{headers:{Cookie:cookie}})).text();
  assert.match(saved,new RegExp('<div class="actions ds-record-actions" data-record="'+second+'" data-number="[^"]*00003"><button type="button" class="row-action" data-schedule-edit>Edit</button>'));
  assert.match(saved,/id="schedule-actions"/);

  // Edit reopens the saved schedule; it keeps its number and posts again on save.
  assert.equal((await post('/entries/delivery-schedule/'+second+'/edit',{actor:'someone-else'})).status,403);
  const edit=await post('/entries/delivery-schedule/'+second+'/edit',{actor:me});
  assert.equal(edit.status,200,await edit.clone().text());
  assert.equal((await edit.json()).url,'/entries/record/'+second);
  const open=store.read(second,'Jayant');
  assert.equal(open.status,'Draft');
  const editing=await (await fetch(origin+'/entries/record/'+second,{headers:{Cookie:cookie}})).text();
  assert.match(editing,/name="litres"/); assert.doesNotMatch(editing,/ds-record-actions/);
  const again=await save(second,250,open.rev);
  assert.equal(again.status,200,await again.clone().text());
  const changed=store.read(second,'Jayant');
  assert.equal(changed.status,'Posted'); assert.equal(changed.data.litres,250); assert.equal(changed.number,open.number);
  assert.equal(changed.result.balance,50);

  // A schedule a Material In uses is neither edited nor deleted, and the reason names that entry.
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('gate',JSON.stringify({id:'gate',type:'E18',site:'Jayant',status:'Posted',number:'CMLL/MTI/JOC/26-27/00001',day,rev:1,data:{ds:first},result:{}}));
  for (const step of ['edit','delete']) {
    const refused=await post('/entries/delivery-schedule/'+first+'/'+step,{actor:me});
    assert.equal(refused.status,422);
    assert.match((await refused.json()).error,/because the Material In\/Gate Entry CMLL\/MTI\/JOC\/26-27\/00001 was made from it/);
  }
  db.prepare('DELETE FROM entry_review_docs WHERE id=?').run('gate');

  // Only the person who made it, or a Diesel administrator, deletes it.
  assert.throws(()=>store.remove(second,{...account('Jayant','Site Store'),id:'another'}),/only the person who made it, or a Diesel administrator, can do that/);
  assert.throws(()=>store.remove(order.id,account('Jayant','Procurement Executive')),/was not deleted because the Delivery \/ Diversion Schedule .* was made from it/);

  // Delete removes the schedule and its history, frees the purchase order quantity, and never gives the number out again.
  const gone=await post('/entries/delivery-schedule/'+second+'/delete',{actor:me});
  assert.equal(gone.status,200,await gone.clone().text());
  assert.equal((await gone.json()).url,'/entries/type/E4');
  assert.throws(()=>store.read(second,'Jayant'));
  assert.equal(store.history(second).length,0);
  assert.equal((await post('/entries/delivery-schedule/'+second+'/delete',{actor:me})).status,404);
  const third=randomUUID();
  assert.equal((await save(third,300)).status,200,'the freed 300 L can be scheduled again');
  assert.equal(store.read(third,'Jayant').number.slice(-5),String(Number(changed.number.slice(-5))+1).padStart(5,'0'),'the deleted number is never given out again');
  // A Diesel administrator deletes a schedule made by someone else; an earlier number is not given out again.
  store.remove(first,{...account('Jayant','Site Store'),id:'admin'},{admin:true});
  const fourth=randomUUID();
  assert.equal((await save(fourth,200)).status,200);
  assert.match(store.read(fourth,'Jayant').number,/\/00005$/);
});
