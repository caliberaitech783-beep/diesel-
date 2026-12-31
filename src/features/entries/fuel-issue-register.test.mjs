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
import { fleetVehicles, findVehicle, tankCapacities } from './fuel-issue-masters.mjs';
import { readFile } from 'node:fs/promises';
import { soundCard, createStockCardAi } from './stock-card-ai.mjs';

const day=businessDay(), operator={site:'Jayant',profile:roleKey('Bowser operator'),id:'Jayant-'+roleKey('Bowser operator'),requestedBy:'Rahul Patil'};
const equipment=[{door:'V-335',reg:'MH34AB0335',category:'Dumper',currentLocation:'Jayant OC'},{door:'T-10',category:'Excavator',currentLocation:'Jayant OC'}];
const drivers=[{name:'Nijamudin Ansari',vehicle:'V 335',lastDate:'2026-12-01'},{name:'Old Driver',vehicle:'V-335',lastDate:'2026-10-01'}];

test('the Equipment Master gives each vehicle its latest driver, matched without spaces or dashes',()=>{
  const list=fleetVehicles(equipment,drivers);
  assert.deepEqual(list.map(v=>[v.no,v.drv,v.type]),[['T-10','','Excavator'],['V-335','Nijamudin Ansari','Dumper']]);
  assert.equal(findVehicle(list,'v335').no,'V-335'); assert.equal(findVehicle(list,'MH 34 AB 0335').no,'V-335'); assert.equal(findVehicle(list,'V-999'),undefined);
});

test('a stock card read by the service keeps only sound values',()=>{
  const card=soundCard({header:{location:'Jayant OC',date:'2026-12-01',shift:'evening',bowser:'B13',pumpOpening:100,pumpClosing:-5,unclear:['pumpOpening','nonsense']},
    rows:[{group:'Dumpers',time:'5:46',equipment:'V-335',hmr:17656,qty:132,operator:'<b>x</b>',unclear:['qty']},{group:'Dumpers'}]},'2026-12-02');
  assert.deepEqual([card.header.shift,card.header.pumpClosing,card.header.unclear],['Evening',null,['pumpOpening']]);
  assert.deepEqual(card.rows,[{serial:'',group:'Dumpers',time:'5:46',equipment:'V-335',operator:'',hmr:17656,kmr:null,qty:132,unclear:['qty']}]);
  assert.equal(createStockCardAi({key:''}).enabled,false);
});

test('Vehicle fuel issue opens the Diesel Issue Register and saves against the masters and the stock',async t=>{
  const db=openDieselDatabase(':memory:'); const store=createEntryStore(db); t.after(()=>db.close());
  // A posted GRN puts 1,000 L into bowser B13 at Jayant OC.
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('grn',JSON.stringify({id:'grn',type:'E7',site:'Jayant',status:'Posted',number:'CMLL/GRN/JOC/26-27/00001',day,created:new Date(Date.parse(day)-3600e3).toISOString(),rev:1,
    data:{receivingSite:'Jayant OC',storage:[{storage:'B13',litres:1000}]},result:{landedRate:95}}));
  const send=async()=>({ok:true,json:async()=>({output_text:JSON.stringify({header:{location:'Jayant OC',date:day,shift:'Evening',bowser:'B13'},rows:[{group:'Dumpers',time:'06:10',equipment:'V-335',hmr:1060,qty:50},{group:'Excavator',time:'06:20',equipment:'T-10',hmr:510,qty:60}]})})});
  let as=operator; const app=express(); app.use((req,res,next)=>{req.dieselActor={...as,businessDay:day};next();});
  app.use('/entries',createEntriesRouter(db,{readFleet:async()=>({equipment,drivers}),stockCardAi:createStockCardAi({key:'k',send})}));
  const server=app.listen(0,'127.0.0.1'); await once(server,'listening'); t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const post=async(path,body)=>{ const response=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); return {...await response.json(),code:response.status}; };
  const page=await fetch(origin+'/entries/new/E11'), html=await page.text();
  assert.equal(page.status,200);
  for (const part of ['Diesel Issue Register','Diesel Issue Entry','Entries This Shift','Save &amp; New','fuel-issue-register.js','fuel-issue.css']) assert.ok(html.includes(part),part);
  assert.match(html,/<div class="fir manual" id="fir"/,'the page opens on Manual Entry');
  // Scan & Review and Manual Entry are both open; the page opens on Manual Entry.
  assert.match(html,/<div class="pages" id="pages"[^>]*><button type="button" role="tab" data-p="scan" aria-selected="false"[^>]*>📷 Scan &amp; Review<\/button><button[^>]*class="on" data-p="manual"/);
  assert.doesNotMatch(html,/data-p="scan" disabled|locked for now/,'the Scan tab is not locked');
  assert.match(page.headers.get('content-security-policy'),/img-src 'self' blob:/);
  const data=JSON.parse(html.match(/<script type="application\/json" id="fir-data">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(data.vehicles.map(v=>v.no),['T-10','V-335']);
  assert.equal(data.storages['Jayant OC'].find(s=>s.code==='B13').stock,1000);
  assert.deepEqual(data.storages['Jayant OC'].find(s=>s.code==='B13').lots,[{ref:'CMLL/GRN/JOC/26-27/00001',qty:1000,rate:95}],'the page prices an issue from the GRN lots, oldest first');
  assert.match(html,/id="m_rate"[\s\S]*id="m_amt"[\s\S]*id="m_rm"/,'Rate and Amount come after Diesel Quantity, then Remark');
  assert.match(html,/<th class="n">Qty \(L\)<\/th><th class="n">Rate \(₹\/L\)<\/th><th class="n">Amount \(₹\)<\/th><th>Remark<\/th>/);
  const manual=extra=>post('/entries/record/'+randomUUID(),{actor:operator.id,type:'E11',action:'Submit',rev:0,day,
    data:{source:'Manual Entry',location:'Jayant OC',shift:'Morning',vehicle:'v 335',driver:'Nijamudin Ansari',hmr:1000,storage:'B13',litres:100,time:'06:00',...extra}});
  const first=await manual();
  assert.equal(first.code,200,first.error);
  assert.match(first.number,/VFI/); assert.deepEqual([first.entry.veh,first.entry.qty,first.entry.store,first.entry.rate,first.entry.amount],['V-335',100,'B13',95,9500]);
  // Posting the issue posts its Consumption voucher: CONSUMPTION DIESEL Dr, INVENTORY DIESEL Cr, for the FIFO value.
  const issued=JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(first.url.split('/').pop()).document);
  assert.match(issued.result.voucher?.number ?? '',/./,'the issue keeps its voucher number');
  const voucher=JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(issued.result.voucher.id).document);
  assert.deepEqual([voucher.type,voucher.status,voucher.data.voucherType,voucher.data.autoRef,voucher.createdByRole],['E21','Posted','Consumption',first.number,'Auto · Vehicle fuel issue']);
  assert.deepEqual(voucher.data.lines,[{side:'Dr',account:'CONSUMPTION DIESEL',amount:9500},{side:'Cr',account:'INVENTORY DIESEL',amount:9500}]);
  assert.equal(voucher.data.narration,'Being Towards CONSUMPTION issue of DIESEL (HSD BS VI) . Qty 100.000 @ Rate 95.00 per Issue Slip No. '+first.number+' Dt '+day.split('-').reverse().join('-')+' · Vehicle V-335');
  // The meter must move forward, the vehicle must be in the Equipment Master, and the stock must cover the issue.
  assert.match((await manual({hmr:990})).error,/HMR 990 of V-335 must be above its last closing HMR 1,000/);
  assert.match((await manual({vehicle:'X-1'})).error,/X-1 is not in the Equipment Master from Pulse/);
  assert.match((await manual({hmr:1010,litres:950})).error,/Not enough stock in B13: 950 L is to be issued but 900 L is available/);
  assert.match((await manual({storage:'ZZZ'})).error,/Storage location ZZZ is not listed for Jayant OC/);
  // A second filling of V-335 in the same Morning shift saves without asking for a reason; the earlier filling is kept for review.
  const second=await manual({hmr:1020,litres:40});
  assert.equal(second.code,200,second.error);
  assert.equal(second.entry.run,'20 hr'); assert.equal(second.entry.avg,'2 L/hr');
  const kept=JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(second.url.split('/').pop()).document);
  assert.deepEqual(kept.result.secondFill,{reason:'Second filling in the shift',earlier:'CMLL/VFI/JOC/26-27/00001',earlierLitres:100,count:2});

  // Scan & Review: the card is read, then posted as one entry per line, all together or none.
  const read=await post('/entries/fuel-issue/read-card',{pages:[Buffer.from([0xff,0xd8,0xff,1]).toString('base64')]});
  assert.deepEqual([read.read,read.card.rows.length,read.card.header.bowser],[true,2,'B13']);
  const row=extra=>({location:'Jayant OC',shift:'Evening',vehicle:'V-335',hmr:1060,storage:'B13',litres:50,time:'06:10',group:'Dumpers',reviewedBy:'Manish',...extra});
  const sheet={bowser:'B13',supervisor:'Manish Kumar',pumpOpening:1,pumpClosing:111};
  const refused=await post('/entries/fuel-issue/register',{actor:operator.id,day,sheet,rows:[row(),row({vehicle:'T-10',hmr:510,litres:9999,group:'Excavator'})]});
  assert.equal(refused.code,422); assert.match(refused.error,/Entry 2 \(T-10\) was not posted: Not enough stock in B13.*Nothing on this card was posted/);
  const unknown=await post('/entries/fuel-issue/register',{actor:operator.id,day,sheet,rows:[row({vehicle:'2467'})]});
  assert.match(unknown.error,/2467 is not in the Equipment Master/);
  const done=await post('/entries/fuel-issue/register',{actor:operator.id,day,sheet,rows:[row({cardSerial:'1'}),row({vehicle:'T-10',hmr:510,litres:60,group:'Excavator',cardSerial:'2'}),row({vehicle:'2467',override:'Code to be added to Equipment Master',flags:'Not in Equipment Master',litres:10,cardSerial:'3'})],
    scans:[{name:'card.jpg',mime:'image/jpeg',data:Buffer.from([0xff,0xd8,0xff,1]).toString('base64')}]});
  assert.equal(done.code,200,done.error); assert.deepEqual([done.count,done.litres],[3,120]);
  // The posted card: listed, viewed with its review and scan, exported as a PDF, and found by a vehicle search.
  const cardsPage=await (await fetch(origin+'/entries/fuel-issue/cards')).text();
  assert.match(cardsPage,/Posted stock cards/); assert.ok(cardsPage.includes('/entries/fuel-issue/card/'+done.ref));
  const cardPage=await (await fetch(origin+'/entries/fuel-issue/card/'+done.ref)).text();
  for (const part of ['Sheet details','Manish Kumar','Not in Equipment Master · Accepted: Code to be added to Equipment Master','/scan/0','Export PDF']) assert.ok(cardPage.includes(part),part);
  const scan=await fetch(origin+'/entries/fuel-issue/card/'+done.ref+'/scan/0'); assert.equal(scan.headers.get('content-type'),'image/jpeg');
  const pdf=await fetch(origin+'/entries/fuel-issue/card/'+done.ref+'.pdf'); assert.equal(pdf.headers.get('content-type'),'application/pdf');
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,4).toString(),'%PDF');
  const search=await (await fetch(origin+'/entries/fuel-issue/cards?q=v335')).text();
  assert.match(search,/V335 · \d+ fuel issues?/); assert.ok(search.includes('View card'));
  assert.equal((await fetch(origin+'/entries/fuel-issue/card/nope')).status,404);
  // The same card is not posted twice: the same rows again are refused until confirmed as another card; the same file always.
  const again=await post('/entries/fuel-issue/register',{actor:operator.id,day,sheet,rows:[row(),row({vehicle:'T-10',hmr:510,litres:60,group:'Excavator'}),row({vehicle:'2467',override:'Code to be added to Equipment Master',litres:10})]});
  assert.equal(again.code,409); assert.match(again.error,/3 of 3 entries on this card are already posted/);
  const after=JSON.parse((await (await fetch(origin+'/entries/new/E11')).text()).match(/id="fir-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(after.storages['Jayant OC'].find(s=>s.code==='B13').stock,1000-100-40-120,'every issue takes its litres out of the bowser');
  assert.equal(after.entries.find(e=>e.veh==='V-335').hmr,1060); assert.equal(after.entries.length,5);
  // A saved entry opens in the form's layout.
  assert.match(first.url,/^\/entries\/record\//);
  const view=await (await fetch(origin+'/entries/record/'+db.prepare("SELECT id FROM entry_review_docs WHERE document LIKE '%Manual Entry%' LIMIT 1").get().id)).text();
  for (const part of ['Diesel Issue Entry','Stock Taken','CMLL/GRN/JOC/26-27/00001','V-335','B13']) assert.ok(view.includes(part),part);
  // A single entry shows its own issue only: the stock card's bowser, pump meter and HSD figures stay on the register.
  const scanned=await (await fetch(origin+'/entries/record/'+db.prepare("SELECT id FROM entry_review_docs WHERE document LIKE '%Scan & Review%' LIMIT 1").get().id)).text();
  for (const page of [view,scanned]) for (const part of ['>Stock Card<','Pump Meter Opening','Opening HSD (L)','Bowser Driver']) assert.ok(!page.includes(part),part+' is not on a single entry');
  assert.ok(scanned.includes('Diesel Issue Entry'));
  // Any Pulse user may edit or delete a Vehicle fuel issue, even an earlier one: its stock comes back and its voucher is superseded.
  as={...operator,id:'other-user',requestedBy:'Other User'};
  const firstId=first.url.split('/').pop(), firstDoc=()=>db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(firstId);
  const voucherId=JSON.parse(firstDoc().document).result.voucher.id;
  const edit=await post('/entries/record/'+firstId+'/edit',{actor:as.id});
  assert.equal(edit.code,200,edit.error);
  const saved=id=>JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(id).document), vouchers=()=>store.everyEntry().filter(row=>row.type==='E21'&&row.data?.issue===firstId&&row.status==='Posted');
  // Edit opens the filled form. Until it is saved the issue stays posted, with its stock and its one voucher.
  assert.match(edit.url,/\?edit=1$/);
  const form=await (await fetch(origin+edit.url)).text(), given=JSON.parse(form.match(/id="fir-data">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual([given.edit.id,given.edit.data.vehicle,given.edit.data.litres],[firstId,'V-335',100]);
  assert.equal(given.storages['Jayant OC'].find(s=>s.code==='B13').stock,1000-40-120,'its own litres can be issued again');
  assert.deepEqual([saved(firstId).status,saved(voucherId).status],['Posted','Posted']);
  // Refused: nothing changes.
  const change=(data,extra={})=>post('/entries/record/'+firstId,{actor:as.id,type:'E11',action:'Submit',reopen:true,rev:saved(firstId).rev,day,data:{...given.edit.data,...data},...extra});
  assert.equal((await change({litres:99999})).code,422);
  assert.deepEqual([saved(firstId).status,saved(voucherId).status,saved(firstId).data.litres],['Posted','Posted',100]);
  // Saved: posted again in one step with its number, and exactly one voucher in the books.
  const number=saved(firstId).number, changed=await change({litres:90});
  assert.equal(changed.code,200,changed.error);
  assert.deepEqual([saved(firstId).status,saved(firstId).number,saved(firstId).data.litres,saved(firstId).maker],['Posted',number,90,'other-user']);
  assert.equal(saved(voucherId).status,'Superseded'); assert.equal(vouchers().length,1); assert.equal(vouchers()[0].id,saved(firstId).result.voucher.id);
  // An entry left as a draft by the earlier Edit shows no stock or voucher, and its form saves it.
  { const doc=saved(firstId), voucher=saved(doc.result.voucher.id); voucher.status='Superseded'; doc.status='Draft'; delete doc.result.voucher;
    const put=db.prepare('UPDATE entry_review_docs SET document=? WHERE id=?'); put.run(JSON.stringify(voucher),voucher.id); put.run(JSON.stringify(doc),doc.id); }
  const draft=await (await fetch(origin+'/entries/record/'+firstId)).text();
  assert.match(draft,/Draft · not posted/); assert.doesNotMatch(draft,/CMLL\/GRN\/JOC\/26-27\/00001<\/td>/); assert.match(draft,/data-record-edit/);
  assert.equal(vouchers().length,0);
  assert.equal((await post('/entries/record/'+firstId+'/edit',{actor:as.id})).code,200);
  assert.equal((await change({})).code,200); assert.equal(saved(firstId).status,'Posted'); assert.equal(vouchers().length,1);
  const removed=await post('/entries/record/'+firstId+'/delete',{actor:as.id,reason:'Wrong entry'});
  assert.equal(removed.code,200,removed.error); assert.equal(firstDoc(),undefined);
  const stockNow=JSON.parse((await (await fetch(origin+'/entries/new/E11')).text()).match(/id="fir-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(stockNow.storages['Jayant OC'].find(s=>s.code==='B13').stock,1000-40-120,'the deleted issue gives its 100 L back');
});

test('the Diesel Issue Register has dark-mode colours and no fixed white panels',async()=>{
  const { readFile } = await import('node:fs/promises');
  const css=await readFile(new URL('./assets/fuel-issue.css',import.meta.url),'utf8');
  assert.match(css,/html\[data-theme=dark\] \.fir\{[^}]*--card:/);
  assert.doesNotMatch(css,/background:#fff(?![0-9a-fA-F])/);
});

test('each issue is checked against the machine\'s own tank capacity from the Cost Centre / Vehicle Master, not a fixed group size',async()=>{
  const caps=tankCapacities([{ 'Fleet No.':'V29-MH34','Fuel tank capacity (L)':'800' },{ 'Fleet No.':'X1','Registration No.':'MH 34 AB 1234','Fuel tank capacity (L)':'600' },{ 'Fleet No.':'V0','Fuel tank capacity (L)':'' }]);
  const list=fleetVehicles([{ door:'V29 - MH34',category:'EXCAVATOR' },{ door:'D7',reg:'MH34AB1234' },{ door:'V108-MH3',category:'EXCAVATOR' }],[],caps);
  assert.deepEqual(Object.fromEntries(list.map(v=>[v.no,v.cap])),{ V29:800,D7:600,'V108-MH3':null });
  const script=await readFile(new URL('./assets/fuel-issue-register.js',import.meta.url),'utf8');
  assert.doesNotMatch(script,/TANK|'Excavator': 450|tank size/);
  assert.match(script,/findVeh\(r\.eq\)\?\.cap > 0 && q > findVeh\(r\.eq\)\.cap/);
});

test('a vehicle lists every driver the Driver Master links to it, the latest first, and its location decides where it is issued', async () => {
  const { fleetVehicles, sameLocation } = await import('./fuel-issue-masters.mjs');
  const fleet = fleetVehicles([{ door: 'S225', reg: 'MH34BZ5159', currentLocation: 'Sasti OC' }, { door: 'DG14', currentLocation: 'Majri OC' }],
    [{ name: 'Ramesh Kumar', vehicle: 'S225', lastDate: '2026-12-01' }, { name: 'Suresh Yadav', vehicle: 'MH34BZ5159', lastDate: '2026-12-10' }]);
  const dumper = fleet.find(v => v.no === 'S225'), loader = fleet.find(v => v.no === 'DG14');
  assert.deepEqual([dumper.drv, dumper.drvs], ['Suresh Yadav', ['Suresh Yadav', 'Ramesh Kumar']]);
  assert.deepEqual([loader.drv, loader.drvs], ['', []], 'no driver linked: the name is typed');
  assert.equal(sameLocation('Sasti OC', 'SASTI OC'), true);
  assert.equal(sameLocation(dumper.loc, 'Majri OC'), false);
});

test('a card\'s vehicle code finds the Pulse door number "V335 - 2330926" (code - engine number), and a shared code is never guessed', async () => {
  const { fleetVehicles, findVehicle, checkFuelIssue } = await import('./fuel-issue-masters.mjs');
  const fleet = fleetVehicles([{ door: 'V335 - 2330926', currentLocation: 'Majri OC' }, { door: 'D9 - 111', currentLocation: 'Majri OC' }, { door: 'D9 - 222', currentLocation: 'Majri OC' }]);
  assert.equal(findVehicle(fleet, 'v335').no, 'V335');
  assert.equal(findVehicle(fleet, 'V-335').full, 'V335 - 2330926');
  assert.equal(findVehicle(fleet, 'V335 - 2330926').no, 'V335', 'the full door number still matches');
  assert.equal(findVehicle(fleet, 'D9'), undefined, 'two vehicles share D9: the full number is needed');
  assert.equal(findVehicle(fleet, 'D9 - 222').no, 'D9 - 222');
  const script = await readFile(new URL('./assets/fuel-issue-register.js', import.meta.url), 'utf8');
  assert.match(script, /v\.full && plate\(v\.full\) === key/);
});

test('a door number written without spaces round the dash (V513-94998) matches the card\'s V513', async () => {
  const { fleetVehicles, findVehicle } = await import('./fuel-issue-masters.mjs');
  const vehicles = fleetVehicles([{ door: 'V513-94998', currentLocation: 'Majri OC' }, { door: 'V390 - 2330926' }, { door: 'MH-34-AB-1234' }]);
  assert.equal(findVehicle(vehicles, 'V513')?.no, 'V513');
  assert.equal(findVehicle(vehicles, 'V513-94998')?.no, 'V513', 'the full door number still matches');
  assert.equal(findVehicle(vehicles, 'V390')?.no, 'V390');
  assert.ok(findVehicle(vehicles, 'MH34AB1234'), 'a registration as door number is kept whole');
});

test('the card serial number of each line is read from the stock card', async () => {
  const { soundCard } = await import('./stock-card-ai.mjs');
  const card = soundCard({ header: {}, rows: [{ serial: '17', group: 'Dumpers', equipment: 'V513', qty: 200 }] }, '2026-12-18');
  assert.equal(card.rows[0].serial, '17');
});


test('a downloaded stock card PDF shows no entry numbers', async () => {
  const { cardPdf, postedCards } = await import('./fuel-cards.mjs');
  const { PDFDocument } = await import('pdf-lib');
  const register = JSON.stringify({ ref: 'r1', bowser: 'B13' });
  const rows = [{ id: 'a', type: 'E11', status: 'Posted', number: 'CMLL/VFI/JOC/26-27/00777', day: '2026-12-18', created: '2026-12-18T07:00:00Z', data: { register, location: 'Jayant OC', shift: 'Morning', vehicle: 'V333', litres: 100 }, result: {} }];
  const bytes = await cardPdf(postedCards(rows)[0], []);
  const { inflateSync } = await import('node:zlib');
  const file = Buffer.from(bytes), parts = [];
  for (let at = file.indexOf('stream'); at >= 0; at = file.indexOf('stream', at + 6)) {
    const start = at + (file[at + 6] === 13 ? 8 : 7), end = file.indexOf('endstream', start);
    if (end < 0) break;
    try { parts.push(inflateSync(file.subarray(start, end)).toString('latin1')); } catch { /* not a compressed stream */ }
    at = end;
  }
  const raw = parts.join('\n');
  assert.ok((await PDFDocument.load(bytes)).getPageCount() >= 1);
  const hex = value => Buffer.from(value, 'latin1').toString('hex').toUpperCase();
  assert.ok(raw.toUpperCase().includes(hex('V333')), 'the vehicle is on the card');
  assert.ok(!raw.toUpperCase().includes(hex('00777')) && !raw.toUpperCase().includes(hex('Entry No')), 'no entry number on the card');
});

test('diesel to a vehicle under breakdown is saved only with the OTP the Indent approvers get on Telegram', async t => {
  const { _setBreakdowns } = await import('./vehicle-breakdowns.mjs');
  const db=openDieselDatabase(':memory:'); createEntryStore(db); t.after(()=>db.close());
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('grn',JSON.stringify({id:'grn',type:'E7',site:'Jayant',status:'Posted',number:'CMLL/GRN/JOC/26-27/00001',day,created:new Date(Date.parse(day)-3600e3).toISOString(),rev:1,
    data:{receivingSite:'Jayant OC',storage:[{storage:'B13',litres:1000}]},result:{landedRate:95}}));
  const sent=[];
  const indentApproval={ people:()=>[{name:'Project Manager',chat:'42'}], telegram:{ send:async(method,body)=>{ sent.push(body); return {}; } } };
  _setBreakdowns([{ reference:'BD-9', door:'V-335', status:'In progress', since:'2026-12-14T03:00:00.000Z' }, { reference:'BD-10', door:'V-335', status:'Open', since:'2026-12-15T03:00:00.000Z' }]);
  t.after(()=>_setBreakdowns([]));
  const app=express(); app.use((req,res,next)=>{req.dieselActor={...operator,businessDay:day};next();});
  app.use('/entries',createEntriesRouter(db,{readFleet:async()=>({equipment,drivers}),indentApproval}));
  const server=app.listen(0,'127.0.0.1'); await once(server,'listening'); t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port, id=randomUUID();
  const save=async extra=>{ const response=await fetch(origin+'/entries/record/'+id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:operator.id,type:'E11',action:'Submit',rev:0,day,
    data:{source:'Manual Entry',location:'Jayant OC',shift:'Morning',vehicle:'V-335',driver:'Nijamudin Ansari',hmr:1000,storage:'B13',litres:100,time:'06:00'},...extra})}); return {...await response.json(),code:response.status}; };
  const asked=await save();
  assert.equal(asked.code,409); assert.equal(asked.otpRequired,true);
  assert.match(asked.error,/V-335 is under breakdown in BDMS for more than 24 hours\. An OTP was sent on Telegram to Project Manager\. Enter it to save\./);
  const code=/OTP (\d{6})/.exec(sent[0].text)[1];
  assert.equal(sent[0].chat_id,'42');
  const wrong=await save({breakdownOtp:'000000'===code?'111111':'000000'});
  assert.equal(wrong.code,409); assert.match(wrong.error,/wrong or has expired/);
  const done=await save({breakdownOtp:code});
  assert.equal(done.code,200,done.error);
});

test('a scanned card treats a vehicle under breakdown as Manual Entry does: the same OTP, one for the card', async t => {
  const { _setBreakdowns } = await import('./vehicle-breakdowns.mjs');
  const db=openDieselDatabase(':memory:'); createEntryStore(db); t.after(()=>db.close());
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('grn',JSON.stringify({id:'grn',type:'E7',site:'Jayant',status:'Posted',number:'CMLL/GRN/JOC/26-27/00001',day,created:new Date(Date.parse(day)-3600e3).toISOString(),rev:1,
    data:{receivingSite:'Jayant OC',storage:[{storage:'B13',litres:1000}]},result:{landedRate:95}}));
  const sent=[], indentApproval={ people:()=>[{name:'Project Manager',chat:'42'}], telegram:{ send:async(method,body)=>{ sent.push(body); return {}; } } };
  t.after(()=>_setBreakdowns([]));
  const app=express(); app.use((req,res,next)=>{req.dieselActor={...operator,businessDay:day};next();});
  app.use('/entries',createEntriesRouter(db,{readFleet:async()=>({equipment,drivers}),indentApproval}));
  const server=app.listen(0,'127.0.0.1'); await once(server,'listening'); t.after(()=>new Promise(resolve=>server.close(resolve)));
  const row=extra=>({location:'Jayant OC',shift:'Morning',vehicle:'V-335',hmr:1000,storage:'B13',litres:50,time:'06:10',group:'Dumpers',reviewedBy:'Manish',...extra});
  const post=async(rows,extra)=>{ const response=await fetch('http://127.0.0.1:'+server.address().port+'/entries/fuel-issue/register',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({actor:operator.id,day,sheet:{bowser:'B13',supervisor:'Manish'},rows,...extra})}); return {...await response.json(),code:response.status}; };
  const count=()=>db.prepare("SELECT COUNT(*) n FROM entry_review_docs WHERE document LIKE '%Scan & Review%'").get().n;
  const card=[row(),row({vehicle:'T-10',hmr:510,litres:60})];
  _setBreakdowns([{ reference:'BD-9', door:'V-335', status:'In progress', since:'2026-12-14T03:00:00.000Z' }]);
  const asked=await post(card);
  assert.deepEqual([asked.code,asked.otpRequired,count()],[409,true,0]);
  assert.match(asked.error,/V-335 is under breakdown in BDMS for more than 24 hours\. An OTP was sent on Telegram to Project Manager/);
  assert.match(sent[0].text,/V-335 · 50 L \(BD-9, In progress\)/); assert.doesNotMatch(sent[0].text,/T-10/);
  const code=/OTP (\d{6})/.exec(sent[0].text)[1];
  assert.equal((await post(card,{breakdownOtp:'000000'===code?'111111':'000000'})).code,409); assert.equal(count(),0);
  const done=await post(card,{breakdownOtp:code}); assert.equal(done.code,200,done.error); assert.equal(count(),2);
  // A breakdown under 24 hours needs no OTP here either.
  _setBreakdowns([{ reference:'BD-12', door:'V-335', status:'Open', since:new Date(Date.now()-3600e3).toISOString() }]);
  const fresh=await post([row({hmr:1010,litres:20,shift:'Evening'})]); assert.equal(fresh.code,200,fresh.error); assert.equal(sent.length,1);
});

test('a vehicle under breakdown for 24 hours or less is saved without an OTP', async t => {
  const { _setBreakdowns } = await import('./vehicle-breakdowns.mjs');
  const db=openDieselDatabase(':memory:'); createEntryStore(db); t.after(()=>db.close());
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('grn',JSON.stringify({id:'grn',type:'E7',site:'Jayant',status:'Posted',number:'CMLL/GRN/JOC/26-27/00001',day,created:new Date(Date.parse(day)-3600e3).toISOString(),rev:1,
    data:{receivingSite:'Jayant OC',storage:[{storage:'B13',litres:1000}]},result:{landedRate:95}}));
  _setBreakdowns([{ reference:'BD-11', door:'V-335', status:'Open', since:new Date(Date.now()-23*3600e3).toISOString() }]); t.after(()=>_setBreakdowns([]));
  const app=express(); app.use((req,res,next)=>{req.dieselActor={...operator,businessDay:day};next();});
  app.use('/entries',createEntriesRouter(db,{readFleet:async()=>({equipment,drivers}),indentApproval:{people:()=>[{name:'PM',chat:'42'}],telegram:{send:()=>assert.fail('no OTP is sent')}}}));
  const server=app.listen(0,'127.0.0.1'); await once(server,'listening'); t.after(()=>new Promise(resolve=>server.close(resolve)));
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/entries/record/'+randomUUID(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:operator.id,type:'E11',action:'Submit',rev:0,day,
    data:{source:'Manual Entry',location:'Jayant OC',shift:'Morning',vehicle:'V-335',driver:'Nijamudin Ansari',hmr:1000,storage:'B13',litres:100,time:'06:00'}})});
  assert.equal(response.status,200,await response.text());
});

test('Scan & Review offers the Driver Master in Operator / Driver, and the card\'s location sets the vehicles offered', async () => {
  const { fuelIssuePage } = await import('./fuel-issue-fields.mjs');
  const { readFile } = await import('node:fs/promises');
  const page = drivers => fuelIssuePage({ id: 'u', name: 'Operator' }, { today: '2026-12-23', vehicles: [], drivers, locations: [], storages: {}, last: {}, entries: [] });
  assert.match(page(['Akhilesh', 'Md Waris']), /<datalist id="drvList"><option value="Akhilesh"><\/option><option value="Md Waris"><\/option><\/datalist>/);
  assert.match(page(['Akhilesh']), /<input id="h_driver" maxlength="200" list="drvList" data-smart>/);
  assert.doesNotMatch(page(['Akhilesh']), /did not come from Pulse/);
  assert.match(page([]), /The Driver Master list did not come from Pulse just now\. Type the names/);
  const script = await readFile(new URL('./assets/fuel-issue-register.js', import.meta.url), 'utf8');
  assert.equal(script.match(/<input data-k="op"[^\n]*?\$\{drvList\}>/g).length, 2, 'the table and the manual view');
  assert.match(script, /function build\(\) \{[^}]*?eqOptions\(\); R\.forEach\(check\);/);
});

test('Scan & Review: accepting with Other asks for a remark, and the remark is saved and shown on the entry', async () => {
  const script=await readFile(new URL('./assets/fuel-issue-register.js',import.meta.url),'utf8');
  assert.match(script,/Other – write remark…/);
  assert.equal((script.match(/await writeRemark\(/g)??[]).length,2,'for an entry and for a sheet check');
  assert.match(script,/Write the remark, or press Cancel/);
  const { fuelIssueView } = await import('./fuel-issue-fields.mjs');
  const view=fuelIssueView({type:'E11',status:'Posted',day,data:{source:'Scan & Review',location:'Sasti OC',vehicle:'S-38',litres:208,override:'Old card <posted late>'},result:{}});
  assert.match(view,/Accepted with reason[\s\S]*Old card &lt;posted late&gt;/);
});
