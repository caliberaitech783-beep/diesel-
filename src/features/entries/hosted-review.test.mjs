import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createEntryStore } from './entry-store.mjs';
import { businessDay } from './entry-rules.mjs';
import { roleKey, review } from './review-masters.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp,readdir,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../server.mjs';
import { openDieselDatabase } from '../../data/database.mjs';
import { createMasterStore } from '../masters/records.mjs';
import { syncPulseProjects } from '../masters/pulse-projects.mjs';

test('hosted Entry checks Pulse for every site, file, export and role action and separates review accounts', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'diesel-hosted-review-'));
  const origin='https://diesel.test';
  const app=createApp({entryReviewDirectory:dir,env:{DIESEL_ACCESS_MODE:'pulse',DIESEL_PUBLIC_ORIGIN:origin,
    DIESEL_SSO_CLIENT_SECRET:'s'.repeat(43),DIESEL_ALLOWED_PULSE_LOGINS:'alice,bob',DIESEL_PULSE_ACCESS:'listed'},
    fetcher:async(_url,options)=>Response.json({profile:{login:{a:'alice',b:'bob',c:'excluded'}[JSON.parse(options.body).grant[0]]}})});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true});});
  const base='http://127.0.0.1:'+server.address().port;
  const request=(path,who,opts={})=>fetch(base+path,{redirect:'manual',...opts,headers:{
    ...(who?{cookie:'__Host-diesel_session='+who.repeat(43)}:{}),...opts.headers}});
  for (const path of ['/entries','/entries/file/missing','/entries/export.csv']) {
    assert.equal((await request(path)).status,303);
    assert.equal((await request(path,'c',{headers:{Accept:'application/json'}})).status,401);
  }
  const get=await request('/entries','a');assert.equal(get.status,200);
  const html=await get.text();assert.match(html,/Personal review · sample data/);
  // Opening stock is off the shared workspace's menu, and All entries has no separate indent button.
  assert.doesNotMatch(html,/href="\/entries\/opening-stock"|Open diesel indent/);
  assert.match(await (await request('/entries/opening-stock','a')).text(),/Site stock is awaiting setup/);
  assert.equal((await request('/entries/opening-stock','a',{method:'POST',headers:{Origin:origin},
    body:new URLSearchParams({item:'example',measuredAt:'2026-11-18T06:00'})})).status,404);
  const offlineScope=html.match(/data-offline-scope="([a-f0-9]{64})"/)?.[1];
  assert.ok(offlineScope);
  assert.doesNotMatch(await (await request('/entries','b')).text(),new RegExp(offlineScope));
  // A workspace starts with no sample entry in it.
  for (const type of ['E1','E2']) assert.doesNotMatch(await (await request('/entries/type/'+type,'a')).text(),/\/entries\/record\//);
  const own=new DatabaseSync(join(dir,offlineScope+'.sqlite')), entries=createEntryStore(own), day=businessDay();
  const as=role=>({site:'Jayant',profile:roleKey(role),id:'Jayant-'+roleKey(role),hosted:true});
  let indent=entries.write(randomUUID(),as('Site In-charge'),{type:'E1',action:'Submit',rev:0,day,data:{litres:1500,requiredBy:0,remarks:'Test indent'}});
  for (const role of ['Project Manager','Head – Procurement']) indent=entries.write(indent.id,as(role),{action:'Approve',rev:indent.rev});
  entries.write(randomUUID(),as('Procurement Executive'),{type:'E2',action:'Submit',rev:0,day,data:{
    indent:indent.id,type:'Bulk',supplier:review.supplier,depot:review.depot,basis:'Delivered',kl:1,terms:'Advance'}});
  own.close();
  const register=await (await request('/entries/type/E2','a')).text();
  const path=register.match(/href="(\/entries\/record\/[a-f0-9-]+)"/)[1];
  assert.match(await (await request(path,'a')).text(),/Purchase order/);
  assert.equal((await request(path,'b')).status,404);
  assert.equal((await request('/entries/offline-worker.js','a')).status,404);
  const role={method:'POST',headers:{Origin:origin},body:new URLSearchParams({role:'entry-2',site:'Jayant',returnTo:path})};
  assert.equal((await request('/workspace/role','a',{...role,headers:{Origin:'https://other.test'}})).status,403);
  assert.equal((await request('/workspace/role','a',{...role,headers:{Origin:'null','Sec-Fetch-Site':'same-origin'}})).status,403);
  const switched=await request('/workspace/role','a',role);assert.equal(switched.status,303);
  const roleCookie=switched.headers.get('set-cookie').split(';')[0];
  const otherHeaders={Origin:origin,'Content-Type':'application/json',cookie:'__Host-diesel_session='+'b'.repeat(43)+'; '+roleCookie};
  const rejected=await request(path,'b',{method:'POST',headers:otherHeaders,
    body:JSON.stringify({action:'Approve',rev:1,actor:'Jayant-entry-2',offlineScope})});
  assert.equal(rejected.status,403);
  const headers={Origin:origin,'Content-Type':'application/json',cookie:'__Host-diesel_session='+'a'.repeat(43)+'; '+roleCookie};
  const approved=await request(path,'a',{method:'POST',headers,body:JSON.stringify({action:'Approve',rev:1,actor:'Jayant-entry-2',offlineScope})});
  assert.equal((await approved.json()).status,'Posted');
});

test('Azure waits for live Entry setup and never opens a sample workspace',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'diesel-entry-setup-'));
  const origin='https://diesel.test';
  t.after(()=>rm(dir,{recursive:true,force:true}));
  for (const mode of [undefined, 'personal-review', 'assigned-pilot', 'site-stock']) {
    const env={WEBSITE_SITE_NAME:'diesel',DIESEL_PUBLIC_ORIGIN:origin,DIESEL_SSO_CLIENT_SECRET:'s'.repeat(43),
      DIESEL_ENTRY_ACCESS_MODE:mode,DIESEL_ALLOWED_PULSE_LOGINS:'operator',DIESEL_PULSE_ACCESS:'listed'};
    const app=createApp({env,entryReviewDirectory:mode==='site-stock'?undefined:dir,
      fetcher:async(_url,options)=>Response.json({profile:{login:JSON.parse(options.body).grant[0]==='o'?'operator':'excluded'}})});
    const server=app.listen(0,'127.0.0.1');await once(server,'listening');
    try {
      const request=(path,who,options={})=>fetch('http://127.0.0.1:'+server.address().port+path,{redirect:'manual',...options,
        headers:{...(who?{cookie:'__Host-diesel_session='+who.repeat(43)}:{}),...options.headers}});
      assert.equal((await (await request('/healthz')).json()).openingStock,'setup');
      assert.equal((await (await request('/healthz')).json()).entrySetup,'approved master data cannot be read');
      assert.equal((await request('/entries')).status,303);
      assert.equal((await request('/entries','u',{headers:{Accept:'application/json'}})).status,401);
      for (const path of ['/entries','/entries/opening-stock']) {
        const response=await request(path,'o');
        assert.equal(response.status,200);
        const html=await response.text();
        assert.match(html,/Entry is awaiting site setup/);
        assert.match(html,/Entry cannot read the approved master data\./);
        assert.doesNotMatch(html,/sample data|Jayant|Sasti|Review role|Open the review register/);
      }
      const exportResponse=await request('/entries/export.csv','o',{headers:{Accept:'text/csv'}});
      assert.equal(exportResponse.status,503);
      const staleWrite=await request('/entries/record/old-draft','o',{method:'POST',
        headers:{Origin:origin,'Content-Type':'application/json',Accept:'application/json'},body:'{}'});
      assert.equal(staleWrite.status,503);
      assert.match((await staleWrite.json()).error,/awaiting site setup/);
      assert.equal((await request('/workspace/role','o',{method:'POST',headers:{Origin:origin}})).status,404);
      assert.deepEqual(await readdir(dir),[]);
    } finally { await new Promise(resolve=>server.close(resolve)); }
  }
});

test('hosted site stock requires trusted site assignments and approved masters',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'diesel-site-stock-'));
  const origin='https://diesel.test', masterDb=openDieselDatabase(':memory:');
  syncPulseProjects(masterDb,[{name:'Test client',sites:['Jayant OC']}]);
  const masters = createMasterStore(masterDb,['location-master']);
  const location = masters.create('location-master',{site:'Jayant',values:{'Location Code':'TEST',
    'Business day cut-off':'06:00','Site In-charge':'Test operator','Project Manager':'Test manager',
    'Receipt scenario allowed':'UG tank'}},{id:'maker'});
  masters.changeStatus(location.master,location.id,location.revision,'approve',{id:'checker'});
  const env={WEBSITE_SITE_NAME:'diesel',DIESEL_PUBLIC_ORIGIN:origin,DIESEL_SSO_CLIENT_SECRET:'s'.repeat(43),
    DIESEL_ENTRY_ACCESS_MODE:'personal-review',DIESEL_ALLOWED_PULSE_LOGINS:'legacy'};
  const profiles={ s:{login:'site-maker',dieselEntryAccess:[{site:'Jayant OC',role:'Site In-charge'}]},
    b:{login:'bowser',dieselEntryAccess:[{site:'Jayant',role:'Bowser operator'}]}, l:{login:'legacy'},
    u:{login:'unapproved',dieselEntryAccess:[{site:'Sasti',role:'Project Manager'}]} };
  const app=createApp({env,entryReviewDirectory:dir,siteMasterDb:masterDb,
    fetcher:async(_url,options)=>Response.json({profile:profiles[JSON.parse(options.body).grant[0]]})});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));masterDb.close();await rm(dir,{recursive:true,force:true});});
  const address='http://127.0.0.1:'+server.address().port;
  const request=(path,who,body)=>fetch(address+path,{redirect:'manual',method:body?'POST':'GET',
    headers:{Origin:origin,...(who?{cookie:'__Host-diesel_session='+who.repeat(43)}:{})},body});
  assert.equal((await (await request('/healthz')).json()).openingStock,'ready');
  assert.equal((await (await request('/healthz')).json()).entrySetup,'ready');
  assert.equal((await request('/entries/opening-stock')).status,303);
  for (const who of ['l','u']) {
    const sandbox = await (await request('/entries/opening-stock',who)).text();
    assert.match(sandbox,/Trial workspace · sample data · not live records/);
    assert.doesNotMatch(sandbox,/Approve an Item Master record|name="litres"/);
    assert.notEqual((await request('/entries/opening-stock',who,new URLSearchParams({item:'anything'}))).status,303);
  }
  assert.match(await(await request('/entries/opening-stock','s')).text(),/Approve an Item Master record/);
  assert.doesNotMatch(await(await request('/entries','s')).text(),/sample data|Sample Jayant indent/);
  assert.equal((await request('/entries/new/E11','b')).headers.get('location'),'/entries/opening-stock');
  assert.equal((await request('/entries/type/E2','s')).status,403);
  assert.equal((await request('/entries/type/E1','s')).status,200);
  assert.equal((await request('/workspace/role','b',new URLSearchParams({site:'Sasti',role:'entry-0'}))).status,403);
  assert.equal((await request('/entries/opening-stock','b',new URLSearchParams({item:'anything'}))).status,403);
});
