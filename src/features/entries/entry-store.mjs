import { treasuryRefusal, treasuryStep } from '../payment-advice/treasury-people.mjs';
import { fillsAround, runFigures, runKeys } from './fuel-issue-rules.mjs';
import { closeRefusal, indentBalance } from './indent-close.mjs';
import { homeSite, homedTypes } from './entry-home.mjs';
import { freightAdviceVouchers, isFreightAdvice } from './freight-advice.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { referenceTexts } from './document-references.mjs';
import { randomUUID } from 'node:crypto';
import { paymentData } from './purchase-order-payment.mjs';
import { byId } from './catalog.mjs';
import { businessDay,evaluate,validateFields,validDate,requireValue as check,round,money,earliestDayFor,tooOldFor } from './entry-rules.mjs';
import { entryRole, review, roleKey, roles } from './review-masters.mjs';
import { mayApproveEntry } from './approval-roles.mjs';
import { entryPolicy } from './entry-policy.mjs';
import { siteDefinition, siteEntryTypes } from './site-masters.mjs';
import { siteDocumentSeries } from './site-document-number.mjs';
import { indentSeries, requiredDays, formatIndentNumber, indentFormData, indentDueDate } from './indent-details.mjs';
import { documentLocationCode, documentNumberLabel } from './document-numbering.mjs';
import { migrateHistoricalDocumentNumbers } from './historical-document-numbering.mjs';
import { transferTarget } from './transfer-destination.mjs';
import { readingMoment } from './entry-calendar.mjs';
import { entryReasons, reasonError } from './entry-reasons.mjs';
import { paymentReferences, adviceSites } from '../payment-advice/payment-references.mjs';
import { paymentActor } from '../payment-advice/payment-sites.mjs';
import { diversionSites, scheduleLocation } from './delivery-schedule-auto.mjs';
import { bankOf } from '../payment-advice/bank-check.mjs';
import { transferVoucher } from './branch-vouchers.mjs';
import { grnVoucher } from './grn-voucher.mjs';
import { billVouchers, paymentVouchers } from './bill-vouchers.mjs';
import { stockJournalVoucher } from './journal-voucher.mjs';
import { debitNoteVoucher } from './debit-note.mjs';
import { freightDebitNote, debitNoteMail } from './freight-debit-note.mjs';
import { consumptionVoucher } from './consumption-voucher.mjs';
import { isChargeable } from './chargeable-issue.mjs';
import { chargeableVoucher } from './chargeable-voucher.mjs';
import { scheduleFromOrder } from './delivery-schedule-auto.mjs';
import { siteTransferStep, transferSeenAt, transferOpenTo, transferNotices } from './site-transfer.mjs';
import { transferStock, useOpenings } from './transfer-stock.mjs';
import { createInventoryOpenings } from './inventory-opening.mjs';
import { storageRoom } from './grn-fields.mjs';
import { masterRows } from './live-masters.mjs';
// A storage location code the Storage Location Master lists (under whichever site).
const otherSiteStorage = code => masterRows('storage-location-master').some(row => String(row['Storage Loc Code'] ?? '') === code && row.Status !== 'Inactive');
import { fuelIssueDefinition, isFuelIssueData, isFuelIssue, plate, inBooks, pendingPosting } from './fuel-issue-masters.mjs';

import { AsyncLocalStorage } from 'node:async_hooks';
import { actionKind, entryChanges, numberOf, sectionOf } from '../activity-log/activity-report.mjs';

const unpack = row => row && JSON.parse(row.document);
const finalStates = ['Posted','Superseded'];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const visible = (doc,site) => doc.site===site || (doc.type==='E12' && doc.result.destination===site && !['Draft','Returned'].includes(doc.status)) || transferSeenAt(doc,site);
export function createEntryStore(db, { policyFor = (_, day) => entryPolicy(undefined, undefined, day), siteFor, calendarFor, approverLogins, holdPayment = () => false, treasuryPeople = false, holdGrn = () => false } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS entry_review_docs(id TEXT PRIMARY KEY,document TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS entry_review_requests(token TEXT PRIMARY KEY,doc TEXT,actor TEXT);
    CREATE TABLE IF NOT EXISTS entry_review_history(seq INTEGER PRIMARY KEY,doc TEXT,actor TEXT,action TEXT,stamp TEXT,snapshot TEXT);

    CREATE TABLE IF NOT EXISTS entry_review_moves(seq INTEGER PRIMARY KEY,doc TEXT,site TEXT,day TEXT,storage TEXT,litres REAL);
    CREATE TABLE IF NOT EXISTS entry_review_numbers(site TEXT,type TEXT,year TEXT,n INTEGER,PRIMARY KEY(site,type,year));
    CREATE TABLE IF NOT EXISTS entry_review_files(id TEXT PRIMARY KEY,doc TEXT,name TEXT,mime TEXT,bytes BLOB);`);
  // The person behind each account ID: learned from every record's Created By (the name saved with the ID that made it),
  // and from each signed-in visit. Steps saved before names were kept on the step itself read their name from here.
  // Payment advices that were deleted: who, when, and the advice as it stood. Nothing removes a row from here.
  db.exec('CREATE TABLE IF NOT EXISTS payment_advice_deletions(seq INTEGER PRIMARY KEY AUTOINCREMENT,doc TEXT NOT NULL,number TEXT,deleted_by TEXT NOT NULL,login TEXT,at TEXT NOT NULL,document TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS entry_review_people(actor TEXT PRIMARY KEY,name TEXT NOT NULL)');
  // Each history step keeps the name of the person who did it (added later; older steps have none).
  if (!db.prepare('PRAGMA table_info(entry_review_history)').all().some(column=>column.name==='person')) db.exec('ALTER TABLE entry_review_history ADD COLUMN person TEXT');
  // and the Pulse login that did it (from 31-12-2026), for the Activity Log.
  if (!db.prepare('PRAGMA table_info(entry_review_history)').all().some(column=>column.name==='login')) db.exec('ALTER TABLE entry_review_history ADD COLUMN login TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS entry_review_history_doc ON entry_review_history(doc,seq); CREATE INDEX IF NOT EXISTS entry_review_history_stamp ON entry_review_history(stamp)');
  // Every deleted entry, whole: the entry, its history and its files, with who deleted it, when and why. The delete and
  // this copy are one step, so an entry is never gone without it, and the database refuses to remove a copy.
  db.exec(`CREATE TABLE IF NOT EXISTS deleted_entries(seq INTEGER PRIMARY KEY AUTOINCREMENT,doc TEXT NOT NULL,type TEXT NOT NULL,number TEXT NOT NULL,site TEXT NOT NULL,day TEXT NOT NULL,deleted_by TEXT NOT NULL,login TEXT NOT NULL,at TEXT NOT NULL,
      reason TEXT NOT NULL,document TEXT NOT NULL,history TEXT NOT NULL,restored_at TEXT,restored_by TEXT);
    CREATE TABLE IF NOT EXISTS deleted_entry_files(seq INTEGER NOT NULL,id TEXT NOT NULL,name TEXT,mime TEXT,bytes BLOB,PRIMARY KEY(seq,id));
    CREATE TRIGGER IF NOT EXISTS deleted_entries_kept BEFORE DELETE ON deleted_entries BEGIN SELECT RAISE(ABORT, 'A deleted entry is kept.'); END;
    CREATE TRIGGER IF NOT EXISTS deleted_entry_files_kept BEFORE DELETE ON deleted_entry_files BEGIN SELECT RAISE(ABORT, 'A deleted entry is kept.'); END;`);
  const acting=new AsyncLocalStorage();
  function keepDeleted(doc,by,login,reason) {
    const history=db.prepare('SELECT actor,action,stamp,snapshot,person,login FROM entry_review_history WHERE doc=? ORDER BY seq').all(doc.id);
    const {seq}=db.prepare('INSERT INTO deleted_entries(doc,type,number,site,day,deleted_by,login,at,reason,document,history) VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING seq')
      .get(doc.id,doc.type,doc.number?formatIndentNumber(doc.number):'',String(doc.site??''),String(doc.day??''),String(by||'Pulse'),String(login??''),new Date().toISOString(),String(reason||'No reason given'),JSON.stringify(doc),JSON.stringify(history));
    db.prepare('INSERT INTO deleted_entry_files(seq,id,name,mime,bytes) SELECT ?,id,name,mime,bytes FROM entry_review_files WHERE doc=?').run(seq,doc.id);
  }
  // Every record, newest first, kept decoded in memory between requests. The database itself logs which records change
  // (a trigger on every insert, update and delete, rolled back with the change), so after a save only those records are
  // read again; reads with nothing changed cost nothing. Another connection writing the same file (PRAGMA data_version)
  // or a gap in the log reads everything again. Callers outside this store get shallow copies, so a page adding fields
  // to a record for one person never shows them to another.
  db.exec(`CREATE TABLE IF NOT EXISTS entry_review_changes(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS entry_review_docs_insert AFTER INSERT ON entry_review_docs BEGIN INSERT INTO entry_review_changes(id) VALUES(NEW.id); END;
    CREATE TRIGGER IF NOT EXISTS entry_review_docs_update AFTER UPDATE ON entry_review_docs BEGIN INSERT INTO entry_review_changes(id) VALUES(NEW.id); END;
    CREATE TRIGGER IF NOT EXISTS entry_review_docs_delete AFTER DELETE ON entry_review_docs BEGIN INSERT INTO entry_review_changes(id) VALUES(OLD.id); END;`);
  const changes=db.prepare('SELECT total_changes() AS n'), version=db.prepare('PRAGMA data_version');
  const lastChange=db.prepare('SELECT coalesce(max(seq),0) AS seq FROM entry_review_changes'), firstChange=db.prepare('SELECT min(seq) AS seq FROM entry_review_changes');
  const changedSince=db.prepare('SELECT seq,id FROM entry_review_changes WHERE seq>? ORDER BY seq'), oneRow=db.prepare('SELECT rowid AS r,document FROM entry_review_docs WHERE id=?');
  const frozen=Boolean(process.env.NODE_TEST_CONTEXT);
  const freeze=value=>{ if(frozen&&value&&typeof value==='object'&&!Object.isFrozen(value)){ Object.freeze(value); for(const key of Object.keys(value)) freeze(value[key]); } return value; };
  let cache=null;
  const stamp=()=>changes.get().n+':'+Object.values(version.get())[0];
  function readEverything() {
    const seq=lastChange.get().seq;
    const rows=db.prepare('SELECT rowid AS r,document FROM entry_review_docs ORDER BY rowid DESC').all();
    cache={key:stamp(),seq,rows:rows.map(row=>freeze(unpack(row))),order:rows.map(row=>row.r)};
    cache.at=new Map(cache.rows.map((row,index)=>[row.id,index]));
    // Keep the log short: what every reader has seen can go.
    if (seq>5000) db.prepare('DELETE FROM entry_review_changes WHERE seq<=?').run(seq-1000);
  }
  // Records read while a save is still open may be undone by its ROLLBACK, which leaves no trace in the change log; they
  // are read again once no save is open, and the log position is taken from the database again.
  let unsure=new Set(), txnFrom=null;
  function settle() {
    if (!cache||!unsure.size||db.isTransaction) return;
    if (unsure.has('*')) { unsure=new Set(); return readEverything(); }
    const ids=[...unsure]; unsure=new Set();
    for (const id of ids) place(id);
    cache.at=new Map(cache.rows.map((row,index)=>[row.id,index]));
    // Read the log again from before that save: what it committed, and anything after it, is applied once more.
    if (txnFrom!==null) cache.seq=Math.min(cache.seq,txnFrom);
    txnFrom=null; cache.key=null;
  }
  function place(id) {
    const found=oneRow.get(id), index=cache.at ? cache.at.get(id) : cache.rows.findIndex(row=>row.id===id);
    if (index!==undefined&&index>=0) { cache.rows.splice(index,1); cache.order.splice(index,1); }
    if (found) {
      // Newest first by rowid: a new record goes to the front, an updated one keeps its place.
      let at=0, high=cache.order.length;
      while (at<high) { const mid=(at+high)>>1; if (cache.order[mid]>found.r) at=mid+1; else high=mid; }
      cache.rows.splice(at,0,freeze(unpack(found))); cache.order.splice(at,0,found.r);
    }
    cache.at=null;
  }
  function refresh() {
    settle();
    const key=stamp();
    if (cache?.key===key) return;
    if (!cache) { if (db.isTransaction) unsure=new Set(['*']); return readEverything(); }
    const first=firstChange.get().seq, since=changedSince.all(cache.seq);
    if (first!==null&&first>cache.seq+1&&since.length) { if (db.isTransaction) unsure.add('*'); return readEverything(); }
    if (since.length>2000) { if (db.isTransaction) unsure.add('*'); return readEverything(); }
    const open=db.isTransaction;
    if (open&&since.length&&txnFrom===null) txnFrom=cache.seq;
    for (const {seq,id} of since) { place(id); cache.seq=seq; if (open) unsure.add(id); }
    if (!cache.at) cache.at=new Map(cache.rows.map((row,index)=>[row.id,index]));
    cache.key=key;
  }
  // Two workspaces can be open at once (the live one and the one everyone shares), each with its own inventory openings.
  // The stock book is always worked out from records read here first, so reading them puts this workspace's openings in
  // use; otherwise the workspace opened last would lend its openings, or none, to every other.
  const all = () => { useOpenings(openings.list); refresh(); return cache.rows; };
  // Inventory openings from the old software: the oldest lot of each storage location in the stock book.
  const openings = createInventoryOpenings(db);
  const copies = rows => rows.map(row=>({...row}));
  // Stock by storage worked out from every record, kept until the next change; each caller gets its own copy.
  let stockMemo=null;
  function stockNow(exclude) {
    const rows=all(), left=exclude&&cache.at?.has(exclude)?exclude:undefined, key=cache.key+'|'+cache.seq+'|'+(left??'')+'|o'+openings.version();
    if (stockMemo?.key!==key) stockMemo={key,value:transferStock(rows,{exclude:left})};
    return structuredClone(stockMemo.value);
  }
  const moves = () => db.prepare('SELECT * FROM entry_review_moves ORDER BY seq').all();
  const get = id => unpack(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(id));
  migrateHistoricalDocumentNumbers(db);
  const dayFor = (site, now = new Date()) => calendarFor?.(site).day(now) ?? businessDay(now);
  function siteConfig(type,site,day) {
    if (!siteFor) return undefined;
    check(siteEntryTypes.includes(type),'This entry type is unavailable in the site stock workspace.');
    const config=siteFor(site);
    check(config,'Approve opening stock for this site before entering transactions.');
    if(day) check(day>=config.businessDay,'Choose a business date on or after the opening stock date.');
    return config;
  }
  function definition(type,site) {
    return siteDefinition(type,siteConfig(type,site));
  }
  // A Vehicle fuel issue made on the Diesel Issue Register form has fields of its own. The live site stock workspace keeps the earlier form.
  function formOf(doc,data=doc.data) {
    return !siteFor && isFuelIssueData(doc.type,data) ? fuelIssueDefinition() : definition(doc.type,doc.site);
  }
  // An Inter Unit Transfer is also open to the people who approve or receive it, whichever site they are working at.
  const openTo = (doc,actor) => visible(doc,actor.site) || transferOpenTo(doc,actor,approverLogins);
  function read(id,site,actor) {
    const doc=get(id);
    check(doc && (visible(doc,site) || (actor && transferOpenTo(doc,actor,approverLogins))),'Entry unavailable for this site.');
    return doc;
  }
  // person: the name of the person signed in under the site role that did this, kept with the step itself, because a
  // site role (for example Sasti, Site In-charge) is shared by everyone who holds it.
  function persist(doc,actor,action,person=null) {
    doc.rev++; doc.updated=new Date().toISOString();
    const json=JSON.stringify(doc);
    db.prepare('INSERT INTO entry_review_docs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document').run(doc.id,json);
    db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot,person,login) VALUES(?,?,?,?,?,?,?)').run(doc.id,actor,action,doc.updated,json,person,actor==='Pulse'?null:acting.getStore()??null);
  }
  function assignNumber(doc) {
    if (doc.number) return;
    if (doc.type==='E1') {
      const series=indentSeries(doc);
      const {n}=db.prepare('INSERT INTO entry_review_numbers VALUES(?,?,?,1) ON CONFLICT(site,type,year) DO UPDATE SET n=n+1 RETURNING n')
        .get(series.scope,'E1',series.year);
      doc.number=series.label+'/'+String(n).padStart(5,'0');
      check(!all().some(row=>formatIndentNumber(row.number)===doc.number),'This indent number already exists.');
      return;
    }
    if (['E2','E4','E7','E18','E19','E20','E21','E22','E23','E24','E25'].includes(doc.type)) {
      // Purchase orders, delivery / diversion schedules, Material In and GRNs use the same location and financial-year scheme.
      const series=indentSeries(doc), label=series.label;
      let number;
      do {
        const {n}=db.prepare('INSERT INTO entry_review_numbers VALUES(?,?,?,1) ON CONFLICT(site,type,year) DO UPDATE SET n=n+1 RETURNING n').get(series.scope,doc.type,series.year);
        number=label+'/'+String(n).padStart(5,'0');
      } while (all().some(row=>row.number===number));
      doc.number=number;
      return;
    }
    if (siteFor) {
      const series=siteDocumentSeries(doc,siteConfig(doc.type,doc.site,doc.day));
      const {n}=db.prepare('INSERT INTO entry_review_numbers VALUES(?,?,?,?) ON CONFLICT(site,type,year) DO UPDATE SET n=MAX(n+1,excluded.n) RETURNING n')
        .get(series.scope,doc.type,series.year,series.next);
      const number=series.label+'/'+String(n).padStart(5,'0');
      check(!all().some(row=>row.number===number),'This document number already exists. Review the approved prefix and series.');
      doc.number=number;
      return;
    }
    const year=indentSeries(doc).year, location=documentLocationCode(doc.site);
    const {n}=db.prepare('INSERT INTO entry_review_numbers VALUES(?,?,?,1) ON CONFLICT(site,type,year) DO UPDATE SET n=n+1 RETURNING n')
      .get(location,doc.type,year);
    doc.number=documentNumberLabel(doc.type,doc.site,year)+'/'+String(n).padStart(5,'0');
  }
  function closed(site,day) {
    return all().some(r=>r.type==='E17' && r.site===site && r.status==='Posted' && r.data.month===day.slice(0,7));
  }
  function checkLocks(doc) {
    check(!closed(doc.site,doc.day),'This month is locked.');
    if (['E5','E6','E10A','E10B','E10C','E11','E12','E14'].includes(doc.type)) {
      check(!all().some(r=>r.type==='E15' && r.status==='Posted' && r.site===doc.site && r.day>=doc.day),'A signed count already covers this date.');
    }
  }
  function book(doc,lines) {
    for (const line of lines??[]) {
      const site=line.site??doc.site;
      check(!closed(site,doc.day),'The stock month is locked.');
      check(!all().some(r=>r.site===site && r.type==='E15' && r.status==='Posted' && r.day>=doc.day),'A signed count already covers this movement.');
    const rows=moves().filter(m=>m.site===site && m.storage===line.storage);
      check(!rows.some(m=>m.day>doc.day),'A later stock movement already exists for this storage location.');
      const location=siteConfig(doc.type,site,doc.day)?.storage.find(row=>row.code===line.storage);
      if(siteFor) check(location,'Choose an approved location from opening stock.');
      const tank=line.storage===review.tank.label,opening=location?.opening??(tank?review.tank.opening:review.bowser.opening);
      const next=round(rows.reduce((v,m)=>v+m.litres,opening)+line.litres);
      check(next>=0 && next<=(location?.safe??(tank?review.tank.safe:review.bowser.capacity)),'Stock would be negative or exceed capacity.');
      db.prepare('INSERT INTO entry_review_moves(doc,site,day,storage,litres) VALUES(?,?,?,?,?)').run(doc.id,site,doc.day,line.storage,line.litres);
    }
  }
  function fresh(type,actor,id=randomUUID()) {
    check(Object.hasOwn(byId,type) && uuid.test(id),'Choose a valid entry.');
    siteConfig(type, actor.site);
    const now = new Date();
    // The maker's Pulse login travels with the entry, so an approval list can leave its maker out.
    return {id,type,site:actor.site,maker:actor.id,...(actor.login?{makerLogin:String(actor.login).trim().toLowerCase()}:{}),role:entryRole(actor),day:dayFor(actor.site,now),created:now.toISOString(),
      rev:0,status:'Draft',number:'',data:{},result:{},stage:0};
  }
  function checkMaker(doc,actor) {
    const role=entryRole(actor);
    check(doc.site===actor.site && (doc.maker===actor.id || (doc.type==='E4'&&role==='Procurement Executive')),'Only the original maker can edit this entry.');
    check(byId[doc.type].maker && (doc.type==='E16'||byId[doc.type].maker===role||(doc.type==='E15'&&role==='Site Store')),'Switch to the entry’s initiator role.');
  }
  function openIndent(actor) {
    const doc=fresh('E1',actor);
    checkMaker(doc,actor);
    doc.data={unit:'Litre'};
    return doc;
  }
  function files(doc,field,raw) {
    check(Array.isArray(raw) && raw.length<=16,'Choose up to 16 files per field.');
    return raw.map(f=>{
      if (f?.id) {
        const saved=doc.data[field]?.find(file=>file.id===f.id);
        if (saved) return saved;
        // A file carried from a linked document of the same site (the invoice on the GRN or Material In) is copied onto this one.
        const earlier=db.prepare('SELECT f.name,f.mime,f.bytes,d.document AS snapshot FROM entry_review_files f JOIN entry_review_docs d ON d.id=f.doc WHERE f.id=?').get(String(f.id));
        let owner=null; try { owner=earlier?JSON.parse(earlier.snapshot):null; } catch { owner=null; }
        check(earlier&&owner&&owner.site===doc.site,'Choose an attachment already on this entry.');
        const id=randomUUID();
        db.prepare('INSERT INTO entry_review_files VALUES(?,?,?,?,?)').run(id,doc.id,earlier.name,earlier.mime,earlier.bytes);
        return {id,name:earlier.name};
      }
      check(typeof f?.base64==='string' && f.base64.length<=6990508 && /^[A-Za-z0-9+/]+={0,2}$/.test(f.base64),'An attached file could not be read or is over 5 MB. Attach a PDF, JPG or PNG of up to 5 MB.');
      const bytes=Buffer.from(f.base64,'base64');
      check(bytes.length<=5242880 && bytes.toString('base64')===f.base64,'An attached file is over 5 MB or was damaged while uploading. Attach it again.');
      const mime=bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'image/png':bytes.subarray(0,3).toString('hex')==='ffd8ff'?'image/jpeg':bytes.subarray(0,5).toString()==='%PDF-'?'application/pdf':null;
      check(mime,'Use a JPEG, PNG or PDF file.');
      check(typeof f.name==='string' && f.name.length<=160 && !/[\\/\x00-\x1f]/.test(f.name),'Use a valid filename.');
      const id=randomUUID();
      db.prepare('INSERT INTO entry_review_files VALUES(?,?,?,?,?)').run(id,doc.id,f.name,mime,bytes);
      return {id,name:f.name};
    });
  }
  function collect(doc,input) {
    check(input && typeof input==='object','Supply the entry fields.');
    if(doc.type==='E1') check(input.unit===undefined || input.unit==='Litre','Unit must be Litre for a diesel indent.');
    const data={};
    for (const field of formOf(doc,input).fields) {
      const value=input[field.key] ?? field.default;
      if (value===undefined || value==='') continue;
      if (field.type==='file') data[field.key]=files(doc,field.key,value);
      else if (doc.type==='E3' && field.key==='references') {
        const text=typeof value==='string'?value:JSON.stringify(value);
        check(typeof text==='string' && text.length<=20000,'Choose up to 50 payment references.');
        data[field.key]=text;
      }
      else { check(['string','number'].includes(typeof value) && String(value).length<=2000,field.label+': enter text of up to 2,000 characters.'); data[field.key]=value; }
    }
    return data;
  }
  function calculate(doc) { return evaluate(doc,all(),moves(),policyFor(doc.site, doc.day),siteConfig(doc.type,doc.site,doc.day)); }
  function paymentContext(actor,{id,day}={}) {
    check(!id || uuid.test(id),'Choose a valid payment advice.');
    const doc=id?get(id)??fresh('E3',actor,id):fresh('E3',actor);
    check(doc.type==='E3' && ['Draft','Returned'].includes(doc.status),'Only a draft or returned payment advice can be changed.');
    checkMaker(doc,actor);
    check(validDate(day) && day<=dayFor(actor.site),'Choose a valid payment advice date.');
    check((doc.rev>0&&day===doc.day)||day>=earliestDayFor('E3',dayFor(actor.site)),tooOldFor('E3',dayFor(actor.site)));
    siteConfig('E3',actor.site,day);
    return {...doc,day};
  }
  // A payment advice may pay its vendor's references at other sites, but only those where its maker prepares payments.
  function checkPaymentSites(doc,actor) {
    for (const site of adviceSites(doc,all())) if (site!==doc.site) check(paymentActor(actor,site),'You do not prepare payments at '+site+', so its bills and purchase orders cannot go on this advice. Choose a posted bill or purchase order of a site where you prepare payments.');
  }
  function previewPayment(actor,body) {
    const doc=paymentContext(actor,body);
    doc.data=validateFields(definition('E3',actor.site),body.data??{});
    checkPaymentSites(doc,actor);
    return calculate(doc);
  }
  function stampReading(doc,body,now) {
    if (!calendarFor || !['E11','E15'].includes(doc.type)) return;
    const calendar = calendarFor(doc.site);
    const raw = body.data?.readingTime;
    let at = raw ? readingMoment(raw) : null;
    if (raw) check(at && at<=now && calendar.day(at)===doc.day,'Use a reading time within the selected business day.');
    else if (raw===undefined && doc.readingAt) at=new Date(doc.readingAt);
    else {
      const queued=Number.isSafeInteger(body.queued) ? new Date(body.queued) : now;
      if (Number.isFinite(queued.getTime()) && queued<=now && calendar.day(queued)===doc.day) at=queued;
    }
    if (at && calendar.day(at)===doc.day) {
      doc.readingAt=at.toISOString();
      doc.shift=calendar.shift(at) ?? undefined;
    } else {
      delete doc.readingAt;
      delete doc.shift;
    }
  }
  function autoGrn(source) {
    const gate=get(source.data.gate),po=get(gate.data.po);
    const doc=fresh('E7',{site:source.site,id:'Pulse'});
    Object.assign(doc,{maker:'Pulse',role:'System',day:source.day,status:'Posted',data:{gate:gate.id,po:po.id,inspection:source.type==='E6'?source.id:all().find(r=>r.type==='E6'&&r.data.gate===gate.id&&r.status==='Posted')?.id,source:source.id}});
    const fromTank=source.type==='E6';
    const storage=fromTank ? (siteFor?source.data.tank:review.tank.label)
      : (siteFor ? [...new Set(all().filter(row=>row.type==='E10B'&&row.status==='Posted'&&row.data.gate===gate.id).map(row=>row.data.bowser))] : review.bowser.label);
    const price=siteFor ? { vat:po.result.vat, invoiceDiscount:po.result.invoiceDiscount, postSaleDiscount:po.result.postSaleDiscount,
      shortageRate:po.result.shortageRate, rateRef:po.result.rateRef } : {};
    doc.result={ ...source.result,...price,generateGRN:false,approvals:[],supplier:po.data.supplier,invoice:gate.data.invoice,rate:po.result.rate,freight:po.result.freight,
      landed:po.result.landed,basis:po.data.basis,shortageParty:po.result.shortageParty,stockBookedTo:storage };
    assignNumber(doc);
    if (fromTank) book(doc,[{storage,litres:doc.result.accepted}]);
    persist(doc,'Pulse','GRN generated');
    if (doc.result.shortage>0&&!siteFor) {
      const debit=fresh('E9',{site:doc.site,id:doc.site+'-'+roleKey('Accounts Executive'),profile:roleKey('Accounts Executive')});
      debit.day=doc.day; debit.data={grn:doc.id}; persist(debit,'Pulse','Debit note opened for shortage');
    }
  }
  // The purchase entry of a posted GRN: a Journal voucher made by Pulse at the GRN's site (Example A).
  function purchaseVoucher(grn) {
    const made=grnVoucher(grn);
    if (made.missing) return;
    const now=new Date();
    const doc={id:randomUUID(),type:'E21',site:made.site,maker:'Pulse',role:'System',createdBy:'Pulse',createdByRole:'Auto · GRN',day:made.day,created:now.toISOString(),rev:0,status:'Posted',number:'',data:made.data,result:made.result,stage:0};
    assignNumber(doc);
    persist(doc,'Pulse','Purchase voucher for the GRN '+formatIndentNumber(grn.number));
    grn.result.voucher={id:doc.id,number:formatIndentNumber(doc.number)};
  }
  // The vouchers of a passed Purchase Bill: the purchase voucher, and the TDS voucher made from it. Posted by Pulse on the
  // bill's pass date at the bill's site; their numbers are kept on the bill. Returns a note for the bill's history.
  function purchaseBillVouchers(bill) {
    if (bill.result.voucher) return '';
    const grn=get(bill.data.grn), made=billVouchers(bill,grn,all().filter(row=>row.type==='E21'));
    if (made.missing) return 'Purchase voucher not made: '+made.missing+'. Pass it as a Voucher by hand.';
    const post=(part,role,text)=>{
      const now=new Date();
      const doc={id:randomUUID(),type:'E21',site:part.site,maker:'Pulse',role:'System',createdBy:'Pulse',createdByRole:role,day:part.day,created:now.toISOString(),rev:0,status:'Posted',number:'',data:part.data,result:part.result,stage:0};
      assignNumber(doc); persist(doc,'Pulse',text); return {id:doc.id,number:formatIndentNumber(doc.number)};
    };
    const billNo=formatIndentNumber(bill.number);
    bill.result.voucher=post(made.purchase,'Auto · Purchase Bill','Purchase voucher for the Purchase Bill '+billNo);
    if (made.tds) {
      made.tds.data.autoRef=bill.result.voucher.number;
      bill.result.tdsVoucher=post(made.tds,'Auto · Purchase voucher','TDS voucher for the Purchase Bill '+billNo+', made from '+bill.result.voucher.number);
    }
    return 'Purchase voucher '+bill.result.voucher.number+(bill.result.tdsVoucher?' and TDS voucher '+bill.result.tdsVoucher.number:'')+(made.tdsMissing?' · TDS not on the voucher: '+made.tdsMissing:'');
  }
  // GRNs posted before their vouchers were made automatically get them once, dated on the GRN's own date, so GR/IR
  // holds every GRN's credit for its Purchase Bill to clear. Runs before the bills' vouchers, which read it.
  function backfillGrnVouchers() {
    const waiting=all().filter(row=>row.type==='E7'&&row.status==='Posted'&&!row.result?.voucher).map(row=>get(row.id));
    for (const grn of waiting) {
      try {
        db.exec('BEGIN IMMEDIATE');
        purchaseVoucher(grn);
        if (grn.result.voucher) persist(grn,'Pulse','Purchase voucher '+grn.result.voucher.number+' made for this earlier GRN');
        db.exec('COMMIT');
      } catch (error) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } console.error('Diesel could not delete '+number+':',error?.message??error); }
    }
  }
  // Purchase Bills passed before their vouchers were made automatically get them once, dated on their pass date.
  function backfillBillVouchers() {
    // A bill whose vouchers cannot be made yet is tried again at the next start, once what was missing is there.
    const waiting=all().filter(row=>row.type==='E8'&&row.status==='Posted'&&row.data?.location!==undefined&&!row.result?.voucher).map(row=>get(row.id));
    for (const bill of waiting) {
      try {
        db.exec('BEGIN IMMEDIATE');
        const note=purchaseBillVouchers(bill);
        if (bill.result.voucher) { delete bill.result.voucherNote; persist(bill,'Pulse',note); }
        else if (bill.result.voucherNote!==note) { bill.result.voucherNote=note; persist(bill,'Pulse',note); }
        db.exec('COMMIT');
      } catch { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } }
    }
  }
  // Purchase Bills passed when TDS had a voucher of its own: the TDS lines move onto the bill's purchase voucher, once,
  // and the separate TDS voucher is superseded, so every bill has one voucher.
  function mergeBillTdsVouchers() {
    const waiting=all().filter(row=>row.type==='E8'&&row.status==='Posted'&&row.result?.voucher?.id&&row.result?.tdsVoucher?.id).map(row=>get(row.id));
    for (const bill of waiting) {
      try {
        db.exec('BEGIN IMMEDIATE');
        const purchase=get(bill.result.voucher.id), tds=get(bill.result.tdsVoucher.id);
        if (purchase&&tds&&tds.status==='Posted'&&Array.isArray(tds.data?.lines)) {
          const lines=[...(purchase.data.lines??[]),...tds.data.lines];
          const total=Math.round(lines.filter(row=>row.side==='Dr').reduce((sum,row)=>sum+Number(row.amount||0),0)*100)/100;
          purchase.data={...purchase.data,lines,narration:[purchase.data.narration,tds.data.narration].filter(Boolean).join(' · ')};
          purchase.result={...purchase.result,lines,total};
          persist(purchase,'Pulse','TDS lines of '+formatIndentNumber(tds.number)+' moved onto this voucher, so the Purchase Bill '+formatIndentNumber(bill.number)+' has one voucher');
          tds.status='Superseded'; tds.result={...tds.result,mergedInto:{id:purchase.id,number:formatIndentNumber(purchase.number)}};
          persist(tds,'Pulse','Merged into '+formatIndentNumber(purchase.number)+', the one voucher of the Purchase Bill '+formatIndentNumber(bill.number));
          bill.result.mergedTdsVoucher=bill.result.tdsVoucher; delete bill.result.tdsVoucher;
          persist(bill,'Pulse','TDS voucher '+formatIndentNumber(tds.number)+' merged into '+formatIndentNumber(purchase.number));
        }
        db.exec('COMMIT');
      } catch (error) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } console.error('Diesel could not merge the TDS voucher of '+(bill.number??bill.id)+':',error?.message??error); }
    }
  }
  // Payment advices paid before payment vouchers took their present form (one voucher per advice, TDS on it, branch
  // accounting for other sites' bills, the narration pattern): their Pulse-made voucher is rebuilt in place, once,
  // keeping its number; any extra per-site vouchers and the separate advance TDS journal are superseded.
  const paymentLayout=2;
  function rebuildPaymentVouchers() {
    const waiting=all().filter(row=>row.type==='E3'&&row.status==='Posted'&&(row.result?.utr||row.result?.confirmedAt)&&row.result?.paymentVoucher?.id&&row.result?.paymentLayout!==paymentLayout).map(row=>get(row.id));
    for (const advice of waiting) {
      try {
        db.exec('BEGIN IMMEDIATE');
        const made=paymentVouchers(advice)[0], main=get(advice.result.paymentVoucher.id);
        if (made&&main&&main.createdBy==='Pulse'&&main.status==='Posted') {
          const number=formatIndentNumber(main.number);
          main.data={...main.data,...made.data}; main.result={...main.result,...made.result}; main.day=made.day??main.day;
          persist(main,'Pulse','Rebuilt as the one payment voucher of '+formatIndentNumber(advice.number)+' (TDS, branch accounting and narration)');
          const extra=(advice.result.paymentVouchers??[]).filter(row=>row.id!==main.id).map(row=>get(row.id)).filter(Boolean);
          const hasTds=made.result.lines.some(line=>line.tds), tds=hasTds&&advice.result.tdsVoucher?.id?get(advice.result.tdsVoucher.id):null;
          for (const old of [...extra,...(tds?[tds]:[])]) {
            if (old.status!=='Posted') continue;
            old.status='Superseded'; old.result={...old.result,mergedInto:{id:main.id,number}};
            persist(old,'Pulse','Merged into '+number+', the one payment voucher of '+formatIndentNumber(advice.number));
          }
          if (extra.length) advice.result.mergedPaymentVouchers=advice.result.paymentVouchers;
          delete advice.result.paymentVouchers;
          if (tds) { advice.result.mergedTdsVoucher=advice.result.tdsVoucher; delete advice.result.tdsVoucher; }
          advice.result.paymentVoucher={id:main.id,number,site:main.site};
        }
        advice.result.paymentLayout=paymentLayout;
        persist(advice,'Pulse','Payment voucher brought to the present layout');
        db.exec('COMMIT');
      } catch (error) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } console.error('Diesel could not rebuild the payment voucher of '+(advice.number??advice.id)+':',error?.message??error); }
    }
  }
  // The accounting entry of a saved Debit note: a Debit Note voucher made by Pulse at the note's site.
  function noteVoucher(note) {
    const made=debitNoteVoucher(note);
    if (made.missing) { note.result.voucherNote='No voucher: '+made.missing+'.'; return; }
    const doc={id:randomUUID(),type:'E21',site:made.site,maker:'Pulse',role:'System',createdBy:'Pulse',createdByRole:'Auto · Debit Note',day:made.day,created:new Date().toISOString(),rev:0,status:'Posted',number:'',data:made.data,result:made.result,stage:0};
    assignNumber(doc);
    persist(doc,'Pulse','Voucher for the Debit Note '+formatIndentNumber(note.number));
    note.result.voucher={id:doc.id,number:formatIndentNumber(doc.number)};
  }
  // The accounting entry of a posted Stock Journal: a Journal voucher made by Pulse at the journal's site.
  function journalVoucher(journal) {
    const made=stockJournalVoucher(journal);
    if (made.missing) return;
    const now=new Date();
    const doc={id:randomUUID(),type:'E21',site:made.site,maker:'Pulse',role:'System',createdBy:'Pulse',createdByRole:'Auto · Stock Journal',day:made.day,created:now.toISOString(),rev:0,status:'Posted',number:'',data:made.data,result:made.result,stage:0};
    assignNumber(doc);
    persist(doc,'Pulse','Voucher for the Stock Journal '+formatIndentNumber(journal.number));
    journal.result.voucher={id:doc.id,number:formatIndentNumber(doc.number)};
  }
  // The accounting entry of a posted Vehicle fuel issue: a Consumption voucher made by Pulse at the issue's site.
  function issueVoucher(issue) {
    if (issue.result?.voucher) return;
    const charged=isChargeable(issue), made=charged?chargeableVoucher(issue):consumptionVoucher(issue);
    if (made.missing) { issue.result.voucherNote='Consumption voucher not made: '+made.missing+'.'; return; }
    const doc={id:randomUUID(),type:'E21',site:made.site,maker:'Pulse',role:'System',createdBy:'Pulse',createdByRole:charged?'Auto · Diesel Chargeable Issue':'Auto · Vehicle fuel issue',day:made.day,created:new Date().toISOString(),rev:0,status:'Posted',number:'',data:made.data,result:made.result,stage:0};
    assignNumber(doc);
    persist(doc,'Pulse','Consumption voucher for the '+byId[issue.type].name+' '+formatIndentNumber(issue.number));
    issue.result.voucher={id:doc.id,number:formatIndentNumber(doc.number)}; delete issue.result.voucherNote;
  }
  // The vouchers of a passed Freight Advice: the freight Journal voucher and, for a shortage, the debit note. Posted by
  // Pulse on the advice's posting date at its site; their numbers are kept on the advice.
  function freightVouchers(advice) {
    const made=freightAdviceVouchers(advice), number=formatIndentNumber(advice.number);
    if (made.missing) { advice.result.voucherNote='Freight voucher not made: '+made.missing+'.'; return; }
    const post=(part,role,text)=>{
      const doc={id:randomUUID(),type:'E21',site:part.site,maker:'Pulse',role:'System',createdBy:'Pulse',createdByRole:role,day:part.day,created:new Date().toISOString(),rev:0,status:'Posted',number:'',data:part.data,result:part.result,stage:0};
      assignNumber(doc); persist(doc,'Pulse',text); return {id:doc.id,number:formatIndentNumber(doc.number)};
    };
    if (made.freight) advice.result.voucher=post(made.freight,'Auto · Freight Advice','Freight voucher for the Freight Advice '+number);
    if (made.debitNote) advice.result.debitNote=post(made.debitNote,'Auto · Freight Advice','Debit note for the shortage on the Freight Advice '+number);
    // The transporter's debit note (a PDF, numbered as the freight voucher) and its email, drafted to the Account Master email.
    const note=freightDebitNote(advice);
    if (note) { const mail=debitNoteMail(note); advice.result.transporterDebitNote={number:note.number,amount:note.amount,day:note.day,language:note.language,
      mail:{to:mail.to,subject:mail.subject,status:mail.status,draftedAt:new Date().toISOString()}}; }
  }
  // The branch entry of an Inter Unit Transfer step, posted as a Voucher by Pulse at the site whose books it belongs to.
  function branchVoucher(source,step) {
    const made=transferVoucher(source,step);
    if (made.missing) return 'Branch voucher not made: the Account Master has no account '+made.missing+'. Add it and pass this entry as a Voucher by hand.';
    const now=new Date();
    const doc={id:randomUUID(),type:'E21',site:made.site,maker:'Pulse',role:'System',createdBy:'Pulse',createdByRole:'Auto · Inter Unit Transfer',day:made.day,created:now.toISOString(),rev:0,status:'Posted',number:'',data:made.data,result:made.result,stage:0};
    assignNumber(doc);
    persist(doc,'Pulse','Branch voucher for the Inter Unit Transfer '+formatIndentNumber(source.number));
    source.result[step].voucher={id:doc.id,number:formatIndentNumber(doc.number)};
    return (step==='dispatch'?'Sale':'Journal')+' voucher '+formatIndentNumber(doc.number)+' at '+made.data.location;
  }
  function correct(doc) {
    const original=get(doc.data.target);
    check(original?.status==='Posted','Original has already been revised.');
    checkLocks(original);
    const dependent=all().some(r=>r.id!==doc.id && !['Draft','Returned','Superseded'].includes(r.status)
      && (Object.values(r.data).includes(original.id) || r.result.sources?.includes(original.id)));
    check(!dependent,'A downstream entry already uses this version. Resolve it before correcting.');
    const replacement={...original,id:randomUUID(),rev:0,number:'',data:{...original.data,[doc.data.field]:doc.data.value},replaces:original.id};
    if (replacement.type==='E1') replacement.data.requiredBy=requiredDays(replacement.data.requiredBy,replacement.day);
    if (replacement.type==='E14' && ['rate','litres'].includes(doc.data.field)) replacement.data.total=money(Number(replacement.data.rate)*Number(replacement.data.litres));
    replacement.data=validateFields(formOf(replacement),replacement.data);
    original.status='Superseded'; persist(original,doc.maker,'Reversed by '+doc.number);
    book(original,(original.result.moves??[]).map(m=>({...m,litres:-m.litres})));
    replacement.result=calculate(replacement); book(replacement,replacement.result.moves); assignNumber(replacement);
    persist(replacement,doc.maker,'Corrected version'); doc.result.replacement=replacement.id;
  }
  // PO amendment. Amend PO opens the approved order's form with every field editable; the amendment is a purchase order
  // of its own (number of the order and -A1, -A2…) that goes through the same approvals. Until it is approved the order
  // stands as it was; once approved, the order takes the amended details and figures (same record, so its schedules,
  // GRNs, bills and payments follow it), the earlier version is kept in its amendment history, and the amendment closes.
  function openAmendment(doc) {
    return all().find(row=>row.id!==doc.id&&row.type==='E2'&&row.data?.amendOf===doc.data.amendOf&&['Awaiting approval'].includes(row.status));
  }
  function amendmentNumber(doc) {
    const order=get(doc.data.amendOf);
    check(order&&order.type==='E2'&&order.status==='Posted','The purchase order being amended is not approved. Only an approved purchase order can be amended.');
    check(!order.data?.amendOf,'Amend the purchase order itself, not one of its amendments.');
    const open=openAmendment(doc);
    check(!open,'Amendment '+formatIndentNumber(open?.number||'')+' of this purchase order is awaiting approval. Approve or return it before making another.');
    if (!doc.number||!doc.result?.amendment) { const no=(Number(order.amendmentNo)||0)+1; doc.number=order.number+'-A'+no; doc.amendmentNo=no; }
  }
  function checkAmendment(doc) {
    const order=get(doc.data.amendOf), shown=v=>'₹ '+Number(v).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}), litres=v=>Number(v).toLocaleString('en-IN')+' L';
    const live=row=>!['Draft','Returned','Superseded','Rejected','Cancelled'].includes(row.status);
    const received=all().filter(row=>row.type==='E7'&&live(row)&&row.data?.po===order.id).reduce((sum,row)=>sum+(Number(row.result?.received)||0),0);
    check(!(Number(doc.result.litres)<received),'The amended quantity '+litres(doc.result.litres)+' is less than the '+litres(received)+' already received on this order.');
    const paid=all().filter(row=>row.type==='E3'&&live(row)).reduce((sum,row)=>sum+(row.result?.allocations??[]).filter(item=>item.po===order.id||item.reference===order.id).reduce((s,item)=>s+(Number(item.amount)||0),0)+(row.data?.po===order.id&&!(row.result?.allocations??[]).length?Number(row.result?.amount)||0:0),0);
    check(!(Number(doc.result.value)+1<paid),'The amended PO amount '+shown(doc.result.value)+' is less than the '+shown(paid)+' already paid or in payment on this order.');
    doc.result={...doc.result,amendment:{of:order.id,number:formatIndentNumber(order.number),no:doc.amendmentNo??((Number(order.amendmentNo)||0)+1),reason:String(doc.data.amendReason??'').trim(),
      before:{value:order.result.value,litres:order.result.litres}}};
  }
  function applyAmendment(doc) {
    const order=get(doc.data.amendOf), now=new Date().toISOString();
    check(order&&order.status==='Posted','The purchase order being amended is no longer approved.');
    const { amendOf: _of, amendReason: _why, ...data }=doc.data, { amendment, approvals, ...result }=doc.result;
    order.amendments=[...(order.amendments??[]),{no:amendment.no,number:formatIndentNumber(doc.number),amendment:doc.id,reason:amendment.reason,at:now,by:doc.createdBy??doc.maker,
      before:{data:order.data,result:order.result},after:{value:result.value,litres:result.litres}}];
    order.data={...data}; order.result={...result,approvals:order.result.approvals??approvals,...(order.result.schedule?{schedule:order.result.schedule}:{}),amended:{no:amendment.no,at:now,amendment:doc.id,number:formatIndentNumber(doc.number)}};
    order.amendmentNo=amendment.no;
    amendSchedule(order);
    persist(order,doc.createdBy??doc.maker,'Amended by '+formatIndentNumber(doc.number)+(amendment.reason?' · '+amendment.reason:''));
    doc.status='Superseded'; doc.result={...doc.result,appliedTo:{id:order.id,number:formatIndentNumber(order.number)}};
  }
  // A Vehicle fuel issue, or diesel charged to an outside transporter: made, held for the office, edited and posted alike.
  const issueDoc = doc => isFuelIssue(doc) || isChargeable(doc);
  function finish(doc) {
    if (doc.type==='E2'&&doc.data?.amendOf) { applyAmendment(doc); return; }
    // With people on the Payment approver list, an advice waits for their OTPs before it reaches Treasury.
    if (doc.type==='E3' && !doc.result.paymentApprovedBy && holdPayment(doc)) { doc.status='Awaiting approval'; return; }
    if (doc.type==='E3') { doc.status='Awaiting Treasury';doc.result.bankFileAt=new Date().toISOString(); return; }
    // With people on the GRN approver list, a GRN waits for one of their OTPs before its diesel goes into stock.
    if (doc.type==='E7' && !doc.result.grnApprovedBy && holdGrn(doc)) { doc.status='Awaiting approval'; return; }
    book(doc,doc.result.moves);
    if (doc.type==='E12') { doc.status='In transit';return; }
    // A request for diesel waits for the sending site; nothing is posted until the diesel is received.
    if (doc.type==='E19') { doc.status='Requested';return; }
    doc.status='Posted';
    if (doc.type==='E7') purchaseVoucher(doc);
    if (doc.type==='E22') journalVoucher(doc);
    if (doc.type==='E23') noteVoucher(doc);
    if (doc.type==='E2') orderSchedule(doc);
    if (doc.type==='E4' && !doc.result.auto) retireOrderSchedule(doc);
    if (issueDoc(doc)) issueVoucher(doc);
    if (doc.type==='E9' && isFreightAdvice(doc)) freightVouchers(doc);
    if (doc.type==='E8' && doc.data.location!==undefined) { check(!doc.data.passDate||!closed(doc.site,doc.data.passDate),'The month of the Purchase Bill Posting Date is closed. Choose a later date.'); const note=purchaseBillVouchers(doc); if (!doc.result.voucher) doc.result.voucherNote=note; }
    if (doc.result.generateGRN) autoGrn(doc);
    if (doc.type==='E16') correct(doc);
  }
  // The person behind a signed-in site role: the Employee Master name Pulse gives, else the account's name.
  const personOf=actor=>{ const name=String(actor?.employee?.name??actor?.requestedBy??actor?.person?.name??'').trim().slice(0,200); return name||null; };
  // A step saved before names were kept shows its site role ("Site In-charge · Sasti") instead of the role's ID.
  const roleName=id=>{ const m=/^(.+)-entry-(\d+)$/.exec(String(id??'')); return m&&roles[Number(m[2])]?roles[Number(m[2])]+' · '+m[1]:id; };
  // A site role's ID ("Jayant-entry-0") is shared by everyone working in that role, so it names no single person: no name
  // is kept or guessed for it. A record saved without Created By shows none, and an old step shows its site role.
  const sharedId=id=>/-entry-(?:\d+|deputy)$/.test(String(id??''));
  // Names already written are remembered, so a visit writes to the database only when a name is new or has changed.
  const namesKept=new Map(), saveName=db.prepare('INSERT INTO entry_review_people VALUES(?,?) ON CONFLICT(actor) DO UPDATE SET name=excluded.name');
  const keepName=(id,name)=>{ id=String(id??'').trim(); name=String(name??'').trim().slice(0,200);
    if (!id || !name || sharedId(id) || name===id || name==='Pulse' || id==='Pulse' || namesKept.get(id)===name) return;
    saveName.run(id,name); namesKept.set(id,name); };
  const rememberName=actor=>keepName(actor?.id,personOf(actor));
  const findName=db.prepare('SELECT name FROM entry_review_people WHERE actor=?');
  const knownName=id=>sharedId(id) ? undefined : namesKept.get(String(id??'')) ?? findName.get(String(id??''))?.name;
  // Learn names from the records already saved: each maker ID with the Created By name saved with it, oldest first.
  function learnNames() {
    const rows=db.prepare('SELECT document FROM entry_review_docs ORDER BY rowid').all().map(unpack);
    for (const doc of rows) if (doc?.maker && doc.createdBy) keepName(doc.maker,doc.createdBy);
    for (const row of db.prepare('SELECT actor,person FROM entry_review_history WHERE person IS NOT NULL ORDER BY seq').all()) keepName(row.actor,row.person);
  }
  function write(id,actor,body,channel='Pulse web') {
    rememberName(actor);
    const nested = db.isTransaction;
    db.exec(nested ? 'SAVEPOINT entry_write' : 'BEGIN IMMEDIATE');
    const commit = () => db.exec(nested ? 'RELEASE entry_write' : 'COMMIT');
    try {
      if (body.token) {
        check(uuid.test(body.token),'Invalid request identifier.');
        const previous=db.prepare('SELECT doc,actor FROM entry_review_requests WHERE token=?').get(body.token);
        if (previous) {
          check(previous.doc===id && previous.actor===actor.id,'Request identifier already used.');
          const saved=read(id,actor.site,actor);commit();return saved;
        }
      }
      const doc=get(id)??fresh(body.type,actor,id);
      check(openTo(doc,actor),'Entry unavailable for this site.');
      check(Number.isInteger(body.rev) && body.rev===doc.rev,'This entry has changed. Reopen it before continuing.');
      const action=body.action,role=entryRole(actor);
      const now = new Date();
      let log=action, placeWas=null, fuelWas=null;
      // An approved indent changed after Edit: only now is it reopened, and saving sends it for approval again. Leaving the
      // form without saving leaves it approved as it was.
      if (action==='Save indent' && doc.type==='E1' && doc.status==='Posted' && body.reopen===true) {
        const refusal=changeRefusal(doc,actor,{admin:body.admin===true,verb:'edited'});
        check(!refusal,refusal);
        checkLocks(doc);
        // The indent as it was approved, so the new approval request can say what changed.
        const was=indentFormData(doc), previous={litres:Number(doc.result?.requested??was.litres),sanctioned:doc.result?.sanctioned,approvedBy:doc.result?.approvedBy,approvedAt:doc.result?.approvedAt,
          sanctionQuantity:was.sanctionQuantity,requiredBy:was.requiredBy,requiredDate:indentDueDate({...doc,data:was}),reason:was.reason,remarks:was.remarks,day:doc.day};
        if (doc.result) { if (doc.result.sanctioned!=null && doc.data?.sanctionQuantity==null) doc.data={...doc.data,sanctionQuantity:doc.result.sanctioned};
          doc.result={...doc.result,litres:doc.result.requested??doc.result.litres,approvedBy:undefined,sanctioned:undefined,previousSanction:doc.result.sanctioned}; }
        doc.result={...doc.result,previous,editedBy:actor.employee?.name??actor.requestedBy??actor.name??actor.id,editedAt:new Date().toISOString()};
        if (doc.maker!==actor.id) { doc.result={...doc.result,editedFrom:doc.maker}; doc.maker=actor.id; }
        doc.status='Draft'; doc.stage=0; doc.reopened=true;
      }
      // A Vehicle fuel issue changed after Edit: only this save takes the earlier one out of the books, so its stock and its
      // Consumption voucher stay until the changed one is posted in the same step. A refused save leaves it as it was.
      if (action==='Submit' && body.reopen===true && doc.rev>0 && issueDoc(doc) && ['Posted','Draft',pendingPosting].includes(doc.status)) {
        const refusal=changeRefusal(doc,actor,{verb:'edited'});
        check(!refusal,refusal);
        checkLocks(doc);
        if (isFuelIssue(doc)) placeWas=placeOf(doc); fuelWas={status:doc.status,day:doc.day,data:doc.data};
        releaseFuelIssue(doc,actor,'Edited');
        doc.maker=actor.id; doc.status='Draft'; doc.stage=0; log='Edited and saved';
      }
      if (action==='Save draft' || action==='Submit' || action==='Save indent') {
        const saveIndent=action==='Save indent';
        check(!saveIndent || doc.type==='E1','Save indent is only available for Diesel indent.');
        checkMaker(doc,actor);
        // The person who first saves a record is kept as its creator, whoever opens it later.
        if (!doc.createdBy) { const by=actor.employee?.name??actor.requestedBy; if (by) doc.createdBy=String(by).slice(0,200); }
        // Who saved a payment advice last: they, too, type its OTP.
        if (doc.type==='E3'&&actor.login) doc.savedLogin=String(actor.login).trim().toLowerCase();
        if (doc.type==='E3'&&!doc.paymentPreparer) doc.paymentPreparer=actor.employee?{...actor.employee}:{name:String(actor.requestedBy??actor.name??actor.id).slice(0,200)};
        // Who asked for the diesel: their Employee Master name and ID, or their signed-in Pulse name when no one employee matches.
        if (doc.type==='E1' && !doc.requester && !doc.requestedBy) {
          if (actor.employee) doc.requester={empId:actor.employee.empId,name:actor.employee.name};
          else if (actor.hosted) { const name=String(actor.requestedBy||actor.login||'').trim().slice(0,200); if (name) doc.requestedBy=name; }
        }
        // Once approved, an entry is final: nobody can change it, whichever entry it is.
        check(!(doc.status==='Posted' && doc.rev>0),'The '+byId[doc.type].name+(doc.number?' '+formatIndentNumber(doc.number):'')+' is approved and cannot be edited.');
        check((saveIndent?['Draft','Returned','Saved','Awaiting approval']:['Draft','Returned']).includes(doc.status),(doc.number?'The '+byId[doc.type].name+' '+formatIndentNumber(doc.number):'This entry')+' is already submitted and cannot be changed.');
        check(validDate(body.day) && body.day<=dayFor(doc.site,now),'Choose today’s business date or an earlier date.');
        // A new entry, or a changed date, must fall within the last three days (a Payment advice: from its opened date).
        // A saved entry keeps the date it has.
        check((doc.rev>0 && body.day===doc.day) || body.day>=earliestDayFor(doc.type,dayFor(doc.site,now)),tooOldFor(doc.type,dayFor(doc.site,now)));
        const config=siteConfig(doc.type,doc.site,body.day);
        doc.day=body.day;checkLocks(doc);doc.data=collect(doc,body.data);
        // A Stock Journal is never saved, as a draft or posted, without its supporting document.
        if (doc.type==='E22') check(Array.isArray(doc.data.attachments)&&doc.data.attachments.length,'Attach the supporting document for this Stock Journal (PDF, PNG or JPEG) before saving.');
        stampReading(doc,body,now);
        doc.status='Draft';
        if (action==='Submit' || saveIndent) {
          doc.data=validateFields(formOf(doc),doc.data);
          // Filed, and numbered, under the site of the Location on the form.
          if (!siteFor && homeSite(doc)!==doc.site) { doc.site=homeSite(doc); checkLocks(doc); }
          if (config) {
            const problem=reasonError(doc,config.reasons);
            check(!problem,problem);
          }
          if (siteFor && doc.type==='E11') doc.vehicleChecksVersion=1;
          if (siteFor && doc.type==='E8') doc.billChecksVersion=1;
          if (doc.type==='E1' && config && !doc.indentItem) doc.indentItem={...config.item};
          if (doc.type==='E3') checkPaymentSites(doc,actor);
          if (doc.type==='E2'&&doc.data.amendOf) amendmentNumber(doc);
          if (body.hold===true && issueDoc(doc)) doc.waits=true;
          doc.result=calculate(doc); delete doc.waits;
          // A GRN puts into a storage location no more than it can take: its capacity less the diesel already in it.
          if (doc.type==='E7'&&body.action!=='Save draft') {
            const room=storageRoom(doc.data.receivingSite??doc.site,all(),doc.id);
            for (const row of (()=>{ try { return Array.isArray(doc.data.storage)?doc.data.storage:JSON.parse(doc.data.storage||'[]'); } catch { return []; } })()) {
              const place=room.get(String(row.storage)), litres=Number(row.litres)||0;
              // The diesel is stored at the site that receives it: a storage location the master lists under another site is refused.
              check(place||!doc.data.receivingSite||!otherSiteStorage(String(row.storage)),'Storage location '+String(row.storage)+' is not at '+doc.data.receivingSite+', the Site chosen on this GRN, so the diesel cannot be stored there. Choose a storage location of '+doc.data.receivingSite+', or change the Site.');
              check(!place||place.room===null||litres<=place.room+0.005,String(row.storage)+' can take only '+place?.room?.toLocaleString('en-IN',{minimumFractionDigits:2})+' L now: capacity '+place?.capacity?.toLocaleString('en-IN')+' L less '+place?.held?.toLocaleString('en-IN',{minimumFractionDigits:2})+' L already in it.');
            }
          }
          if (doc.type==='E2'&&doc.data.amendOf) checkAmendment(doc);
          assignNumber(doc);doc.stage=0;
          if (saveIndent) {
            doc.result={...doc.result,approvals:[],telegramAllowed:false};
            doc.status='Saved';
          } else {
            // With people on the Payment approver list, their OTP is the one approval of a payment advice: no role steps first.
            if (doc.type==='E3' && holdPayment(doc)) doc.result={...doc.result,approvals:[],otpOnly:true};
            if (doc.result.approvals.length) doc.status='Awaiting approval';
            // A supervisor's fuel issue waits for the office, which posts it (postFuelIssue): no voucher until then.
            else if (body.hold===true && issueDoc(doc)) { doc.status=pendingPosting; delete doc.postedBy; }
            else finish(doc);
          }
        }
        if (doc.type==='E1') assignNumber(doc);
      } else if (action==='Edit' && doc.type!=='E2') {
        // The maker takes a saved entry back to change it. It keeps its number, and saving it runs its checks and approvals
        // again. Only the last stage of a chain can be reopened: see changeRefusal.
        const name=doc.number?'The '+byId[doc.type].name+' '+formatIndentNumber(doc.number):'This '+byId[doc.type].name;
        check(!issueDoc(doc),name+' was not opened for editing because this page is out of date. Refresh it and press Edit again.');
        check(doc.status!=='Draft',name+' is already open for editing. Change it on this page and save it.');
        const refusal=changeRefusal(doc,actor,{admin:body.admin===true,verb:'opened for editing'});
        check(!refusal,refusal);
        checkLocks(doc);
        // A Vehicle fuel issue reopened by another user opens as theirs to save; who first made it is kept.
        // homeId: this person's ID at the site the entry is filed under, where its form opens.
        if (doc.type==='E11') releaseFuelIssue(doc,actor,'Reopened for editing');
        const editor=actor.homeId??actor.id;
        if (homedTypes.includes(doc.type) && doc.maker!==editor) { doc.result={...doc.result,editedFrom:doc.maker}; doc.maker=editor; }
        // A reopened indent keeps its place in the indent list (as Draft) until it is saved again.
        if (doc.type==='E1') doc.reopened=true;
        doc.status='Draft';doc.stage=0;log='Reopened for editing';
      } else if (action==='Edit') {
        // The maker takes a purchase order back to change it while it still awaits approval. Saving it again asks for approval afresh.
        // An approved purchase order is final and cannot be edited.
        check(doc.type!=='E2' || doc.status!=='Posted','An approved purchase order cannot be edited.');
        check(doc.type==='E2' && doc.status==='Awaiting approval','Only a purchase order awaiting approval can be reopened for editing.');
        checkMaker(doc,actor);checkLocks(doc);
        doc.status='Draft';doc.stage=0;log='Reopened for editing';
      } else if (action==='Approve' || action==='Return') {
        check(mayApproveEntry(doc,actor),'This action belongs to another reviewer or stage.');
        checkLocks(doc);
        if (action==='Return') { check(typeof body.reason==='string' && body.reason.trim() && body.reason.length<=2000,'Give a return reason.'); doc.status='Returned';log+=' · '+body.reason.trim(); }
        else {
          const updated=calculate(doc);
          if (doc.result.amendment) updated.amendment=doc.result.amendment;
          check(JSON.stringify(updated)===JSON.stringify(doc.result),'Source balances or limits changed. Return this entry to the maker to recalculate.');
          doc.stage++;
          if (doc.stage===doc.result.approvals.length) finish(doc);
        }
      } else if (action==='Return to Accounts') {
        if (treasuryPeople) { const refusal=treasuryRefusal(doc,actor); check(!refusal,refusal); }
        else check(doc.type==='E3' && doc.status==='Awaiting Treasury' && role==='Treasury' && doc.site===actor.site && actor.id!==doc.maker,
          'Only Treasury can return an unpaid advice to Accounts.');
        check(typeof body.reason==='string' && body.reason.trim() && body.reason.length<=2000,'Give a reason to return this advice to Accounts.');
        doc.status='Returned';doc.stage=0;log+=' · '+body.reason.trim();
      } else if (action==='Treasury approve') {
        // The Treasury approval: one of its approvers passes the advice on to the person who pays it.
        const refusal=treasuryPeople?treasuryRefusal(doc,actor):'Treasury confirmation is unavailable.';
        check(!refusal,refusal);
        check(treasuryStep(doc)==='approve','This payment advice already has its Treasury approval.');
        checkLocks(doc);
        // Treasury chooses how it is paid; the person who pays may still change the mode and the bank.
        const plan={mode:String(body.paymentMode??'').trim(),bank:String(body.paymentBank??'').trim(),notes:String(body.paymentNotes??'').trim()};
        check(['RTGS','NEFT','IMPS','Cheque'].includes(plan.mode),'Choose the payment mode: RTGS, NEFT, IMPS or Cheque.');
        check(plan.bank,'Enter the paying bank: the bank ledger the payment voucher credits.');
        check(plan.bank.length<=160 && plan.notes.length<=2000,'Payment bank or notes are too long.');
        doc.result={...doc.result,treasuryPlan:plan,treasuryApprovedBy:personOf(actor)??actor.login,treasuryApprovedLogin:String(actor.login).trim().toLowerCase(),treasuryApprovedAt:now.toISOString()};
        doc.status='Awaiting payment';log='Treasury approved · '+plan.mode+' from '+plan.bank;
      } else if (action==='Confirm UTR') {
        if (treasuryPeople) { const refusal=treasuryRefusal(doc,actor); check(!refusal,refusal); check(treasuryStep(doc)==='pay','This payment advice needs its Treasury approval first.'); }
        else check(doc.status==='Awaiting Treasury' && role==='Treasury' && doc.site===actor.site && actor.id!==doc.maker,'Treasury confirmation is unavailable.');
        checkLocks(doc);
        if(doc.result.allocations) {
          const current=calculate(doc);
          check(current.amount===doc.result.amount&&current.tds===doc.result.tds&&current.net===doc.result.net,
            'Reference balances or deduction rules changed after approval. Ask Accounts to review this advice before confirming payment.');
        }
        const utr=String(body.utr??'').trim().toUpperCase();
        // The one who releases the payment need not type anything: an empty UTR stays empty, an empty date is today, and an
        // empty mode or bank is the one chosen at the Treasury approval. What is typed is still checked.
        check(!utr || (/^[A-Z0-9-]{5,40}$/.test(utr) && !all().some(r=>r.result.utr===utr)),'Enter a valid unique UTR, or leave the box empty.');
        const today=dayFor(doc.site,now), given=String(body.paymentDate??'').trim();
        body={...body,paymentDate:given||(today>=doc.day?today:doc.day)};
        check(validDate(body.paymentDate) && body.paymentDate>=doc.day && (!given||body.paymentDate<=today),'The Ch/Ref date must be on or after the advice date and cannot be in the future.');
        const agreed=doc.result.treasuryPlan??{};
        const paymentMode=String(body.paymentMode??'').trim()||String(agreed.mode??doc.data.mode??'').trim(),paymentBank=String(body.paymentBank??'').trim()||String(agreed.bank??doc.data.bank??'').trim(),paymentNotes=String(body.paymentNotes??'').trim();
        // Every box of the Treasury window but the notes and the evidence is needed (no bank charges box any more), so the payment always reaches the Ledger with its proof.
        check(['RTGS','NEFT','IMPS','Cheque'].includes(paymentMode),'Choose the payment mode: RTGS, NEFT, IMPS or Cheque.');
        check(paymentBank,'Enter the paying bank: the bank ledger the payment voucher credits. Without it the payment cannot be booked.');
        check(paymentBank.length<=160 && paymentNotes.length<=2000,'Payment bank or notes are too long.');
        // What was changed after the Treasury approval stays in the history.
        if (doc.result.treasuryPlan) for (const [name,was,is] of [['Payment mode',doc.result.treasuryPlan.mode,paymentMode],['Paying bank',doc.result.treasuryPlan.bank,paymentBank]])
          if (was!==is) log+=' · '+name+' changed from '+was+' to '+is;
        const bankCharges=body.bankCharges===undefined||body.bankCharges===''?0:Number(body.bankCharges);
        check(Number.isFinite(bankCharges)&&bankCharges>=0&&bankCharges<=100000,'Enter bank charges between ₹ 0 and ₹ 1,00,000, or leave the box empty.');
        if (body.utrEvidence?.length) doc.data.utrEvidence=files(doc,'utrEvidence',body.utrEvidence);
        Object.assign(doc.result,{...(utr?{utr}:{}),paymentDate:body.paymentDate,confirmedBy:actor.employee?.name??actor.requestedBy??actor.name??actor.id,confirmedAt:now.toISOString(),
          ...(paymentMode?{paymentMode}:{}),...(paymentBank||doc.data.bank?{paymentBank:paymentBank||String(doc.data.bank).trim()}:{}),...(paymentNotes?{paymentNotes}:{}),...(bankCharges>0?{bankCharges:money(bankCharges)}:{}),...(bankOf(body.bankDetails)?.accountNo||bankOf(body.bankDetails)?.ifsc?{bankAccount:bankOf(body.bankDetails)}:{})});doc.status='Posted';
        // The narration carries the actual payment: its mode and the payment date (dd/mm/yyyy) Treasury confirmed.
        { const said=String(doc.data.narration??'').trim(), dated=body.paymentDate.split('-').reverse().join('/');
          if (said) doc.data.narration=said.replace(/(,\s*vide\s+\S+)?(\s*dated on\s+\d{2}\/\d{2}\/\d{4})?\s*$/i,'')+(paymentMode?', vide '+paymentMode:'')+' dated on '+dated; }
        // The TDS deducted sits on the payment voucher itself (Supplier Dr gross · TDS payable Cr · Bank Cr net), so no
        // separate TDS journal is posted for it.
        // The bank payment goes into the books as Payment vouchers: the supplier Dr, the paying bank Cr, one per site paid.
        const paid=paymentVouchers(doc);
        if (paid.length&&!doc.result.paymentVoucher) {
          const made=paid.map(part=>{
            const voucher={id:randomUUID(),type:'E21',site:part.site,maker:'Pulse',role:'System',createdBy:'Pulse',createdByRole:'Auto · Payment Advice',day:part.day,created:now.toISOString(),rev:0,status:'Posted',number:'',data:part.data,result:part.result,stage:0};
            assignNumber(voucher); persist(voucher,'Pulse','Payment voucher for the Payment Advice '+formatIndentNumber(doc.number||''));
            return {id:voucher.id,number:formatIndentNumber(voucher.number),site:part.site};
          });
          doc.result.paymentVoucher={...made[0],number:made.map(row=>row.number).join(', ')};
          doc.result.paymentLayout=paymentLayout;
          if (made.length>1) doc.result.paymentVouchers=made;
        } else if (!paid.length) doc.result.paymentVoucherMissing='No paying bank was entered, so no payment voucher was posted; book it from the bank statement.';
      } else if (action==='Record credit note') {
        // The post-sale discount stays outstanding on the bill match until its credit notes add up to it.
        check(doc.type==='E8' && doc.status==='Posted' && doc.site===actor.site && ['Accounts Executive','Head – Accounts'].includes(role),
          'Switch to Accounts at this site to record a credit note.');
        const expected=Number(doc.result.expectedPostSaleDiscount??0), notes=doc.result.creditNotes??[];
        const received=notes.reduce((sum,note)=>sum+note.amount,0);
        check(expected>received,'No post-sale discount is outstanding on this bill.');
        const number=String(body.creditNote??'').trim(), amount=Number(body.creditAmount);
        check(/^[A-Za-z0-9/_.-]{2,40}$/.test(number),'Enter the credit note number.');
        check(!all().some(r=>r.type==='E8' && (r.result.creditNotes??[]).some(note=>note.number.toLowerCase()===number.toLowerCase())),'This credit note is already recorded.');
        check(Number.isFinite(amount) && amount>0 && money(received+amount)<=expected,'Enter an amount up to the ₹'+money(expected-received)+' still outstanding.');
        check(validDate(body.creditDate) && body.creditDate>=doc.day && body.creditDate<=dayFor(doc.site,now),'The credit note date must be on or after the date of this entry and cannot be in the future.');
        const total=money(received+amount);
        Object.assign(doc.result,{creditNotes:[...notes,{number,amount:money(amount),date:body.creditDate,by:actor.id}],
          creditReceived:total,creditPending:money(expected-total)});
        log+=' · '+number+' ₹'+money(amount);
      } else if (action==='Confirm receipt' || action==='Approve transfer variance') {
        const first=action==='Confirm receipt';
        check(doc.type==='E12' && doc.result.destination===actor.site && doc.maker!==actor.id && (first?doc.status==='In transit'&&role==='Site Store':doc.status==='Receipt review'&&role==='Project Manager'),'Switch to the receiving site and assigned role.');
        const receiptDay=doc.result.receiptDay??(siteFor?dayFor(actor.site,now):doc.day);
        if (first) {
          const received=Number(body.received);
          check(Number.isFinite(received) && received>0 && received<=doc.data.sent,'Enter received litres up to dispatched litres.');
          const evidence=files(doc,'receiptEvidence',body.evidence??[]);check(evidence.length,'Attach a receipt reading.');
          const difference=round(100*(doc.data.sent-received)/doc.data.sent);
          const limit = policyFor(actor.site, receiptDay).limits.transferLimit;
          const destination=siteConfig(doc.type,actor.site,receiptDay);
          const reasons=destination?entryReasons('E12',destination.reasons).map(row=>row.code):review.reasons;
          check(difference<=limit || reasons.includes(body.reason),'Select a transfer difference reason.');
          Object.assign(doc.result,{received,difference,receiptEvidence:evidence,reason:body.reason??''});
          if (siteFor) doc.result.receiptDay=receiptDay;
          doc.status=difference>limit?'Receipt review':'Posted';
        } else doc.status='Posted';
        if (doc.status==='Posted') {
          const target = siteFor && transferTarget(siteConfig(doc.type,doc.site),doc.data.to,doc.result.destination);
          check(!siteFor || target?.site===actor.site,'The receiving storage is unavailable.');
          book({...doc,day:receiptDay},[{site:actor.site,storage:target?.code??doc.data.to,litres:doc.result.received}]);
        }
      } else if (doc.type==='E19' && ['Dispatch transfer','Reject request','Post receipt'].includes(action)) {
        checkLocks(doc);
        log=siteTransferStep({doc,actor,body,action,all:all(),files,today:dayFor(actor.site,now),now,approverLogins});
        if (action==='Dispatch transfer' && doc.status==='In transit') log+=' · '+branchVoucher(doc,'dispatch');
        if (action==='Post receipt' && doc.status==='Posted') log+=' · '+branchVoucher(doc,'receipt');
      } else throw Error('Choose an available action.');
      if(channel==='Local Telegram') log+=' · Local Telegram / OTP';
      if(channel==='Telegram / SMS OTP') log+=' · '+channel;
      doc.lastAction={role,channel,device:String(body.device??'Local workspace').slice(0,220)};
      if (body.position && Number.isFinite(body.position.latitude) && Math.abs(body.position.latitude)<=90
        && Number.isFinite(body.position.longitude) && Math.abs(body.position.longitude)<=180) {
        doc.lastAction.position={latitude:body.position.latitude,longitude:body.position.longitude};
        if (Number.isFinite(body.position.accuracy) && body.position.accuracy>=0) doc.lastAction.position.accuracy=Math.round(body.position.accuracy);
      }
      if (issueDoc(doc) && inBooks(doc) && action==='Submit') {
        const held=doc.status===pendingPosting, from=fuelWas?.status===pendingPosting;
        if (from && !held) doc.postedBy={by:personOf(actor)??'',at:now.toISOString()};
        log=(!fuelWas?held?'Sent for posting':'Submit':from&&!held?'Posted':held&&!from?'Edited and sent for posting':'Edited and saved')+(fuelWas?fuelChanges(fuelWas,doc):'');
      }
      persist(doc,actor.id,log,personOf(actor));
      if (doc.type==='E11' && inBooks(doc) && isFuelIssue(doc)) refreshNextFills([placeWas,placeOf(doc)],doc,actor);
      if (body.token) db.prepare('INSERT INTO entry_review_requests VALUES(?,?,?)').run(body.token,id,actor.id);
      commit();return doc;
    } catch(e) { db.exec(nested ? 'ROLLBACK TO entry_write; RELEASE entry_write' : 'ROLLBACK');throw e; }
  }
  // The entry that is made against this one, if any. A superseded entry no longer counts.
  // A later document that uses this one: it names this document's id or number anywhere in its boxes or rows.
  // A Vehicle fuel issue's own Consumption voucher is part of the issue, not a later entry made from it.
  const ownVoucher = (doc,row) => ['E11','E25'].includes(doc.type) && row.type==='E21' && (row.id===doc.result?.voucher?.id || row.createdByRole===(doc.type==='E25'?'Auto · Diesel Chargeable Issue':'Auto · Vehicle fuel issue') && row.data?.autoRef===formatIndentNumber(doc.number));
  const usedBy = doc => {
    const keys=new Set([doc.id,...(doc.number?[formatIndentNumber(doc.number)]:[])]);
    return all().find(row=>row.id!==doc.id && row.status!=='Superseded' && !ownVoucher(doc,row)
      && (row.result?.sources?.includes(doc.id) || [...referenceTexts(row.data)].some(text=>keys.has(text))));
  };
  // Takes a posted Vehicle fuel issue out of the books before it is edited or deleted: its stock movement is undone and
  // its Consumption voucher superseded; a new voucher is made when the edited issue is posted again.
  function releaseFuelIssue(doc,actor,why) {
    if (!['E11','E25'].includes(doc.type)) return;
    db.prepare('DELETE FROM entry_review_moves WHERE doc=?').run(doc.id);
    const voucher=all().find(row=>ownVoucher(doc,row)&&row.status==='Posted');
    if (voucher) { const v=get(voucher.id); v.status='Superseded'; v.result={...v.result,supersededBy:why}; persist(v,actor.requestedBy??actor.id,why+' · '+formatIndentNumber(doc.number)); }
    if (doc.result) delete doc.result.voucher;
  }
  // What a correction changed, for the entry's history: "litres 100 → 90".
  const fuelChanges = (was,doc) => {
    const shown=value=>value===undefined||value===''?'blank':String(value), names={vehicle:'vehicle',driver:'driver',kmr:'KMR',hmr:'HMR',storage:'bowser',litres:'litres',shift:'shift',location:'location',party:'transporter',rate:'rate'};
    const changes=[...(was.day!==doc.day?['date '+was.day+' → '+doc.day]:[]),...Object.entries(names).filter(([key])=>shown(was.data[key])!==shown(doc.data[key])).map(([key,name])=>name+' '+shown(was.data[key])+' → '+shown(doc.data[key]))];
    return changes.length?' · Corrected: '+changes.join(', '):'';
  };
  // The office posts a waiting fuel issue as it stands: it is checked again, and its voucher is made.
  // restored: a fuel issue brought back from Deleted Entries as a draft is posted again as it was, by the same checks.
  function postFuelIssue(id,actor,rev,{restored=false}={}) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const doc=get(id);
      check(doc && issueDoc(doc) && doc.site===actor.site,'This entry is no longer there. Refresh the page.');
      check(doc.status===(restored?'Draft':pendingPosting),doc.status==='Posted'?'It is already posted.':'It is not waiting to be posted. Refresh the page.');
      check(Number(rev)===doc.rev,'It was changed after this page was opened. Refresh the page and check it again.');
      checkLocks(doc);
      doc.result=calculate(doc);
      doc.postedBy={by:personOf(actor)??'',at:new Date().toISOString()};
      finish(doc);
      persist(doc,actor.id,restored?'Posted again after it was restored':'Posted',personOf(actor));
      if (isFuelIssue(doc)) refreshNextFills([placeOf(doc)],doc,actor);
      db.exec('COMMIT');
      return doc;
    } catch(e) { db.exec('ROLLBACK');throw e; }
  }
  // A reading saved, corrected or deleted changes the running and average of the vehicle's next fill, so that fill is
  // worked out again. When the entry moved to another date or vehicle, the fill after its old place is too.
  const placeOf = doc => ({id:doc.id,key:plate(doc.data.vehicle),day:doc.day,created:doc.created});
  function refreshNextFills(places,doc,actor) {
    const rows=all(), next=new Map();
    for (const place of places.filter(Boolean)) {
      const {later}=fillsAround(rows,place);
      for (const meter of ['kmr','hmr']) { const row=later.find(fill=>fill.data[meter]!==undefined); if (row) next.set(row.id,row); }
    }
    for (const row of next.values()) {
      if (closed(row.site,row.day)) continue;
      const figures=runFigures(row.data,fillsAround(rows,placeOf(row)).earlier);
      if (runKeys.every(key=>figures[key]===row.result?.[key])) continue;
      const fill=get(row.id); for (const key of runKeys) delete fill.result[key];
      Object.assign(fill.result,figures);
      persist(fill,actor.id,'Running and average worked out again · '+formatIndentNumber(doc.number)+' changed',personOf(actor));
    }
  }
  // Entries that move stock. A posted one is changed only while it is the last stock entry of its site, so the stock
  // that later entries took is never undone under them.
  const stockTypes=['E7','E11','E19','E20','E22','E25'];
  const stockAfter = doc => stockTypes.includes(doc.type) && doc.status!=='Draft'
    ? all().find(row=>row.id!==doc.id && stockTypes.includes(row.type) && row.status!=='Draft' && row.status!=='Superseded'
      && (row.site===doc.site || [row.data?.fromSite,row.data?.toSite,row.data?.location].includes(doc.site)) && String(row.created)>String(doc.created))
    : undefined;
  const madeByLogin = (doc,actor) => Boolean(doc.makerLogin) && doc.makerLogin===String(actor?.login??'').trim().toLowerCase();
  // Why this person cannot edit or delete this entry now, or nothing when they can. Only the last stage of a chain can
  // be changed: an entry another entry was made from is changed only after that later entry is deleted.
  function changeRefusal(doc,actor,{admin=false,verb='changed'}={}) {
    const name=doc.number?'The '+byId[doc.type].name+' '+formatIndentNumber(doc.number):'This draft '+byId[doc.type].name;
    const madeBySystem=!doc.maker || doc.maker==='Pulse' || /^pulse/i.test(String(doc.createdBy??'')) || doc.data?.auto===true || doc.result?.auto===true;
    // Every Procurement Executive of the site may edit or delete its Delivery / Diversion Schedules, whoever made them.
    const anyBuyer=doc.type==='E4' && entryRole(actor)==='Procurement Executive';
    // Every Pulse user who can open a Vehicle fuel issue may edit or delete it, whoever made it.
    const anyUser=['E11','E25'].includes(doc.type);
    // A site role's ID changes with the site and role chosen, so the person's own login also says who made an entry. Only for
    // deleting: an entry reopened to edit is saved from the site and role it was made in.
    const own=verb==='deleted' && madeByLogin(doc,actor);
    if (!(admin || doc.maker===actor.id || own || anyBuyer || anyUser || (madeBySystem && byId[doc.type].maker===entryRole(actor))))
      return name+' was not '+verb+' because only the person who made it, or a Diesel administrator, can do that. Ask '+(doc.createdBy||'that person')+' or an administrator.';
    if (doc.closed) return name+' was not '+verb+' because it is closed. A closed indent is kept as it is.';
    const user=usedBy(doc);
    if (user) return name+' was not '+verb+' because '+named(user)+' was made from it. Delete that later entry first, then come back to this one.';
    if (closed(doc.site,doc.day)) return name+' was not '+verb+' because the month of its date is closed. A closed month cannot be changed.';
    const later=['E11','E25'].includes(doc.type)?null:stockAfter(doc);
    if (later) return name+' was not '+verb+' because '+named(later)+' moved stock after it. Only the latest stock entry of a site can be changed.';
    return '';
  }
  const named = row => row.number ? 'the '+byId[row.type].name+' '+formatIndentNumber(row.number) : 'a draft '+byId[row.type].name;
  // A Delivery / Diversion Schedule is deleted outright, with its history, by the person who made it or a Diesel administrator.
  // Its quantity goes back to the purchase order. Its number is never given out again.
  function remove(id,actor,{admin=false,reason}={}) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const doc=get(id);
      check(doc && visible(doc,actor.site),'Entry unavailable for this site.');
      const name=doc.number?'The '+byId[doc.type].name+' '+formatIndentNumber(doc.number):'This draft '+byId[doc.type].name;
      const refusal=changeRefusal(doc,actor,{admin,verb:'deleted'});
      check(!refusal,refusal);
      // The reason is asked for once it is known that the entry may be deleted.
      if (typeof reason==='function') reason=reason();
      const voucher=doc.result?.voucher;
      if (['E11','E25'].includes(doc.type)) releaseFuelIssue(doc,actor,byId[doc.type].name+' deleted');
      check(!db.prepare('SELECT 1 FROM entry_review_moves WHERE doc=?').get(id),name+' was not deleted because stock has been booked against it.');
      keepDeleted(voucher?{...doc,result:{...doc.result,voucher}}:doc,personOf(actor)||actor.login||actor.id,actor.login,reason);
      if (doc.type==='E3') db.prepare('INSERT INTO payment_advice_deletions(doc,number,deleted_by,login,at,document) VALUES(?,?,?,?,?,?)')
        .run(id,doc.number??null,String(actor.requestedBy||actor.person?.name||actor.login||actor.id),actor.login??null,new Date().toISOString(),JSON.stringify(doc));
      for (const table of ['entry_review_history','entry_review_requests','entry_review_files']) db.prepare('DELETE FROM '+table+' WHERE doc=?').run(id);
      db.prepare('DELETE FROM entry_review_docs WHERE id=?').run(id);
      if (inBooks(doc) && isFuelIssue(doc)) refreshNextFills([placeOf(doc)],doc,actor);
      db.exec('COMMIT');
      return doc;
    } catch(e) { db.exec('ROLLBACK');throw e; }
  }
  function stockPicture(site,day=dayFor(site)) {
    const summary=calculate({id:'preview',type:'E1',site,day,data:{litres:1,reason:review.reasons[0],requiredBy:0}});
    return {Project:site,Item:summary.item,'Tank and bowser stock (L)':summary.stock,'In transit (L)':summary.inTransit,
      'Average daily issue (L)':summary.averageDaily,'Days of stock':summary.daysOfStock,'Suggested request (L)':summary.suggested};
  }
  function storageBalances(site) {
    const config=siteFor?.(site), booked=moves().filter(move=>move.site===site);
    return (config?.storage??[]).map(location=>({code:location.code,
      litres:round(booked.filter(move=>move.storage===location.code).reduce((total,move)=>total+move.litres,location.opening))}));
  }
  // An indent approved on Telegram or in Diesel becomes available to purchase orders, for the quantity the approver sanctioned.
  function approveIndent(id,{sanctioned,by}) {
    const doc=get(id);
    if (!doc || doc.type!=='E1' || doc.status!=='Saved' || !(sanctioned>0)) return false;
    doc.result={...doc.result,requested:doc.result.requested??doc.result.litres,litres:sanctioned,sanctioned,approvedBy:by,approvedAt:new Date().toISOString()};
    doc.status='Posted';
    persist(doc,by||'Approver','Approved · sanctioned '+sanctioned+' L');
    return true;
  }
  // An approved indent closed for good by its maker, an indent approver or an administrator (see indent-close.mjs).
  const mayCloseIndent=(doc,actor,{admin=false,approver=false}={})=>admin||approver||doc.maker===actor.id||madeByLogin(doc,actor);
  function closeIndent(id,actor,{admin,approver,reason=''}={}) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const doc=get(id);
      check(doc && doc.type==='E1' && visible(doc,actor.site),'Only a Diesel indent of the site you are working in can be closed.');
      const refusal=closeRefusal(doc,all(),mayCloseIndent(doc,actor,{admin,approver}));
      check(!refusal,refusal);
      const why=String(reason??'').trim().slice(0,300), by=personOf(actor)||knownName(actor.id)||'a Diesel user';
      doc.closed={by,at:new Date().toISOString(),...indentBalance(doc,all()),...(why?{reason:why}:{})};
      persist(doc,actor.id,'Closed · '+doc.closed.left+' L given up'+(why?' · '+why:''),personOf(actor));
      db.exec('COMMIT');
      return doc;
    } catch(e) { db.exec('ROLLBACK');throw e; }
  }
  // A purchase order decided by a listed approver, on Telegram or in Diesel. Approval posts it; a decline returns it to its maker.
  function decideOrder(id,{status,by,reason}) {
    const doc=get(id);
    if (!doc || doc.type!=='E2' || doc.status!=='Awaiting approval') return false;
    const name=by||'Approver';
    if (status==='approved') { doc.stage=doc.result.approvals?.length??0; doc.result={...doc.result,approvedBy:name}; finish(doc); persist(doc,name,'Approved'); }
    else if (status==='declined') { doc.status='Returned'; doc.result={...doc.result,declinedBy:name}; persist(doc,name,'Declined'+(reason?' · '+reason:'')); }
    else return false;
    return true;
  }
  // An approved purchase order gets its Delivery / Diversion Schedule from Pulse, once, for the whole PO quantity.
  function orderSchedule(po) {
    if (po.type!=='E2' || po.status!=='Posted' || po.result?.schedule) return;
    if (all().some(row=>row.type==='E4'&&row.data?.po===po.id&&!['Draft','Returned','Superseded'].includes(row.status))) return;
    const made=scheduleFromOrder(po);
    const doc={id:randomUUID(),type:'E4',site:made.site,maker:'Pulse',role:'System',createdBy:'System',createdByRole:'On PO approval',day:made.day,created:new Date().toISOString(),rev:0,status:'Posted',number:'',data:made.data,result:made.result,stage:0};
    assignNumber(doc);
    persist(doc,'Pulse','Delivery / Diversion Schedule made on approval of '+formatIndentNumber(po.number));
    po.result.schedule={id:doc.id,number:formatIndentNumber(doc.number)};
  }
  // An amended order's Delivery / Diversion Schedule takes the new quantity, vehicle, transporter and delivery date, keeping
  // its number and any diversion. One already received by Material In stays as it was; an order without one gets it.
  function amendSchedule(po) {
    const no=Number(po.amendmentNo)||0, inUse=row=>!['Draft','Returned','Superseded'].includes(row.status), rows=all();
    const schedules=rows.filter(row=>row.type==='E4'&&row.data?.po===po.id&&inUse(row));
    if (!schedules.length) { delete po.result.schedule; orderSchedule(po); }
    for (const row of schedules.filter(row=>row.result?.auto)) {
      po.result.schedule={id:row.id,number:formatIndentNumber(row.number)};
      if (rows.some(item=>item.type==='E18'&&item.data?.ds===row.id&&inUse(item))) continue;
      const doc=get(row.id), made=scheduleFromOrder(po), { deliveryLocation: _to, orderSite: _home, ...data }=made.data, { litres, supplier, vehicle }=made.result;
      const before=JSON.stringify([doc.data,doc.result]);
      doc.data={...doc.data,...data}; doc.result={...doc.result,litres,supplier,vehicle};
      if (JSON.stringify([doc.data,doc.result])!==before) persist(doc,'Pulse','Updated from amendment A'+no+' of '+formatIndentNumber(po.number));
    }
    po.result.scheduleAmendment=no;
  }
  // A schedule typed for a PO replaces Pulse's schedule of that PO, unless something was already received against it.
  function retireOrderSchedule(typed) {
    for (const auto of all().filter(row=>row.type==='E4'&&row.result?.auto&&row.data?.po===typed.data.po&&row.status==='Posted')) {
      if (all().some(row=>row.type==='E18'&&row.data?.ds===auto.id&&!['Draft','Returned','Superseded'].includes(row.status))) continue;
      const doc=get(auto.id); doc.status='Superseded'; persist(doc,'Pulse','Replaced by the typed schedule '+formatIndentNumber(typed.number||''));
    }
  }
  // Update Route: the buyer diverts a schedule to another site. Material In then receives it there. Each change is kept.
  function routeSchedule(id,actor,to) {
    const doc=get(id);
    check(doc&&doc.type==='E4'&&doc.result?.auto,'Only a Delivery / Diversion Schedule made from a PO can be routed here.');
    check(typeof to==='string'&&to.trim(),'Select diversion site');
    to=to.trim();
    check(!all().some(row=>row.type==='E18'&&row.data?.ds===doc.id&&!['Draft','Returned','Superseded'].includes(row.status)),'Material In is already made for this schedule, so its route cannot change.');
    const from=doc.data.deliveryLocation;
    if (from===to) return doc;
    // A diversion stays within the purchase order's location.
    const allowed=diversionSites(doc), home=scheduleLocation(doc)?.name??'its location';
    check(allowed.includes(to),'A diversion stays within the purchase order\'s location ('+home+'). '+(allowed.length?'Choose '+allowed.join(', ').replace(/, ([^,]*)$/,' or $1')+', or send it with an Inter Unit Transfer after receiving it.':home+' has no other site to divert to.'));
    const by=personOf(actor)||actor.id, at=new Date().toISOString();
    doc.data={...doc.data,deliveryLocation:to};
    doc.result={...doc.result,route:to===doc.data.orderSite?null:{to,by,at},routeHistory:[...(doc.result.routeHistory??[]),{at,from,to,by}]};
    db.exec('BEGIN IMMEDIATE');
    try { persist(doc,actor.id,'Route updated · '+from+' → '+to,personOf(actor)); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; }
    return doc;
  }
  // A Payment Advice decided by its approvers (OTPs or in Diesel): approval sends it to Treasury; a rejection returns it.
  function decidePayment(id,{status,by,login,reason}) {
    const doc=get(id);
    if (!doc || doc.type!=='E3' || doc.status!=='Awaiting approval') return false;
    const name=by||'Approver';
    if (status==='approved') { doc.result={...doc.result,paymentApprovedBy:name,...(login?{paymentApprovedLogin:String(login).trim().toLowerCase()}:{})}; finish(doc); persist(doc,name,'Approved'); }
    else if (status==='declined') { doc.status='Returned'; doc.result={...doc.result,declinedBy:name}; persist(doc,name,'Rejected'+(reason?' · '+reason:'')); }
    else return false;
    // The advice as it now stands, for the Treasury notice.
    return doc;
  }
  // A GRN decided by its approvers: approval posts it into stock with its purchase voucher; a rejection returns it.
  function decideGrn(id,{status,by,reason}) {
    const doc=get(id);
    if (!doc || doc.type!=='E7' || doc.status!=='Awaiting approval') return false;
    const name=by||'Approver';
    db.exec('BEGIN IMMEDIATE');
    try {
      if (status==='approved') { doc.result={...doc.result,grnApprovedBy:name}; finish(doc); persist(doc,name,'Approved with OTP'); }
      else if (status==='declined') { doc.status='Returned'; doc.result={...doc.result,declinedBy:name}; persist(doc,name,'Rejected'+(reason?' · '+reason:'')); }
      else { db.exec('ROLLBACK'); return false; }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return true;
  }
  // An Inter Unit Transfer request approved with its approvers' OTPs may be dispatched by the giving site; rejected, it closes.
  function decideTransfer(id,{status,by,reason}) {
    const doc=get(id);
    if (!doc || doc.type!=='E19' || doc.status!=='Requested') return false;
    const name=by||'Approver', at=new Date().toISOString();
    if (status==='approved') { if (doc.result.otpApproval) return false; doc.result={...doc.result,otpApproval:{by:name,at}}; persist(doc,name,'Approved with OTP · ready to dispatch'); }
    else if (status==='declined') { doc.result={...doc.result,dispatch:{decision:'reject',reason:reason||'Rejected on Telegram',by:name,at}}; doc.status='Rejected'; persist(doc,name,'Request rejected'+(reason?' · '+reason:'')); }
    else return false;
    return true;
  }
  // The payment section of a saved purchase order, kept apart from the order: it may be filled before or after approval
  // and never changes the order's status, quantity or amount.
  function savePayment(id,actor,body) {
    const doc=get(id);
    check(doc && doc.type==='E2' && visible(doc,actor.site),'Entry unavailable for this site.');
    check(doc.rev>0 && !['Superseded'].includes(doc.status),'Save the purchase order before entering its payment.');
    check(Number.isInteger(body?.rev) && body.rev===doc.rev,'This purchase order has changed. Reopen its payment section before saving.');
    checkLocks(doc);
    const payment=paymentData(doc,definition('E2',doc.site),body.data);
    doc.data=payment.data;
    doc.result={...doc.result,...payment.result};
    persist(doc,actor.id,'Payment details saved',personOf(actor));
    return doc;
  }
  // A Freight Advice is deleted with the freight voucher and debit note Pulse made for it. Its numbers are never
  // given out again.
  function deleteFreightAdvice(advice,actor={},reason='Deleted by Diesel') {
    const made=[advice.result?.voucher?.id,advice.result?.debitNote?.id].map(id=>id&&get(id))
      .filter(row=>row&&row.type==='E21'&&row.maker==='Pulse'&&row.data?.freightAdvice===advice.id);
    const nested=db.isTransaction;
    db.exec(nested?'SAVEPOINT remove_advice':'BEGIN IMMEDIATE');
    try {
      for (const row of [...made,advice]) {
        keepDeleted(row,personOf(actor)||actor.login||actor.id,actor.login,row===advice?reason:'Deleted with '+formatIndentNumber(advice.number)+': '+reason);
        for (const table of ['entry_review_history','entry_review_requests','entry_review_files','entry_review_moves']) db.prepare('DELETE FROM '+table+' WHERE doc=?').run(row.id);
        db.prepare('DELETE FROM entry_review_docs WHERE id=?').run(row.id);
      }
      db.exec(nested?'RELEASE remove_advice':'COMMIT');
    } catch(error) { db.exec(nested?'ROLLBACK TO remove_advice':'ROLLBACK'); throw error; }
    return made.map(row=>formatIndentNumber(row.number));
  }
  // Every entry of one site, in one step: all of it goes or none of it does. Each is copied to Deleted Entries first. An
  // Inter Unit Transfer with the site on either side is included, and every voucher Diesel made goes only with the entry
  // it was made for, so the ledger and the stock stay matched. An entry that one staying here was made from also stays.
  function removeSite(site,{until,by,reason}) {
    const key=canonicalSite(site), here=value=>Boolean(value)&&canonicalSite(value)===key;
    db.exec('BEGIN IMMEDIATE');
    try {
      const rows=all(), index=new Map();
      for (const row of rows) { index.set(row.id,row); if (row.number) index.set(formatIndentNumber(row.number),row); }
      const pointsTo=new Map(rows.map(row=>[row.id,[...new Set([...referenceTexts(row.data),...(row.result?.sources??[])])].map(text=>index.get(text)).filter(other=>other&&other.id!==row.id)]));
      const madeFor=row=>row.type==='E21'&&row.maker==='Pulse'?pointsTo.get(row.id):[];
      const mine=new Set(rows.filter(row=>String(row.created)<=until&&(here(row.site)||(row.type==='E19'&&(here(row.data?.fromSite)||here(row.data?.toSite))))).map(row=>row.id));
      const asked=new Set(mine);
      for (let changed=true; changed;) {
        changed=false;
        for (const row of rows) {
          const parents=madeFor(row);
          // A voucher follows its entry, whichever site the voucher is booked at.
          if (parents.length) { const goes=parents.every(parent=>mine.has(parent.id)); if (goes!==mine.has(row.id)) { if (goes) mine.add(row.id); else mine.delete(row.id); changed=true; } continue; }
          if (!mine.has(row.id)&&row.status!=='Superseded') for (const used of pointsTo.get(row.id)) if (mine.delete(used.id)) changed=true;
        }
      }
      const going=rows.filter(row=>mine.has(row.id)), fills=going.filter(row=>inBooks(row)&&isFuelIssue(row)), counts={};
      for (const row of going) {
        keepDeleted(row,by,'',reason);
        for (const table of ['entry_review_history','entry_review_requests','entry_review_files','entry_review_moves']) db.prepare('DELETE FROM '+table+' WHERE doc=?').run(row.id);
        db.prepare('DELETE FROM entry_review_docs WHERE id=?').run(row.id);
        counts[row.type]=(counts[row.type]??0)+1;
      }
      if (fills.length) refreshNextFills(fills.map(placeOf),fills[0],{id:'Pulse',requestedBy:by});
      const kept=rows.filter(row=>asked.has(row.id)&&!mine.has(row.id)).map(row=>({type:row.type,number:row.number?formatIndentNumber(row.number):''}));
      // The opening stock goes only when nothing of the site is left that stands on it.
      const first=kept.length?[]:openings.list().filter(row=>here(row.site));
      for (const row of first) openings.remove(row.site,row.storage,{requestedBy:by});
      db.exec('COMMIT');
      return {deleted:going.length,counts,openings:first.length,kept};
    } catch(error) { db.exec('ROLLBACK'); throw error; }
  }
  // Deleted from its page by the person who made it, or a Diesel administrator.
  function removeFreightAdvice(id,actor,{admin=false,reason}={}) {
    const doc=get(id);
    check(doc && doc.type==='E9','This entry is no longer there. It may already have been deleted. Refresh the list.');
    const kind=isFreightAdvice(doc)?'Freight Advice':'debit note';
    const name=doc.number?'The '+kind+' '+formatIndentNumber(doc.number):'This draft '+kind;
    check(admin || doc.maker===actor.id || madeByLogin(doc,actor),name+' was not deleted because only the person who made it, or a Diesel administrator, can delete it. Ask '+(doc.createdBy||'that person')+' or an administrator to delete it.');
    check(!closed(doc.site,doc.day),name+' was not deleted because the month of its date is closed. A closed month cannot be changed.');
    if (typeof reason==='function') reason=reason();
    return {doc,vouchers:deleteFreightAdvice(doc,actor,reason)};
  }
  // Test Freight Advices the owner asked to delete, removed once at start with their vouchers.
  function retireFreightAdvices(numbers) {
    for (const number of numbers) {
      // By number, whichever form it was made on: an older one-GRN debit note has no vouchers to remove.
      const found=all().find(row=>row.type==='E9'&&formatIndentNumber(row.number)===number);
      if (!found) continue;
      const advice=get(found.id);
      try { deleteFreightAdvice(advice); console.log('Diesel deleted the Freight Advice '+number); }
      catch (error) { console.error('Diesel could not delete '+number+':',error?.message??error); }
    }
  }
  // Vehicle fuel issues posted before their Consumption vouchers were made automatically get them once, dated on the issue
  // date, oldest issue first. An issue whose voucher cannot be made keeps the reason and is tried again at the next start.
  function backfillIssueVouchers() {
    const waiting=all().filter(row=>row.type==='E11'&&row.status==='Posted'&&isFuelIssue(row)&&!row.result?.voucher)
      .sort((a,b)=>String(a.day).localeCompare(String(b.day))||String(a.created??'').localeCompare(String(b.created??''))).map(row=>get(row.id));
    for (const issue of waiting) {
      try {
        db.exec('BEGIN IMMEDIATE');
        const before=issue.result.voucherNote;
        issueVoucher(issue);
        if (issue.result.voucher) persist(issue,'Pulse','Consumption voucher '+issue.result.voucher.number+' made for this earlier fuel issue');
        else if (issue.result.voucherNote!==before) persist(issue,'Pulse',issue.result.voucherNote);
        db.exec('COMMIT');
      } catch (error) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } console.error('Diesel could not make the Consumption voucher of '+(issue.number??issue.id)+':',error?.message??error); }
    }
  }
  // Approved purchase orders from before schedules were made automatically get theirs once, oldest first.
  function backfillSchedules() {
    const waiting=all().filter(row=>row.type==='E2'&&row.status==='Posted'&&!row.result?.schedule).sort((a,b)=>String(a.day).localeCompare(String(b.day))).map(row=>get(row.id));
    for (const po of waiting) {
      try {
        db.exec('BEGIN IMMEDIATE');
        orderSchedule(po);
        if (po.result.schedule) persist(po,'Pulse','Delivery / Diversion Schedule '+po.result.schedule.number+' made for this approved PO');
        db.exec('COMMIT');
      } catch (error) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } console.error('Diesel could not make the Delivery / Diversion Schedule of '+(po.number??po.id)+':',error?.message??error); }
    }
  }
  // Orders amended before their schedules followed the amendment (02-01-2027) are put right once.
  function backfillAmendedSchedules() {
    for (const row of all().filter(row=>row.type==='E2'&&row.status==='Posted'&&Number(row.amendmentNo)>0&&row.result?.scheduleAmendment!==Number(row.amendmentNo))) {
      try {
        db.exec('BEGIN IMMEDIATE');
        const po=get(row.id); amendSchedule(po); persist(po,'Pulse','Delivery / Diversion Schedule '+(po.result.schedule?.number??'')+' checked against amendment A'+po.amendmentNo);
        db.exec('COMMIT');
      } catch (error) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } console.error('Diesel could not update the Delivery / Diversion Schedule of '+(row.number??row.id)+':',error?.message??error); }
    }
  }
  learnNames();
  backfillSchedules();
  backfillAmendedSchedules();
  backfillGrnVouchers();
  backfillBillVouchers();
  backfillIssueVouchers();
  mergeBillTdsVouchers();
  rebuildPaymentVouchers();
  retireFreightAdvices(['CMLL/DNF/MOB/26-27/00001']);
  function deletedEntry(seq) {
    const row=Number.isSafeInteger(seq)&&db.prepare('SELECT seq,deleted_by AS deletedBy,login,at,reason,document,history,restored_at AS restoredAt,restored_by AS restoredBy FROM deleted_entries WHERE seq=?').get(seq);
    if (!row) return undefined;
    const {document,history,...rest}=row, doc=JSON.parse(document);
    return {...rest,doc,keep:restoreRefusal(doc),files:db.prepare('SELECT id,name FROM deleted_entry_files WHERE seq=?').all(seq),
      history:JSON.parse(history).map(step=>({stamp:step.stamp,action:step.action,name:step.person||knownName(step.actor)||roleName(step.actor)}))};
  }
  // What Pulse makes by itself is made again from the entry it belongs to, never brought back alone.
  const restoreRefusal=doc=>doc.maker==='Pulse'||doc.result?.auto===true?'This was made by Pulse from another entry, so it is not restored by itself. Restore or save that entry again and Pulse makes it.':'';
  // A deleted entry comes back as a draft with its number, history and files. It has no stock, voucher or approval until it is saved again.
  function restoreDeleted(seq,actor) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const row=db.prepare('SELECT doc,document,history,restored_at FROM deleted_entries WHERE seq=?').get(seq);
      check(row,'This deleted entry was not found.');
      check(!row.restored_at,'It is already restored.');
      const doc=JSON.parse(row.document), refusal=restoreRefusal(doc);
      check(!refusal,refusal);
      check(!get(row.doc),'This entry is already in Diesel.');
      for (const key of ['postedBy','closed','decide','approval','reopened']) delete doc[key];
      // A number given to another entry before numbers were kept is not used twice.
      if (doc.number&&all().some(other=>other.number===doc.number)) doc.number='';
      Object.assign(doc,{status:'Draft',stage:0,result:{}});
      for (const step of JSON.parse(row.history)) db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot,person,login) VALUES(?,?,?,?,?,?,?)').run(row.doc,step.actor,step.action,step.stamp,step.snapshot,step.person??null,step.login??null);
      db.prepare('INSERT OR IGNORE INTO entry_review_files(id,doc,name,mime,bytes) SELECT id,?,name,mime,bytes FROM deleted_entry_files WHERE seq=?').run(row.doc,seq);
      persist(doc,actor.id,'Restored as a draft from Deleted Entries',personOf(actor));
      db.prepare('UPDATE deleted_entries SET restored_at=?,restored_by=? WHERE seq=?').run(new Date().toISOString(),personOf(actor)||actor.login||actor.id,seq);
      db.exec('COMMIT');
      return doc;
    } catch(error) { db.exec('ROLLBACK'); throw error; }
  }
  // Every step of every entry between two stamps with what it changed, those of deleted entries, and the deletions.
  function activityRows(from,to,most) {
    const numbers=new Map(all().filter(row=>row.number).map(row=>[row.id,formatIndentNumber(row.number)])), linked=value=>numbers.get(value)??value, out=[];
    const nameOf=step=>step.person||knownName(step.actor)||roleName(step.actor);
    const line=(step,before,live)=>{ const now=JSON.parse(step.snapshot), kind=now.status==='Superseded'?'Superseded':actionKind(step.action,now.rev), changed=before&&kind!=='Created'?entryChanges(JSON.parse(before),now,linked):'';
      out.push({at:step.stamp,person:nameOf(step),login:step.login??'',site:now.site,section:sectionOf(now.type),number:numberOf(now),doc:live?now.id:'',action:kind,detail:[step.action.replace(/ · Corrected: .*$/,''),changed].filter(Boolean).join(' · ')}); };
    const earlier=db.prepare('SELECT snapshot FROM entry_review_history WHERE doc=? AND seq<? ORDER BY seq DESC LIMIT 1');
    // A restored entry has its steps back in the history, so they are read there and not from the deleted copy.
    for (const step of db.prepare('SELECT seq,doc,actor,action,stamp,snapshot,person,login FROM entry_review_history WHERE stamp>=? AND stamp<? ORDER BY seq DESC LIMIT ?').all(from,to,most)) line(step,earlier.get(step.doc,step.seq)?.snapshot,true);
    const known=new Set();
    for (const row of db.prepare('SELECT doc,type,number,site,deleted_by,login,at,reason,restored_at,CASE WHEN restored_at IS NULL AND at>=? THEN history END AS history FROM deleted_entries').all(from)) {
      known.add(row.doc);
      if (row.at>=from&&row.at<to) out.push({at:row.at,person:row.deleted_by,login:row.login,site:row.site,section:sectionOf(row.type),number:row.number||'Draft',doc:'',action:'Deleted',detail:'Reason: '+row.reason});
      if (row.history) JSON.parse(row.history).forEach((step,at,steps)=>{ if (step.stamp>=from&&step.stamp<to) line(step,steps[at-1]?.snapshot,false); });
    }
    for (const row of db.prepare('SELECT doc,number,deleted_by,login,at,document FROM payment_advice_deletions WHERE at>=? AND at<?').all(from,to)) if (!known.has(row.doc)) {
      const doc=JSON.parse(row.document); out.push({at:row.at,person:row.deleted_by,login:row.login??'',site:doc.site,section:sectionOf('E3'),number:numberOf(doc),doc:'',action:'Deleted',detail:'Deleted before reasons were asked'}); }
    try {
      for (const row of db.prepare('SELECT site,storage,snapshot,at,by FROM inventory_opening_history WHERE at>=? AND at<?').all(from,to)) { const now=row.snapshot&&JSON.parse(row.snapshot);
        out.push({at:row.at,person:row.by||'—',login:'',site:row.site,section:'Inventory opening',number:row.storage,doc:'',action:now?'Edited':'Deleted',detail:now?'Opening '+[now.litres??now.qty??'',now.rate!==undefined?'@ '+now.rate:'',now.date??''].filter(Boolean).join(' '):'Opening removed'}); }
    } catch { /* this workspace keeps no openings */ }
    return out;
  }
  const editRefusal=(id,actor,{admin=false}={})=>{ const doc=get(id); return doc?changeRefusal(doc,actor,{admin,verb:'edited'}):'This entry is no longer there.'; };
  return {read,write,remove,editRefusal,removeFreightAdvice,removeSite,fresh,openIndent,definition,stockPicture,storageBalances,dayFor,postFuelIssue,approveIndent,closeIndent,mayCloseIndent,decideOrder,decideGrn,decidePayment,decideTransfer,savePayment,previewPayment,
    paymentReferences:(actor,query)=>paymentReferences(paymentContext(actor,query),all()),
    transferStock:exclude=>stockNow(exclude),
    // Every movement in or out of a storage, in date order, for the Stock Statement.
    stockMovements:()=>{ const log=[]; transferStock(all(),{log}); return log; },
    openings,
    // Every posted Vehicle fuel issue made on the Diesel Issue Register form, whichever site it is filed under.
    // Every saved entry of every site, for the Document Reference strip; opening one still checks access.
    everyEntry:()=>copies(all()),
    typeOf:id=>all().find(row=>row.id===id)?.type,
    // Why an entry cannot be edited or deleted by this person now; empty when it can.
    changeRefusal:(id,actor,options)=>{ const doc=get(id); return doc?changeRefusal(doc,actor,options):'This entry is no longer there.'; },
    fuelIssues:()=>all().filter(row=>inBooks(row)&&isFuelIssue(row)),
    pendingFuel:()=>all().filter(row=>row.status===pendingPosting&&['E11','E25'].includes(row.type)),
    transferNotices:actor=>transferNotices(all(),actor,approverLogins),
    // Where a saved entry is filed, so a record page can say why it does not open rather than a bare Not Found.
    // The entry a document number belongs to. A transfer's challan (-TC) and receive (-RC) numbers open the transfer.
    byNumber:number=>{
      const wanted=formatIndentNumber(String(number??'').trim()).toUpperCase().replace(/-(TC|RC)$/,'');
      if(!wanted) return undefined;
      const found=all().filter(row=>row.number&&formatIndentNumber(row.number).toUpperCase()===wanted);
      return (found.find(row=>row.status!=='Superseded')??found[0])?.id;
    },
    entry:id=>{ const doc=get(id); return doc?structuredClone(doc):undefined; },
    actingAs:(login,work)=>acting.run(login?String(login).trim().toLowerCase():null,work),
    deletedEntries:()=>db.prepare('SELECT seq,doc,type,number,site,day,deleted_by AS deletedBy,login,at,reason,restored_at AS restoredAt,restored_by AS restoredBy FROM deleted_entries ORDER BY seq DESC').all(),
    deletedEntry,restoreDeleted,activityRows,
    deletedFile:(seq,id)=>db.prepare('SELECT name,mime,bytes FROM deleted_entry_files WHERE seq=? AND id=?').get(seq,id),
    deletedAdvices:()=>db.prepare('SELECT number,deleted_by AS deletedBy,login,at,document FROM payment_advice_deletions ORDER BY seq DESC').all().map(({document,...row})=>({...row,doc:JSON.parse(document)})),
    whereIs:id=>{ const doc=get(id); return doc?{site:doc.site,type:doc.type,status:doc.status,maker:doc.maker}:undefined; },
    currentShift:(site,now=new Date())=>calendarFor?.(site).shift(now)?.name,list:site=>copies(all().filter(r=>visible(r,site))),history:id=>
    db.prepare('SELECT actor,action,stamp,snapshot,person FROM entry_review_history WHERE doc=? ORDER BY seq').all(id)
      .map(({snapshot,actor,person,...row})=>{
        const {lastAction,shift}=JSON.parse(snapshot), named={...row,login:actor,actor:person||knownName(actor)||roleName(actor)};
        return lastAction ? {...named,meta:{...lastAction,...(shift ? {shift:shift.name} : {})}} : named;
      }),
    roleName,rememberName,knownName,learnNames,routeSchedule,
    fileOf:id=>db.prepare('SELECT doc FROM entry_review_files WHERE id=?').get(id)?.doc,
    file(id,site) { const f=db.prepare('SELECT * FROM entry_review_files WHERE id=?').get(id);check(f,'Attachment unavailable.');read(f.doc,site);return f; }};
}
