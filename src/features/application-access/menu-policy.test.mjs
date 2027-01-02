import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {dieselParts,apiMenus,actionAllowed,partAllowed,partForUrl,setRecordTypeLookup,permittedMenus,menuForUrl,dieselLanding,decorateDieselMenus,installDieselMenuAccess} from './menu-policy.mjs';

test('managed menus are a strict selection, API uses both views, legacy remains unchanged', () => {
  const profile={dieselAccess:true,dieselDesktopAccess:['Dashboard','unknown'],dieselMobileAccess:['Reports']};
  assert.deepEqual(apiMenus(profile),['Dashboard','Reports']);
  assert.deepEqual(permittedMenus(profile,'mobile'),['Reports']);
  assert.deepEqual(apiMenus({dieselAccess:false,dieselDesktopAccess:['Dashboard']}),[]);
  assert.deepEqual(apiMenus({dieselAccess:true}),[]);
  assert.equal(dieselLanding(profile),'/entries/dashboard');
  assert.ok(apiMenus({}).includes('All entries'));
  assert.equal(decorateDieselMenus('<head></head>',{}),'<head></head>');
});
test('pages, writes, exports and master APIs share the same menu boundary', () => {
  for(const [path,menu] of [['/entries/new/E1','All entries'],['/entries/record/42/submit','All entries'],['/entries/export.xlsx','All entries'],['/api/masters/item-master/records','Master'],['/?master=item-master','Master'],['/pulse-masters/download?master=employee','Master Data'],['/hr-employee-master/records?q=a','Master Data'],['/masters-workspace/api/masters/item-master','Master Data'],['/entries/ledger.xlsx','Reports'],['/po-approvers/remove','Administration'],['/payment-approvals/decide','My approvals']])assert.equal(menuForUrl(path),menu,path);
  assert.equal(menuForUrl('/unrecognized'),'unassigned');
});
test('direct denied requests never reach handlers, changed permissions take effect next request', async () => {
  let profile={login:'operator',dieselAccess:true,dieselDesktopAccess:['Dashboard'],dieselMobileAccess:[]},writes=0;
  const app=express();
  installDieselMenuAccess(app,{verifySession:async()=>({profile})});
  app.get('/entries/dashboard',(_req,res)=>res.send('<html><head></head><a href="/entries/dashboard">Dashboard</a><a href="/entries">All entries</a></html>'));
  app.post('/entries/record/42/submit',(_req,res)=>{writes++;res.send('saved');});
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base=`http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(base+'/entries/record/42/submit',{method:'POST'})).status,403);
    assert.equal(writes,0);
    const allowed=await fetch(base+'/entries/dashboard');
    assert.equal(allowed.status,200);
    assert.match(await allowed.text(),/data-diesel-menu="0"/);
    profile={...profile,dieselAccess:false};
    assert.equal((await fetch(base+'/entries/dashboard')).status,403);
    profile={login:'legacy'};
    assert.equal((await fetch(base+'/entries/record/42/submit',{method:'POST'})).status,200);
    assert.equal(writes,1);
  } finally {server.close();}
});

test('a Diesel menu can be narrowed to some of its modules, reports, masters and approver pages', async () => {
  const { partForUrl, allowedParts, partAllowed, setRecordTypeLookup, dieselParts } = await import('./menu-policy.mjs');
  setRecordTypeLookup(id => ({ r1: 'E2', r2: 'E3' })[id]);
  assert.equal(partForUrl('/entries/type/E2'), 'All entries › Purchase order');
  assert.equal(partForUrl('/entries/new/E10B'), 'All entries › Vehicle fuel issue');
  assert.equal(partForUrl('/entries/record/r2/payment'), 'All entries › Payment advice');
  assert.equal(partForUrl('/entries/payment-advice-report?show=1'), 'Reports › Payment Advice Report');
  assert.equal(partForUrl('/?master=diesel-rate-master'), 'Master › Rate Master');
  assert.equal(partForUrl('/po-approvers'), 'Administration › PO approvers');
  assert.equal(partForUrl('/entries'), null);
  const narrowed = ['All entries', 'All entries › Purchase order'];
  assert.deepEqual(allowedParts(narrowed, 'All entries'), ['All entries › Purchase order']);
  assert.equal(allowedParts(['All entries'], 'All entries').length, dieselParts['All entries'].length, 'a menu ticked alone keeps every module');
  assert.ok(partAllowed(narrowed, 'All entries › Purchase order'));
  assert.ok(!partAllowed(narrowed, 'All entries › Payment advice'));
  const profile = { dieselAccess: true, dieselDesktopAccess: ['All entries › Purchase order', 'Workspace'], dieselMobileAccess: [] };
  assert.ok(apiMenus(profile).includes('All entries'), 'a ticked module opens its menu');
  const html = decorateDieselMenus('<html><head></head><body><div class="ws-card"><a class="ws-card-open" href="/entries/type/E3">Pay</a></div><a href="/entries/type/E2">PO</a></body></html>', profile);
  assert.match(html, /href="\/entries\/type\/E3"/); assert.match(html, /data-diesel-off="all"[^>]*href="\/entries\/type\/E3"|data-diesel-off="desktop"[^>]*href="\/entries\/type\/E3"/);
  assert.doesNotMatch(html, /data-diesel-off="(all|desktop)"[^>]*href="\/entries\/type\/E2"/);
  setRecordTypeLookup(null);
});

test('Create, Edit and Delete can be given per module; older selections keep every action', async () => {
  const { actionAllowed, actionForRequest, setRecordTypeLookup } = await import('./menu-policy.mjs');
  const po = 'All entries › Purchase order';
  assert.ok(actionAllowed(['All entries'], po, 'Delete'), 'an account saved before the action ticks keeps every action');
  const rights = ['All entries', po, po + ' › Create', 'All entries › Diesel indent'];
  assert.ok(actionAllowed(rights, po, 'Create'));
  assert.ok(!actionAllowed(rights, po, 'Edit'));
  assert.ok(!actionAllowed(rights, 'All entries › Diesel indent', 'Create'), 'a module ticked without Create is view only');
  assert.ok(!actionAllowed(rights, 'All entries › Payment advice', 'Create'));
  assert.equal(actionForRequest('GET', '/entries/new/E2'), 'Create');
  assert.equal(actionForRequest('POST', '/entries/record/x1/delete'), 'Delete');
  assert.equal(actionForRequest('PUT', '/api/masters/diesel-rate-master/records/abc'), 'Edit');
  assert.equal(actionForRequest('GET', '/entries/record/x1'), null);
  setRecordTypeLookup(id => ({ r1: 'E2' })[id]);
  const profile = { dieselAccess: true, dieselDesktopAccess: rights, dieselMobileAccess: rights };
  const html = decorateDieselMenus('<html><head></head><body><a href="/entries/new/E2">New PO</a><a href="/entries/new/E1">New indent</a><a class="row-action" href="/entries/record/r1#edit">Edit</a></body></html>', profile, po);
  assert.doesNotMatch(html, /data-diesel-off="all"[^>]*href="\/entries\/new\/E2"/);
  assert.match(html, /data-diesel-off="all"[^>]*href="\/entries\/new\/E1"/);
  assert.match(html, /data-diesel-off="all"[^>]*href="\/entries\/record\/r1#edit"/);
  assert.match(html, /<html data-diesel-no="edit delete">/);
  assert.doesNotMatch(html, /<style/, 'the security policy refuses styles written into the page; theme.css hides what is marked');
  setRecordTypeLookup(null);
});

test('what is not ticked is marked for theme.css to hide; another module\'s record number stays readable, not a link', async () => {
  const { setRecordTypeLookup } = await import('./menu-policy.mjs');
  const { readFile } = await import('node:fs/promises');
  setRecordTypeLookup(id => ({ po: 'E2', grn: 'E7' })[id]);
  const only = ['Workspace', 'All entries › GRN & Department Inspection'];
  const page = '<html><head></head><body><a href="/entries/dashboard">D</a><a href="/entries/workspace">W</a><a href="/entries/record/po">PO 1</a><a href="/entries/record/grn">GRN 1</a><a href="/entries/type/E2">PO</a></body></html>';
  const html = decorateDieselMenus(page, { dieselAccess: true, dieselDesktopAccess: only, dieselMobileAccess: ['Dashboard'] });
  assert.match(html, /data-diesel-menu-off="desktop" href="\/entries\/dashboard"/);
  assert.match(html, /data-diesel-menu-off="mobile" href="\/entries\/workspace"/);
  assert.match(html, /data-diesel-locked="all" href="\/entries\/record\/po"/);
  assert.match(html, /data-diesel-locked="mobile" href="\/entries\/record\/grn"/);
  assert.match(html, /data-diesel-off="all" href="\/entries\/type\/E2"/);
  const css = await readFile(new URL('../theme/assets/theme.css', import.meta.url), 'utf8');
  for (const name of ['menu-off', 'off', 'locked']) for (const where of ['all', 'desktop', 'mobile']) assert.ok(css.includes(`[data-diesel-${name}="${where}"]`), name + ' ' + where);
  setRecordTypeLookup(null);
});

test('a record keeps its rights whichever workspace was opened last', () => {
  setRecordTypeLookup(id => ({ issue: 'E11' })[id]);
  setRecordTypeLookup(() => undefined);
  setRecordTypeLookup(() => { throw new Error('closed'); });
  assert.equal(partForUrl('/entries/record/issue/edit'), 'All entries › Vehicle fuel issue');
  assert.equal(partForUrl('/entries/record/unknown'), null);
  setRecordTypeLookup(null);
});

test('the full-access logins create, edit and delete in every module they open; others only where it is ticked', () => {
  const ticks = ['All entries', 'All entries › Vehicle fuel issue', 'All entries › Vehicle fuel issue › Create'], part = 'All entries › Vehicle fuel issue';
  const rights = login => apiMenus({ login, dieselAccess: true, dieselDesktopAccess: ticks, dieselMobileAccess: [] });
  for (const login of ['suyogpatil', 'praful', 'PrafulGunde']) for (const action of ['Create', 'Edit', 'Delete']) assert.ok(actionAllowed(rights(login), part, action), login + ' ' + action);
  assert.equal(actionAllowed(rights('someone'), part, 'Edit'), false);
  assert.equal(partAllowed(rights('praful'), 'All entries › Purchase order'), false, 'a module not ticked stays closed');
  // They delete a Payment advice too (given back on 30-12-2026).
  const advice = 'All entries › Payment advice', all = login => apiMenus({ login, dieselAccess: true, dieselDesktopAccess: [...ticks, advice, advice + ' › Delete', 'All entries › Purchase order'], dieselMobileAccess: [advice + ' › Delete'] });
  for (const login of ['suyogpatil', 'praful', 'PrafulGunde']) {
    assert.deepEqual(['Create', 'Edit', 'Delete'].map(action => actionAllowed(all(login), advice, action)), [true, true, true], login);
    for (const other of [part, 'All entries › Purchase order']) assert.ok(actionAllowed(all(login), other, 'Delete'), login + ' still deletes in ' + other);
  }
  assert.ok(actionAllowed(apiMenus({ login: 'someone', dieselAccess: true, dieselDesktopAccess: [advice, advice + ' › Delete'], dieselMobileAccess: [] }), advice, 'Delete'), 'another login keeps its tick');
  assert.deepEqual(apiMenus({ login: 'praful', dieselAccess: false, dieselDesktopAccess: ticks }), []);
});

test('Siddharth Hoonka and Akshay Dixit open every report, ticked or not, and get no other right', () => {
  const rights = profile => apiMenus({ dieselAccess: true, dieselDesktopAccess: ['Workspace', 'All entries › Purchase order', 'All entries › Purchase order › Edit'], dieselMobileAccess: [], ...profile });
  for (const profile of [{ login: 'SIDDHARTHHOONKA' }, { login: 'akshaydixit' }, { login: 'other.spelling', name: 'AKSHAY  DIXIT' }]) {
    for (const part of dieselParts.Reports) assert.ok(partAllowed(rights(profile), 'Reports › ' + part), part);
    assert.equal(partAllowed(rights(profile), 'All entries › GRN & Department Inspection'), false);
    assert.equal(actionAllowed(rights(profile), 'All entries › Purchase order', 'Delete'), false);
  }
  assert.equal(partAllowed(rights({ login: 'someone', name: 'Someone' }), 'Reports › Ledger'), false);
  assert.deepEqual(apiMenus({ login: 'akshaydixit', dieselAccess: false }), [], 'without Diesel access nothing opens');
});

test('a sign-in opens the Dashboard whatever was ticked first in Pulse; without it, the first menu of the menu order', () => {
  const landing = (...menus) => dieselLanding({ dieselAccess: true, dieselDesktopAccess: menus, dieselMobileAccess: [] });
  assert.equal(landing('All entries', 'Reports', 'Dashboard'), '/entries/dashboard');
  assert.equal(landing('All entries', 'Workspace'), '/entries/workspace');
  assert.equal(landing('All entries'), '/entries');
  assert.equal(landing(), undefined);
});

test('TANGILLKALYAN sees on the phone what is ticked for him for the computer, and no new right comes with it', async () => {
  const { permittedMenus, apiMenus } = await import('./menu-policy.mjs');
  const fuel = 'All entries › Vehicle fuel issue', ticks = ['Workspace', 'All entries', fuel, fuel + ' › Create'];
  const person = (login, mobile = []) => ({ login, dieselAccess: true, dieselDesktopAccess: ticks, dieselMobileAccess: mobile });
  assert.deepEqual(permittedMenus(person('TANGILLKALYAN'), 'mobile'), ticks);
  assert.deepEqual(permittedMenus(person('TANGILLKALYAN', ['Dashboard']), 'mobile'), ['Dashboard', ...ticks]);
  assert.deepEqual(apiMenus(person('TANGILLKALYAN')).sort(), apiMenus(person('someone')).sort(), 'the server opens the same pages as before');
  assert.deepEqual(permittedMenus(person('someone'), 'mobile'), [], 'others follow their own phone ticks');
  assert.deepEqual(permittedMenus({ ...person('TANGILLKALYAN'), dieselAccess: false }, 'mobile'), []);
});
