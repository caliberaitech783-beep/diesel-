import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { createEntriesRouter } from './routes.mjs';
import { businessDay } from './entry-rules.mjs';
import { roleKey } from './review-masters.mjs';
import { billAmounts, passAmounts } from './purchase-bill-masters.mjs';

const day=businessDay(), accounts={site:'Jayant',profile:roleKey('Accounts Executive'),id:'Jayant-'+roleKey('Accounts Executive'),requestedBy:'Rahul Patil'};
const pdf=Buffer.from('%PDF-1.4\n%test\n').toString('base64');

test('the bill and pass arithmetic follows the template',()=>{
  const lines=[{chq:40000,rec:39956,rate:107.95274}];
  const bill=billAmounts(lines,{bed:7.8,vat:14.9});
  assert.deepEqual(bill,{qty:40000,base:4318109.6,bed:312000,vat:689886,auto:0.4,round:0.4,pb:5319996});
  assert.equal(billAmounts(lines,{bed:7.8,vat:14.9,roundOff:'-0.6'}).pb,5319995,'a round off typed over the worked one is used');
  assert.deepEqual(passAmounts(bill,{tdsPercent:0.1,surPercent:10,cessPercent:4}),{pass:5319996,base:4318109.6,tds:4318,sur:432,cess:190,net:5315056});
});

test('Supplier bill match: Save Bill, Edit Bill and Pass Bill on the Purchase Bill & Pass form',async t=>{
  const db=openDieselDatabase(':memory:'); createEntryStore(db); t.after(()=>db.close());
  const put=doc=>db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(doc.id,JSON.stringify(doc));
  put({id:'po',type:'E2',site:'Jayant',status:'Posted',number:'CMLL/POD/JOC/26-27/00001',day,rev:1,data:{supplier:'NAYARA ENERGY LIMITED',transactionType:'Inter State',exciseRate:7.8,vatPercent:14.9},result:{}});
  const grn=(id,n,supplier='NAYARA ENERGY LIMITED')=>put({id,type:'E7',site:'Jayant',status:'Posted',number:'CMLL/GRN/JOC/26-27/0000'+n,day,rev:1,created:new Date().toISOString(),
    data:{supplier,po:'po',receivingSite:'Jayant OC',refDocNo:'60618944'+n,refDocDate:day,vehicleNo:'GJ39T8928',materials:[{material:'DIESEL (HSD BS VI)',invoiceQty:40000,receivedQty:39956,rate:107.95274}]},result:{}});
  grn('grn1',1); grn('grn2',2); grn('grn3',3,'INDIAN OIL CORPORATION LTD');
  const app=express(); app.use((req,res,next)=>{req.dieselActor={...accounts,businessDay:day};next();}); app.use('/entries',createEntriesRouter(db));
  const server=app.listen(0,'127.0.0.1'); await once(server,'listening'); t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const post=async(id,body)=>{ const r=await fetch(origin+'/entries/record/'+id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:accounts.id,...body})}); return {...await r.json(),code:r.status}; };
  const pageData=html=>JSON.parse(html.match(/<script type="application\/json" id="pb-data">([\s\S]*?)<\/script>/)[1]);
  const html=await (await fetch(origin+'/entries/new/E8')).text();
  for (const part of ['Purchase Bill','Bill Details','Material &amp; GRN','Pass','Pending Pass','Save &amp; Pass','purchase-bill.js','purchase-bill.css']) assert.ok(html.includes(part),part);
  const data=pageData(html);
  assert.deepEqual(data.pending.map(b=>[b.id,b.party,b.bill,b.po,b.bed,b.vat]).sort((a,b)=>a[0].localeCompare(b[0])),[['grn1','NAYARA ENERGY LIMITED','606189441','CMLL/POD/JOC/26-27/00001',7.8,14.9],
    ['grn2','NAYARA ENERGY LIMITED','606189442','CMLL/POD/JOC/26-27/00001',7.8,14.9],['grn3','INDIAN OIL CORPORATION LTD','606189443','CMLL/POD/JOC/26-27/00001',7.8,14.9]]);
  assert.ok(data.tds.some(row=>/194Q/.test(row.label)),'TDS natures come from the Tax Master (TDS)');
  const bill=(extra={})=>({form:'Bill & Pass',location:'Jayant OC',grn:'grn1',party:'NAYARA ENERGY LIMITED',nature:'Non-GST supplies',gstLast3:'1ZF',bed:7.8,vat:14.9,...extra});
  const id=randomUUID();
  assert.match((await post(id,{type:'E8',action:'Save bill',rev:0,day,data:bill({party:'INDIAN OIL CORPORATION LTD'})})).error,/GRN CMLL\/GRN\/JOC\/26-27\/00001 is from NAYARA ENERGY LIMITED, not INDIAN OIL CORPORATION LTD/);
  assert.match((await post(id,{type:'E8',action:'Save bill',rev:0,day,data:bill({gstLast3:'1'})})).error,/last 3 characters of the party GSTIN/);
  assert.match((await post(id,{type:'E8',action:'Save bill',rev:0,day,data:bill({gstLast3:'2ZX'})})).error,/2ZX do not match the GSTIN of NAYARA ENERGY LIMITED in the Account Master \(24AAACE0890P1ZF\)/);
  const saved=await post(id,{type:'E8',action:'Save bill',rev:0,day,data:bill()});
  assert.equal(saved.code,200,saved.error); assert.equal(saved.status,'Saved'); assert.match(saved.number,/^CMLL\/SBM\/JOC\/\d{2}-\d{2}\/00001$/);
  // The billed GRN leaves the pending list, and the saved bill waits to be passed.
  const after=pageData(await (await fetch(origin+'/entries/new/E8')).text());
  assert.deepEqual(after.pending.map(b=>b.id).sort(),['grn2','grn3']);
  assert.deepEqual(after.pendingPass.map(b=>[b.number,b.party,b.bill,b.pb]),[[saved.number,'NAYARA ENERGY LIMITED','606189441',5319996]]);
  assert.match((await post(randomUUID(),{type:'E8',action:'Save bill',rev:0,day,data:bill()})).error,/already billed in the Supplier bill match/);
  // Edit Bill reopens it with its number; saving again keeps the number.
  assert.equal((await post(id,{action:'Edit bill',rev:1})).status,'Draft');
  const again=await post(id,{type:'E8',action:'Save bill',rev:2,day,data:bill({roundOff:'-0.6',remarks:'Checked'})});
  assert.deepEqual([again.status,again.number],['Saved',saved.number]);
  // Pass Bill needs the invoice; then it is posted with its pass and voucher numbers.
  const pass={date:day,tdsNature:'Purchase of Goods > ₹50 Lakhs · Sec 194Q',tdsPercent:'0.1',surPercent:'',cessPercent:''};
  assert.match((await post(id,{action:'Pass bill',rev:3,pass,invoice:[]})).error,/Attach the invoice before passing the bill/);
  const passed=await post(id,{action:'Pass bill',rev:3,pass,invoice:[{name:'invoice.pdf',base64:pdf}]});
  assert.equal(passed.status,'Posted',passed.error);
  const record=await (await fetch(origin+'/entries/record/'+id)).text(), view=pageData(record);
  assert.deepEqual([view.doc.status,view.doc.result.pb,view.doc.result.pass.tds,view.doc.result.pass.net],['Posted',5319995,4318,5315677]);
  assert.match(view.doc.result.pass.number,/^CMLL\/PBP\/JOC\/\d{2}-\d{2}\/00001$/); assert.match(view.doc.result.pass.voucher,/^CMLL\/PBV\/JOC\/\d{2}-\d{2}\/00001$/);
  assert.equal(view.doc.bill.grn.no,'CMLL/GRN/JOC/26-27/00001','a saved bill opens with its GRN');
  assert.match((await post(id,{action:'Edit bill',rev:4})).error,/is passed, so it cannot be edited/);
  assert.equal(view.passedToday,1);
});
