import { quickReads } from '../../data/quick-reads.mjs';
import { companyBanks } from '../payment-advice/company-banks.mjs';
import { refreshLiveMasters } from './live-masters.mjs';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { supplierDepotRows } from '../masters/supplier-depots.mjs';
import { dieselRateRows, tdsRateRows, accountBankRows } from './diesel-rates.mjs';
import { createEntriesRouter } from './routes.mjs';
import { createEntryStore } from './entry-store.mjs';
import { clearFuelIssuesOnce } from './fuel-issue-cleanup.mjs';
import { clearSiteOnce } from './site-cleanup.mjs';
import { postRestoredOnce, restoreOnce } from './restore-entries.mjs';
import { refileOnce } from './entry-home.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { roles, roleKey, sites } from './review-masters.mjs';
import { assignedEntryActor, canChooseRole, entryAssignments } from './entry-access.mjs';
import { siteEntryWorkspace } from './site-entry-workspace.mjs';
import { siteEntryTypes } from './site-masters.mjs';
import { approvalContact } from './approval-delivery.mjs';
import { telegramApprovalPath } from './remote-approval.mjs';
import { approvedLocationDirectory } from '../masters/records.mjs';
import { masterAssignments } from '../masters/master-access.mjs';
import { createLocationsFromPulseSites } from '../masters/pulse-site-locations.mjs';
import { createPulseMasterStore } from '../pulse-masters/pulse-master-store.mjs';
import { readEntrySiteDirectory } from './entry-site-directory.mjs';
import { indentRequester } from './indent-requester.mjs';
import { siteContextChoice } from './site-selection.mjs';
import { fuelOfficeSite, isSupervisor, siteLock } from './site-lock.mjs';

const profiles = new Set([...roles.map(roleKey), 'entry-deputy']);
// Until a site is picked, a person works in their own Pulse site: the Employee Master's, else the first one ticked for them.
export function homeOf(profile, directory) {
  for (const name of [profile?.employeeSite, ...(Array.isArray(profile?.pulseSites) ? profile.pulseSites : [])]) {
    const key = canonicalSite(name ?? ''), found = key && directory.find(row => canonicalSite(row.name) === key || canonicalSite(row.site) === key);
    if (found) return found.site;
  }
  return sites[0];
}
function reviewActor(site, profile) {
  return { site, profile, id: site+'-'+profile, hosted:true };
}

// Trial records used to live in one private file per person. They are copied once into the shared trial workspace,
// so everyone sees the records everyone saved. The sample pair each private file started with is left behind.
export const sharedTrial = 'trial-shared';
function gatherPrivateTrials(db, directory) {
  db.exec('CREATE TABLE IF NOT EXISTS entry_review_imports(file TEXT PRIMARY KEY)');
  const done = new Set(db.prepare('SELECT file FROM entry_review_imports').all().map(row => row.file));
  for (const file of readdirSync(directory).filter(name => /^trial-[0-9a-f]{64}\.sqlite$/.test(name) && !done.has(name)).sort()) {
    let source;
    try {
      source = new DatabaseSync(join(directory,file),{readOnly:true});
      const docs = source.prepare('SELECT id,document FROM entry_review_docs').all().map(row => ({ ...row, doc: JSON.parse(row.document) }));
      const samples = new Set(docs.filter(({doc}) => doc.type==='E1' && doc.data?.remarks==='Sample Jayant indent').map(row => row.id));
      for (const {id,doc} of docs) if (doc.type==='E2' && samples.has(doc.data?.indent)) samples.add(id);
      const keep = docs.filter(row => !samples.has(row.id) && !db.prepare('SELECT 1 FROM entry_review_docs WHERE id=?').get(row.id));
      const kept = new Set(keep.map(row => row.id));
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const row of keep) db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(row.id,row.document);
        for (const row of source.prepare('SELECT doc,actor,action,stamp,snapshot FROM entry_review_history ORDER BY seq').all()) {
          if (kept.has(row.doc)) db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot) VALUES(?,?,?,?,?)').run(row.doc,row.actor,row.action,row.stamp,row.snapshot);
        }
        for (const row of source.prepare('SELECT doc,site,day,storage,litres FROM entry_review_moves ORDER BY seq').all()) {
          if (kept.has(row.doc)) db.prepare('INSERT INTO entry_review_moves(doc,site,day,storage,litres) VALUES(?,?,?,?,?)').run(row.doc,row.site,row.day,row.storage,row.litres);
        }
        for (const row of source.prepare('SELECT id,doc,name,mime,bytes FROM entry_review_files').all()) {
          if (kept.has(row.doc)) db.prepare('INSERT OR IGNORE INTO entry_review_files VALUES(?,?,?,?,?)').run(row.id,row.doc,row.name,row.mime,row.bytes);
        }
        // New numbers continue after the highest one any person had reached.
        for (const row of source.prepare('SELECT site,type,year,n FROM entry_review_numbers').all()) {
          db.prepare('INSERT INTO entry_review_numbers VALUES(?,?,?,?) ON CONFLICT(site,type,year) DO UPDATE SET n=MAX(n,excluded.n)').run(row.site,row.type,row.year,row.n);
        }
        db.prepare('INSERT INTO entry_review_imports VALUES(?)').run(file);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    } catch { /* A private file that cannot be read is left as it is and tried again at the next start. */ }
    finally { try { source?.close(); } catch { /* Already closed. */ } }
  }
}

export function registerHostedReview(app, { directory, activity, publicOrigin, getProfile, startSignIn, assigned = false, siteMasterDb, approvalOptions, readEmployees, readDieselRates, readSupplierDepots, readTaxRules, readSavedMaster, readAccounts, readFleet, indentApproval, orderApproval, otpApprovals, transferApprovers, isAdmin }) {
  const routers = new Map(), opened = new Map();
  // The number of an entry, for the Activity Log.
  app.locals.entryNumber = id => { for (const router of routers.values()) { const doc = router.store.entry(id); if (doc) return doc.number ?? ''; } return ''; };
  const secure = new URL(publicOrigin).protocol === 'https:';
  const siteStock = Boolean(siteMasterDb);
  const cookie = (secure ? '__Host-' : '') + (siteStock ? 'diesel_stock_assignment' : assigned ? 'diesel_entry_assignment' : 'diesel_review_context');
  // Each site named in a verified Pulse role starts with a Location Master record taken from Pulse's own Location Master.
  // Returns what happened, so a person left in the trial is told exactly why.
  const seen = new Map();
  function locationsFromPulse(profile) {
    const grants = [...masterAssignments(profile), ...(Array.isArray(profile.dieselEntryAccess) ? profile.dieselEntryAccess : [])]
      .map(grant => ({ site: grant?.site, project: grant?.project ?? undefined }));
    const mark = JSON.stringify(grants);
    if (seen.has(mark)) return seen.get(mark);
    const roleSites = [...new Set(grants.map(grant => typeof grant.site === 'string' ? grant.site.trim() : '').filter(Boolean))];
    const outcome = { roleSites, missing: [], pulseSites: 0 };
    try {
      const copy = createPulseMasterStore(siteMasterDb).read('site').records;
      outcome.pulseSites = copy.length;
      const { created, missing } = createLocationsFromPulseSites(siteMasterDb, grants, copy);
      Object.assign(outcome, { created: created.length, missing });
      // A site Pulse has not listed yet is tried again once the Location Master copy has been fetched.
      if (!missing.length) seen.set(mark, outcome);
    } catch (error) { outcome.error = String(error?.message ?? error).slice(0, 200); }
    // Counts only: the health check shows this without naming a site or a person.
    app.locals.entryLocationRun = { roleSites: roleSites.length, created: outcome.created ?? 0, notInPulseSiteMaster: outcome.missing.length,
      pulseSites: outcome.pulseSites, entryRoles: Array.isArray(profile.dieselEntryAccess) ? profile.dieselEntryAccess.length : 0,
      ...(outcome.error ? { error: outcome.error } : {}) };
    return outcome;
  }
  function trialReason(outcome, profile, locations) {
    const entrySites = (Array.isArray(profile.dieselEntryAccess) ? profile.dieselEntryAccess : []).map(grant => grant?.site).filter(site => typeof site === 'string');
    if (outcome?.error) return 'Diesel could not create the location: ' + outcome.error;
    if (!outcome?.roleSites.length) return 'Pulse sent no Diesel site role for your login, so Diesel does not know your site or post. Ask the Pulse administrator to give your login a Diesel Entry role at a site.';
    if (outcome.missing.length) return (outcome.pulseSites ? 'The Pulse Location Master has no site matching your role site: ' : 'Diesel has no copy of the Pulse Location Master yet (open Master Data, Location Master) for your role site: ') + outcome.missing.join(', ') + '.';
    if (!entrySites.length) return 'Your login has a Master Data role at ' + outcome.roleSites.join(', ') + ' but no Diesel Entry role. Ask the Pulse administrator to give your login a post such as Site In-charge at that site.';
    return 'Your Diesel Entry role sites (' + entrySites.join(', ') + ') do not match an approved location (' + locations.map(location => location.site).join(', ') + ').';
  }
  const gate = async (req,res,next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.get('origin') !== publicOrigin) return res.sendStatus(403);
    let profile;
    // Only a failed check with Pulse is reported as Pulse sign-in being unavailable.
    try { profile = await getProfile(req); }
    catch {
      const text = 'Pulse sign-in is temporarily unavailable. Diesel could not confirm your sign-in with Pulse just now. Nothing was saved; wait a few seconds and press the button again.';
      return req.method !== 'GET' || req.accepts(['html', 'json']) === 'json' ? res.status(503).json({ error: text }) : res.status(503).send(text);
    }
    try {
      if (!profile) {
        if (req.method === 'GET' && req.accepts('html')) {
          const path = '/entries' + req.path;
          return startSignIn(res, (approvalOptions && telegramApprovalPath(path)) || req.path==='/opening-stock'
            ? path : '/entries');
        }
        return res.sendStatus(401);
      }
      const owner = createHash('sha256').update(profile.login.trim().toLowerCase()).digest('hex');
      const stored = (req.get('cookie') ?? '').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1);
      let context;
      try { if (stored) context = decodeURIComponent(stored); } catch { /* Ignore damaged context cookies. */ }
      const [site,role,siteFilter] = (context ?? '').split('.');
      const pulseOutcome = siteStock ? locationsFromPulse(profile) : null;
      const locations = siteStock ? approvedLocationDirectory(siteMasterDb) : [];
      // A person with no Entry role at an approved site works in the trial workspace, which everyone in the trial shares:
      // a record one person saves is seen by all of them.
      // It never touches the live ledger, and live Entry opens for them once Pulse assigns a role at an approved site.
      const live = assigned && (!siteStock || locations.length) ? assignedEntryActor(profile, entryAssignments(profile,siteStock,locations), site+'.'+role) : null;
      const trial = siteStock && !live;
      const everywhere = readEntrySiteDirectory(siteMasterDb,locations);
      // A supervisor is held to the site assigned in Pulse; a site kept from an earlier choice is dropped.
      const held = live ? null : siteLock(profile,everywhere,{admin:isAdmin?.(profile)===true,employee:employeeOf(profile)});
      const directory = held ?? everywhere;
      req.dieselActor = live ?? (assigned && !trial ? null
        : reviewActor((!held&&sites.includes(site))||directory.some(row=>row.site===site)?site:homeOf(profile,directory),profiles.has(role)?role:roleKey('Site In-charge')));
      if (!req.dieselActor) return res.status(403).send('Your Pulse account needs a Diesel Entry role for an approved site.');
      req.dieselActor.selectedSite=siteFilter!=='unfiltered'&&site===req.dieselActor.site&&role===req.dieselActor.profile?site:'';
      if (held) req.dieselActor.siteLock=[...new Set(held.map(row=>row.site))];
      req.dieselActor.entrySites=directory;
      req.activateEntryContext=({site:nextSite,role:nextRole})=>{
        if (!canChooseRole(req.dieselActor,nextSite,nextRole)) return false;
        const suffix=req.dieselActor.selectedSite===nextSite?'':'.unfiltered';
        res.cookie(cookie,nextSite+'.'+nextRole+suffix,{httpOnly:true,secure,sameSite:'strict',path:'/'});
        return true;
      };
      req.dieselActor.offlineScope = owner;
      req.dieselActor.requestedBy=profile.name||profile.login;
      req.dieselActor.login=profile.login.trim().toLowerCase();
      // Shown in the profile menu at the top right of every Diesel page.
      req.dieselActor.person={name:String(profile.name||profile.login||'').trim(),login:String(profile.login??'').trim(),email:String(profile.email??'').trim(),empId:String(profile.empId??profile.employeeId??'').trim(),
        site:String(profile.employeeSite??'').trim(),sites:Array.isArray(profile.pulseSites)?profile.pulseSites.map(String):[]};
      // A Diesel administrator may delete any Delivery / Diversion Schedule, not only their own.
      req.dieselActor.admin=isAdmin?.(profile)===true;
      // A supervisor's vehicle fuel issue waits for the office to post it.
      req.dieselActor.treasuryPeople=true;
      if (!req.dieselActor.admin&&fuelOfficeSite(profile)) req.dieselActor.fuelSite=fuelOfficeSite(profile);
      req.dieselActor.supervisor=!req.dieselActor.admin&&isSupervisor(profile,employeeOf(profile));
      // The Vehicle fuel issue form offers the Equipment and Driver Masters from Pulse. They are read only when a page asks.
      if (readFleet) req.readFleet = recent => readFleet(req, recent);
      if (['/new/E1','/new/E2','/new/E3','/new/E11'].includes(req.path) || req.path.startsWith('/record/')) {
        // When Pulse does not give the Employee Master just now, the copy Diesel holds is used and the page still opens.
        let employees=[];
        try { employees=readEmployees?await readEmployees(req):siteMasterDb?createPulseMasterStore(siteMasterDb).read('employee').records:[]; }
        catch { try { employees=siteMasterDb?createPulseMasterStore(siteMasterDb).read('employee').records:[]; } catch { employees=[]; } }
        req.dieselActor.employee=indentRequester(profile,employees);
      }
      // A GRN lists the Employee Master's people of the chosen site under Unloaded By.
      if (['/new/E7','/new/E19','/new/E20','/new/E22'].includes(req.path) || req.path.startsWith('/record/')) {
        try {
          const people=readEmployees?await readEmployees(req):siteMasterDb?createPulseMasterStore(siteMasterDb).read('employee').records:[];
          req.dieselActor.siteEmployees=people.map(person=>({name:person.name,site:person.site}));
        } catch { req.dieselActor.siteEmployees=[]; }
      }
      // A supplier bill shows the company GSTIN of its location, from the GST No. in the Pulse Location Master.
      if (siteMasterDb && (req.path==='/new/E8' || req.path.startsWith('/record/'))) {
        try { req.dieselActor.locationGst=Object.fromEntries(createPulseMasterStore(siteMasterDb).read('site').records.filter(row=>row.gstNo).map(row=>[row.name,String(row.gstNo).trim().toUpperCase()])); }
        catch { req.dieselActor.locationGst={}; }
      }
      // A purchase order takes its rates from the Rate Master.
      if (readDieselRates && (['/new/E2','/report/rate-trend'].includes(req.path) || req.path.startsWith('/record/'))) {
        try { req.dieselActor.dieselRates=dieselRateRows(await readDieselRates(profile)); } catch { req.dieselActor.dieselRates=[]; }
        // Its lifting locations are the vendor's depots in the Depot Master.
        try { req.dieselActor.supplierDepots=readSupplierDepots ? supplierDepotRows(await readSupplierDepots(profile)) : []; } catch { req.dieselActor.supplierDepots=[]; }
        // Its payment section takes the TDS rate from the Tax Master (TDS).
        try { req.dieselActor.tdsRates=readTaxRules ? tdsRateRows(await readTaxRules(profile)) : []; } catch { req.dieselActor.tdsRates=[]; }
      }
      // Every form and every save works with the masters as they are saved now: a new account or storage location is offered at once.
      if (readSavedMaster && (req.method==='POST' || /^\/(new|record|material-in|payment|report)\b/.test(req.path))) {
        try { await refreshLiveMasters(slug=>readSavedMaster(profile,slug)); } catch { /* The masters last read stay in use. */ }
      }
      // A payment advice takes its TDS rate from the Tax Master (TDS) as well.
      // It shows the party's bank details from the Account Master, on a new advice and on a saved one.
      if (readAccounts && (['/new/E3','/new/E8'].includes(req.path) || req.path.startsWith('/record/'))) {
        try { req.dieselActor.accountBanks=accountBankRows(await readAccounts(profile)); } catch { req.dieselActor.accountBanks={}; }
      }
      // and offers the company's bank accounts from the Bank Master.
      if (readSavedMaster && (req.path==='/new/E3' || req.path.startsWith('/record/'))) {
        try { req.dieselActor.companyBanks=companyBanks(await readSavedMaster(profile,'bank-master')); } catch { delete req.dieselActor.companyBanks; }
      }
      if (readTaxRules && ['/new/E3','/new/E8'].includes(req.path)) {
        try { req.dieselActor.tdsRates=tdsRateRows(await readTaxRules(profile)); } catch { req.dieselActor.tdsRates=[]; }
      }
      if (trial) { req.dieselActor.trial = locations.length ? 'role' : 'location'; req.dieselActor.trialReason = trialReason(pulseOutcome,profile,locations); }
      else if (siteStock) req.dieselActor.siteEntryTypes = siteEntryTypes;
      if (siteStock && !trial && approvalOptions) req.dieselActor.approvalContact = approvalContact(profile);
      req.reviewOwner = trial ? sharedTrial : siteStock ? 'site-stock' : assigned ? 'assigned-pilot' : owner;
      next();
    } catch (error) {
      // Not a Pulse failure: the reason goes to the server log so it can be found and fixed.
      console.error('Diesel entries could not open '+req.method+' '+req.path+':',error);
      res.status(500).send('Diesel could not open this page just now because of a fault inside Diesel, not Pulse. Refresh the page; if it happens again, report the time it happened.');
    }
  };
  app.post('/workspace/role',gate,express.urlencoded({extended:false,limit:'2kb'}),(req,res)=>{
    const { returnTo } = req.body ?? {};
    const { site, role } = siteContextChoice(req.dieselActor,req.body);
    if (!canChooseRole(req.dieselActor, site, role)) return res.sendStatus(assigned && !req.dieselActor.trial ? 403 : 400);
    res.cookie(cookie,site+'.'+role,{httpOnly:true,secure,sameSite:'strict',path:'/'});
    const target=typeof returnTo==='string' && /^\/entries(?:\/[a-zA-Z0-9-]+)*$/.test(returnTo) ? returnTo:'/entries';
    res.redirect(303,target+((target==='/entries/new/E1'&&req.body.indentSite==='1')||(target==='/entries/new/E2'&&req.body.orderSite==='1')?'?site='+encodeURIComponent(site):''));
  });
  // The person's own line in the Employee Master copy, by employee ID. The copy is read again only when it changed.
  let staff = { at: null, byId: new Map() };
  function employeeOf(profile) {
    const id = String(profile?.empId ?? '').trim().toUpperCase();
    if (!id || !siteMasterDb) return undefined;
    try {
      const at = siteMasterDb.prepare("SELECT synced_at FROM pulse_master_copies WHERE master='employee'").get()?.synced_at ?? '';
      if (staff.at !== at) staff = { at, byId: new Map(createPulseMasterStore(siteMasterDb).read('employee').records.map(row => [String(row.empId ?? '').trim().toUpperCase(), row])) };
      return staff.byId.get(id);
    } catch { return undefined; }
  }
  // One router, with its own entry store, for each workspace database, opened the first time it is needed.
  function routerFor(owner, trial, server) {
    let router = routers.get(owner);
    if (router) return router;
    mkdirSync(directory,{recursive:true,mode:0o700});
    const db = new DatabaseSync(join(directory,owner+'.sqlite'));
    try {
      db.exec('PRAGMA busy_timeout=5000');
      quickReads(db);
      // A workspace starts empty: no sample entry is ever added, so an emptied one stays empty after a restart.
      if (trial) { createEntryStore(db); gatherPrivateTrials(db,directory); }
      const stock = siteStock && !trial ? siteEntryWorkspace(db,siteMasterDb) : {};
      router = createEntriesRouter(db,trial ? {hosted:true,indentApproval,orderApproval,transferApprovers,otpApprovals,treasuryPeople:true,activity,backupState:()=>app.locals.backupState?.()??null} : {hosted:true,assigned,...stock,activity,backupState:()=>app.locals.backupState?.()??null,approvalOptions,indentApproval,orderApproval,transferApprovers,otpApprovals,treasuryPeople:true});
      // A clean-up that fails leaves every page working; the reason goes to the server log and it is tried at the next start.
      if (owner==='site-stock' || owner==='assigned-pilot') {
        try { app.locals.fuelIssueCleanup=clearFuelIssuesOnce(db,router.store); }
        catch (error) { app.locals.fuelIssueCleanup={failed:true}; console.error('Vehicle fuel issue clean-up did not finish:',error); }
      }
      if (trial) try { const moved=refileOnce(db); if (moved!==null) app.locals.entriesRefiled=moved; } catch (error) { console.error('Entries could not be moved to the site on their form:',error); }
      if ([sharedTrial,'site-stock','assigned-pilot'].includes(owner)) {
        try { app.locals.siteCleanup={...app.locals.siteCleanup,[owner]:clearSiteOnce(db,router.store)}; }
        catch (error) { app.locals.siteCleanup={...app.locals.siteCleanup,[owner]:{failed:true}}; console.error('The site clean-up did not finish; nothing was deleted:',error); }
      }
      if (owner===sharedTrial) {
        try { app.locals.entriesRestored=restoreOnce(db,router.store); app.locals.entriesPosted=postRestoredOnce(db,router.store); }
        catch (error) { app.locals.entriesRestored={failed:true}; console.error('The entries could not be restored:',error); }
      }
      routers.set(owner,router); opened.set(owner,db);
      server?.once('close',()=>{routers.delete(owner);opened.delete(owner);db.close();});
    } catch (error) { db.close();throw error; }
    return router;
  }
  app.use('/entries',gate,(req,res,next)=>{
    const router = routerFor(req.reviewOwner, Boolean(req.dieselActor.trial), req.socket.server);
    router(req,res,next);
  });
  // The health check after a release opens the live workspace, so the clean-up is done and counted there and then.
  if (siteStock) app.locals.openLiveEntries=server=>{ routerFor(sharedTrial,true,server); routerFor('site-stock',false,server); };
  // The live records (the site stock workspace, or the assigned pilot), for the Telegram summaries. None in a personal review.
  return { databases: () => { for (const [owner, trial] of siteStock ? [[sharedTrial, true], ['site-stock', false]] : []) routerFor(owner, trial); return [...opened].map(([name, db]) => ({ name, db })); },
    liveStore: () => { const owner = siteStock ? 'site-stock' : assigned ? 'assigned-pilot' : null; return owner ? routerFor(owner, false).store : null; } };
}
