import { reportViewer } from '../diesel-reports/report-viewers.mjs';
import { isChargeable } from './chargeable-issue.mjs';
import { treasuryOnly, treasuryPage, treasuryPerson, treasuryWaiting, waitingPath } from '../payment-advice/treasury-people.mjs';
import { newEntryTool } from './entry-actions.mjs';
import { approverNames, indentActions, indentClosed, waitingIndents } from './indent-hours.mjs';
import { cardFingerprint, sameCard } from './fuel-card-duplicates.mjs';
import { freightDebitNote } from './freight-debit-note.mjs';
import { isFreightAdvice } from './freight-advice.mjs';
import { freightDebitNotePdf } from './freight-debit-note-pdf.mjs';
import { debitNoteChoices } from './debit-note.mjs';
import { transferOpenTo } from './site-transfer.mjs';
import { partyLedger } from '../payment-advice/party-ledger.mjs';
import { paymentAdvicePdf } from '../payment-advice/payment-advice-pdf.mjs';
import { pendingPage, pendingRows } from './fuel-pending.mjs';
import { recordActionTools } from './record-actions.mjs';
import { indentCloseTools } from './indent-close.mjs';
import { documentReferences } from './document-references.mjs';
import { quickView } from './quick-view.mjs';
import { breakdownMessage, breakdownOf, breakdownsNeedingOtp, currentBreakdowns, recentBreakdowns } from './vehicle-breakdowns.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { locationName } from './site-locations.mjs';
import { entrySiteDirectory } from './entry-sites.mjs';
import { workspacePage } from './workspace-page.mjs';
import { entryCreationContext, mayStartEntry } from './entry-creation.mjs';
import { deliveryScheduleSites, deliveryScheduleOrders, deliveryScheduleSelection, deliveryScheduleActor, scheduleLocation } from './delivery-schedule-orders.mjs';
import { shellParts, page as shellPage } from './entry-shell.mjs';
import { cardPdf, cardView, cardsList, postedCards, vehicleIssues } from './fuel-cards.mjs';
import { pendingWork, searchRecords } from './record-search.mjs';
import { dashboardPage } from './dashboard-page.mjs';
import { lowStorage } from './storage-levels.mjs';
import express from 'express';
import { randomInt } from 'node:crypto';
import { supplierBillChoices, supplierBillWriter } from './supplier-bills.mjs';
import { freightAdviceChoices, freightAdviceWriter } from './freight-advice.mjs';
import { voucherChoices, voucherWriter } from './voucher-choices.mjs';
import { stockStatementPage } from './stock-statement-page.mjs';
import { statementStorages } from './stock-statement.mjs';
import { inventoryOpeningPage } from './inventory-opening-page.mjs';
import { stockMovementDumpPage, dumpRows } from './stock-movement-dump.mjs';
import { reportsPage } from './reports-page.mjs';
import { reportById } from '../diesel-reports/report-catalog.mjs';
import { reportSource } from '../diesel-reports/report-sources.mjs';
import { dieselReportPage } from '../diesel-reports/report-page.mjs';
import { accountLedgerPage } from './account-ledger.mjs';
import { setRecordTypeLookup, partForUrl, partAllowed, actionAllowed, actionRefusal } from '../application-access/menu-policy.mjs';
import { paymentAdviceReportPage, adviceRows } from './payment-advice-report.mjs';
import { OpeningError } from './inventory-opening.mjs';
import { fileURLToPath } from 'node:url';
import { entryAssets } from './entry-assets.mjs';
import { byId } from './catalog.mjs';
import { activityReport } from '../activity-log/activity-report.mjs';
import { deletedListPage, deletedViewPage, deletedPath } from '../activity-log/deleted-entries-page.mjs';
import { bulkDeleteRoute, deleteReason } from './bulk-delete.mjs';
import { entryRole } from './review-masters.mjs';
import { createEntryStore } from './entry-store.mjs';
import { registerPage,detailPage,approvalsPage,alertsPage,roleHomePage } from './entry-page.mjs';
import { createLocalApproval } from './local-approval.mjs';
import { pilotEntry } from './entry-access.mjs';
import { entryPolicy } from './entry-policy.mjs';
import { entryAlerts } from './entry-alerts.mjs';
import { registerFilters, filterRegister, locationFilter, siteFilter, sameSite, entryCsv, entryExcel, entryExportRows, entryCsvRows, purchaseOrderExportRows, purchaseOrdersOnly, createdCells } from './entry-register.mjs';
import { mayViewEntry, mayViewEntryType } from './entry-visibility.mjs';
import { closeJournalCsv } from './accounting-export.mjs';
import { purchaseOrderPdf, purchaseOrdersPdf, registerPdf } from './purchase-order-pdf.mjs';
import { paymentPage, paymentPath } from './purchase-order-payment.mjs';
import { siteEntryTypes } from './site-masters.mjs';
import { approvedPolicyReader, siteEntryWorkspace } from './site-entry-workspace.mjs';
import { registerOpeningStock } from './opening-stock-routes.mjs';
import { openingStockSetupPage } from './opening-stock-page.mjs';
import { isInvoiceImage, readInvoiceImage } from './invoice-ocr.mjs';
import { materialInActor, materialInNumbers, materialInMatches, materialInSchedules, materialInSelection, materialInSites } from './material-in-schedules.mjs';
import { readInvoiceFile } from './invoice-pdf.mjs';
import { createInvoiceAi, invoiceKind } from './invoice-ai.mjs';
import { createStockCardAi } from './stock-card-ai.mjs';
import { randomUUID } from 'node:crypto';
import { dayBefore } from './entry-rules.mjs';
import { siteKey } from './transfer-stock.mjs';
import { ledgerPage } from './ledger-page.mjs';
import { personById } from './assets/driver-ids.js';
import { peopleById, fuelIssueDefinition, isFuelIssueData, isFuelIssue, fleetVehicles, driverNames, fuelLocations, fuelSiteOpen, fuelStorages, lastReadings, nextReadings, pendingPosting, shiftRow, checkFuelIssue, tankCapacities, plate } from './fuel-issue-masters.mjs';
import { masterRows } from './live-masters.mjs';
import { accountBankRows } from './diesel-rates.mjs';
import { createRemoteApproval } from './remote-approval.mjs';
import { registerRemoteApproval } from './remote-approval-routes.mjs';
import { registerPaymentAdvice } from '../payment-advice/payment-routes.mjs';
import { ownPayment } from './approval-roles.mjs';
import { paymentActor, paymentSites, paymentWriter, paymentLocation } from '../payment-advice/payment-sites.mjs';
import { startingReferences } from '../payment-advice/to-pay.mjs';
import { paymentAdviceCsvRows } from '../payment-advice/payment-export.mjs';
import { registerWorkbook } from './register-workbook.mjs';

let readingInvoice = false;

export function registerEntries(app,masterDb,siteDb) {
  const options = siteDb ? siteEntryWorkspace(siteDb,masterDb) : {policyFor:approvedPolicyReader(masterDb)};
  app.use('/entries',createEntriesRouter(siteDb??masterDb,options));
}

export function createEntriesRouter(db, { clock = () => new Date(), hosted = false, assigned = false, policyFor = () => entryPolicy(),siteFor,opening,mastersFor,calendarFor,approvalOptions,indentApproval,orderApproval,transferApprovers,otpApprovals = {},treasuryPeople = false,activity,backupState = () => null,invoiceAi = createInvoiceAi(),stockCardAi = createStockCardAi(),readFleet } = {}) {
  // The Pulse usernames that approve an Inter Unit Transfer for a site; none when no list is kept.
  const approverLogins=site=>transferApprovers?.logins(site)??[];
  const paymentApproval=otpApprovals.payment, grnApproval=otpApprovals.grn, transferOtp=otpApprovals.transfer;
  // OTPs for diesel to a vehicle under breakdown: one per person and vehicle, for 10 minutes.
  const breakdownOtps=new Map();
  // A Payment Advice waits for its approvers' OTPs when anyone is on the Payment approver list.
  const store=createEntryStore(db,{treasuryPeople,policyFor,siteFor,calendarFor,approverLogins,holdPayment:()=>Boolean(paymentApproval?.active()),holdGrn:()=>Boolean(grnApproval?.active())});
  setRecordTypeLookup(store.typeOf);
  // Telegram notices were withdrawn. Remove the chat IDs they stored.
  db.exec('DROP TABLE IF EXISTS entry_notice_contacts');
  const inbox=assigned||opening ? null : createLocalApproval(db,store);
  const allowedType = type => Object.hasOwn(byId,type)
    && (opening ? siteEntryTypes.includes(type) : !assigned || pilotEntry(type));
  const router=express.Router();
  // Every step saved while this person's request runs carries their login.
  router.use((req,_res,next)=>store.actingAs(req.dieselActor?.login,next));
  registerPaymentAdvice(router,{store,enabled:allowedType('E3')});
  const enforceVisibility = Boolean(assigned && opening);
  const treasuryDocs = ['E3','E21','E24'];
  const canRead = (doc, actor) => !enforceVisibility || mayViewEntry(doc,actor) || (treasuryPeople && treasuryDocs.includes(doc.type) && doc.status!=='Draft' && treasuryPerson(actor));
  // The Treasury people open a payment advice, a voucher and their documents at the site each is filed under, whichever site they work in.
  const treasuryHome = (actor,id) => { const where=treasuryPeople&&treasuryPerson(actor)?store.whereIs(id):undefined; return where&&treasuryDocs.includes(where.type)?where.site:undefined; };
  // The person who made a payment advice, or last saved it, whichever site and role they are working in now.
  const savedAdvice = (doc,actor) => ownPayment(doc,actor) || (doc.type==='E3' && Boolean(doc.savedLogin) && doc.savedLogin===String(actor?.login??'').trim().toLowerCase());
  // Changing a payment advice is Accounts work at the site it is filed under. Its maker, and a Diesel administrator, are taken
  // there from whichever site and role they are in, so its form opens; nobody else gains the right to change it.
  const adviceEditor = (doc,actor) => doc.type==='E3' && (actor.admin===true||ownPayment(doc,actor)) ? paymentActor(actor,doc.site) : null;
  // Each indent carries its Telegram approval outcome to the screens, and whether this person may edit it.
  const withApproval = (docs, actor) => {
    // A purchase order sent to the listed approvers carries its outcome too, and the controls for a person on that list.
    if (orderApproval) {
      const mayDecide = Boolean(orderApproval.mayDecide(actor.login));
      for (const doc of docs) if (doc.type==='E2') {
        doc.approval=orderApproval.decision(doc.id);
        if (mayDecide && doc.approval?.status==='pending' && doc.status==='Awaiting approval') doc.decide=orderApproval.waiting(doc.id);
      }
    }
    // A Payment Advice or an Inter Unit Transfer request sent for OTP approval shows whom it waits for.
    for (const doc of docs) {
      const engine=doc.type==='E3'?paymentApproval:doc.type==='E7'?grnApproval:doc.type==='E19'?transferOtp:null;
      const waiting=engine&&(((doc.type==='E3'||doc.type==='E7')&&doc.status==='Awaiting approval')||(doc.type==='E19'&&doc.status==='Requested'&&!doc.result?.otpApproval))?engine.decision(doc.id):null;
      if (waiting) doc.approval=waiting;
      // A payment advice says whom it waits for and where they act; an approver on the list decides on the advice itself.
      // An approver on the GRN list decides on the GRN itself; nobody approves their own.
      if (doc.type==='E7'&&waiting?.status==='pending'&&doc.maker!==actor.id&&grnApproval?.mayDecide?.(actor.login)) doc.decide=grnApproval.waiting(doc.id);
      if (doc.type==='E3'&&waiting?.status==='pending') {
        if (doc.stage<(doc.result.approvals?.length??0)) waiting.detail='Waiting for '+doc.result.approvals[doc.stage]+' to approve in Diesel, then an OTP from the Payment approver list';
        else waiting.detail+=' · An approver can press Approve on this page, or give their OTP to '+(doc.createdBy||'the person who saved it')+', who types it here';
        if (doc.stage>=(doc.result.approvals?.length??0)&&!ownPayment(doc,actor)&&paymentApproval?.mayDecide?.(actor.login)) doc.decide=paymentApproval.waiting(doc.id);
      }
    }
    // The person who saved an entry waiting for OTPs types them on its page.
    for (const doc of docs) {
      const engine=doc.type==='E2'?orderApproval:doc.type==='E3'?paymentApproval:doc.type==='E7'?grnApproval:doc.type==='E19'?transferOtp:null;
      const waiting=(doc.type==='E2'||doc.type==='E3'||doc.type==='E7')?doc.status==='Awaiting approval':doc.type==='E19'&&doc.status==='Requested'&&!doc.result?.otpApproval;
      if (engine?.otpView && waiting && (doc.maker===actor.id||savedAdvice(doc,actor))) { const view=engine.otpView(doc.id); if (view?.status==='pending'&&view.approvers.length) doc.otp=view; }
    }
    if (!indentApproval) return docs;
    // Only a person on the approver list sees the sanction quantity and the Approve and Decline controls.
    const approver = Boolean(indentApproval.mayDecide?.(actor.login));
    for (const doc of docs) if (doc.type==='E1') {
      doc.approval=indentApproval.decision(doc.id);
      // Once a purchase order uses an approved indent it can no longer be changed.
      // Once approved, an indent is final: it is no longer offered for editing.
      doc.canEdit=doc.maker===actor.id && doc.status!=='Posted';
      if (approver && doc.approval?.status==='pending') doc.decide=indentApproval.waiting(doc.id);
    }
    return docs;
  };
  const closeRights = actor => ({admin:actor.admin===true,approver:Boolean(indentApproval?.mayDecide?.(actor.login))});
  // Approvals are recorded outside the entry store, so each request first carries any new approval onto its indent.
  const carryApprovals = site => {
    if (orderApproval) for (const doc of store.list(site)) if (doc.type==='E2' && doc.status==='Awaiting approval') {
      const decision=orderApproval.waiting(doc.id);
      if (decision && decision.status!=='pending') store.decideOrder(doc.id,{status:decision.status,by:decision.decided_by,reason:decision.reason});
    }
    for (const doc of store.list(site)) {
      const engine=doc.type==='E3'&&doc.status==='Awaiting approval'?paymentApproval:doc.type==='E7'&&doc.status==='Awaiting approval'?grnApproval:doc.type==='E19'&&doc.status==='Requested'?transferOtp:null;
      const decision=engine?.waiting(doc.id);
      if (!decision || decision.status==='pending') continue;
      if (doc.type==='E3') { const advice=store.decidePayment(doc.id,{status:decision.status,by:decision.decided_by,login:decision.decided_login,reason:decision.reason}); if (advice) otpApprovals.paid?.waiting?.(advice); }
      else if (doc.type==='E7') store.decideGrn(doc.id,{status:decision.status,by:decision.decided_by,reason:decision.reason});
      else store.decideTransfer(doc.id,{status:decision.status,by:decision.decided_by,reason:decision.reason});
    }
    if (!indentApproval) return;
    for (const doc of store.list(site)) if (doc.type==='E1' && doc.status==='Saved') {
      const decision=indentApproval.decision(doc.id);
      // An approval taken before the sanction quantity was asked for stands for the quantity requested.
      if (decision?.status==='approved') store.approveIndent(doc.id,{sanctioned:decision.sanctioned??(Number(doc.data?.sanctionQuantity)>0?Number(doc.data.sanctionQuantity):doc.result?.litres),by:decision.by});
    }
  };
  const visibleRecords = actor => store.list(actor.site).filter(doc=>canRead(doc,actor));
  const remoteApproval = approvalOptions && createRemoteApproval(db,store,{...approvalOptions,policyFor,dayFor:store.dayFor});
  if (remoteApproval) registerRemoteApproval(router, remoteApproval);
  if (opening) {
    registerOpeningStock(router,opening,mastersFor);
  } else if (hosted) {
    router.get('/opening-stock',(req,res)=>res.send(openingStockSetupPage(req.dieselActor)));
  }
  router.use('/assets', entryAssets());
  if (!assigned||opening) router.post('/invoice-photo', express.raw({ type: 'image/png', limit: '5mb' }), async (req,res) => {
    if (entryRole(req.dieselActor) !== 'Site Store') return res.sendStatus(403);
    if (!isInvoiceImage(req.body)) return res.status(422).json({error:'Choose a clear invoice photo.'});
    if (readingInvoice) return res.status(429).json({error:'Another invoice is being read. Try again in a moment.'});
    readingInvoice = true;
    try { res.json({fields:await readInvoiceImage(req.body)}); }
    catch { res.status(422).json({error:'Could not read this photo. Enter the invoice details by hand.'}); }
    finally { readingInvoice = false; }
  });
  if (!hosted) router.get('/offline-worker.js',(_req,res)=>res.type('text/javascript').sendFile(fileURLToPath(new URL('./assets/offline-worker.js',import.meta.url))));
  router.use((req,_res,next)=>{
    req.dieselActor.businessDay=store.dayFor(req.dieselActor.site);
    carryApprovals(req.dieselActor.site);
    next();
  });
  // The forms and the bell ask who approves an Inter Unit Transfer for a site.
  router.use((req,_res,next)=>{ if(req.dieselActor) req.dieselActor.approverLogins=approverLogins; next(); });
  // Every signed-in visit keeps the account's person name, so steps saved under that ID read as a name.
  router.use((req,_res,next)=>{ try { if(req.dieselActor) store.rememberName(req.dieselActor); } catch { /* names are best effort */ } next(); });
  // Payment advices waiting for this person's Treasury approval or payment, whatever site they are filed under.
  const paymentsWaiting = actor => {
    if (!treasuryPeople || !allowedType('E3') || !treasuryPerson(actor)) return [];
    for (const site of new Set(store.everyEntry().filter(doc=>doc.type==='E3'&&doc.status==='Awaiting approval').map(doc=>doc.site))) carryApprovals(site);
    return treasuryWaiting(store.everyEntry(),actor);
  };
  router.get('/payment-advice/waiting',(req,res)=>{
    const actor=req.dieselActor;
    if (!treasuryPeople || !allowedType('E3')) return res.sendStatus(404);
    if (!treasuryPerson(actor)) return res.status(403).send('Only the Treasury approvers, the person who enters payments and Diesel administrators open this page.');
    res.set('Cache-Control','no-store').send(shellPage('Payment advices waiting for you',actor,'E3',waitingPath,treasuryPage(paymentsWaiting(actor))));
  });
  router.get('/',(req,res)=>{
    const actor=req.dieselActor, sources=registerSources(actor,req.query);
    res.send(registerPage(actor,sources.filter(doc=>mayOpenType(req,doc.type)&&canRead(doc,{...actor,site:doc.site??actor.site})),null,req.query,sources));
  });
  router.get('/approvals',(req,res)=>res.send(approvalsPage(req.dieselActor,visibleRecords(req.dieselActor),req.query.type,store.transferNotices(req.dieselActor))));
  router.get('/workspace',(req,res)=>{
    res.send(workspacePage(req.dieselActor));
  });
  // The sites this person may open, and the saved entries of some of them without repeats.
  const openSites = actor => entrySiteDirectory(actor).filter(row=>row.allowed!==false).map(row=>[row.site,row.name]);
  const recordsOf = (actor,places) => {
    const found=new Map();
    for (const place of places) for (const doc of store.list(place)) if (canRead(doc,{...actor,site:place})) found.set(doc.id,doc);
    return [...found.values()];
  };
  const scheduleRecords=actor=>{
    const rows=new Map();
    for(const site of deliveryScheduleSites(actor)) {
      carryApprovals(site);
      for(const row of store.list(site)) rows.set(row.id,row);
    }
    return [...rows.values()];
  };
  const materialInRecords=actor=>{
    const rows=new Map();
    for(const site of materialInSites(actor)) for(const row of store.list(site)) rows.set(row.id,row);
    return [...rows.values()];
  };
  // Delivery / Diversion Schedules for a site that are waiting to be received, for the Material In form.
  // Material In/Gate Entry numbers of a site still to be received, for the GRN form.
  router.get('/material-in/numbers.json',(req,res)=>{
    if (!allowedType('E7')) return res.sendStatus(404);
    const actor=req.dieselActor;
    if (!mayStartEntry(actor,byId.E7)) return res.sendStatus(403);
    res.set('Cache-Control','no-store').json(materialInNumbers(actor,materialInRecords(actor),{site:req.query.site,recordId:req.query.record}));
  });
  router.get('/material-in/schedules.json',(req,res)=>{
    if (!allowedType('E18')) return res.sendStatus(404);
    const actor=req.dieselActor;
    if (!mayStartEntry(actor,byId.E18)) return res.sendStatus(403);
    const rows=materialInRecords(actor), existing=rows.find(row=>row.id===req.query.record&&row.type==='E18');
    const scope={day:typeof req.query.day==='string'&&req.query.day?req.query.day:actor.businessDay,recordId:existing?.id,savedSite:existing?.site};
    // With a vehicle and no site, the schedules that vehicle may be received against at any site.
    if (typeof req.query.vehicle==='string'&&req.query.vehicle&&!req.query.site) return res.set('Cache-Control','no-store').json(materialInMatches(actor,rows,{...scope,vehicle:req.query.vehicle}));
    res.set('Cache-Control','no-store').json(materialInSchedules(actor,rows,{site:req.query.site,...scope}));
  });
  // An uploaded invoice is read for the details the Material In form holds. Nothing is saved by reading it.
  // The built-in reader comes first and sends nothing outside. Gemini is asked only when that reader
  // does not find the invoice number, date, amount and vehicle, as with a photo or a scanned page.
  router.post('/material-in/invoice.json',express.json({limit:'8mb'}),async (req,res)=>{
    if (!allowedType('E18')) return res.sendStatus(404);
    if (!mayStartEntry(req.dieselActor,byId.E18)) return res.sendStatus(403);
    res.set('Cache-Control','no-store');
    const data=req.body?.data;
    if (typeof data!=='string'||data.length>7_200_000||!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return res.status(422).json({error:'Choose a PDF, JPG or PNG up to 5 MB.'});
    try {
      const bytes=Buffer.from(data,'base64'), own=readInvoiceFile(bytes), kind=invoiceKind(bytes);
      if (!kind) return res.json({read:false,reason:'unreadable'});
      if (own.read && ['invoiceNo','invoiceDate','invoiceAmount','vehicleNo'].every(key=>own.details[key]!==undefined)) return res.json({...own,by:'reader'});
      const asked=invoiceAi.enabled?await invoiceAi.read(bytes):null;
      // What the built-in reader did find is exact, so it stands over the service's reading.
      const details={...asked,...(own.read?own.details:{})};
      if (asked && Object.keys(details).length>=3) return res.json({read:true,details,by:'gemini'});
      if (own.read) return res.json({...own,by:'reader'});
      res.json({read:false,reason:kind==='application/pdf'||invoiceAi.enabled?'unreadable':'photo'});
    }
    catch { res.json({read:false,reason:'unreadable'}); }
  });
  router.get('/delivery-schedule/orders.json',(req,res)=>{
    if (!allowedType('E4')) return res.sendStatus(404);
    const actor=req.dieselActor;
    if (!mayStartEntry(actor,byId.E4)) return res.sendStatus(403);
    const rows=scheduleRecords(actor), existing=rows.find(row=>row.id===req.query.record&&row.type==='E4');
    res.set('Cache-Control','no-store').json(deliveryScheduleOrders(actor,rows,{location:req.query.location,
      day:typeof req.query.day==='string'?req.query.day:actor.businessDay,recordId:existing?.id,savedSite:existing?.site}));
  });
  // What is waiting for this person at their site: approvals to give, and their own returned or draft entries.
  const waitingFor = actor => {
    const rows=withApproval(store.list(actor.site),actor).filter(doc=>canRead(doc,actor));
    const work=pendingWork(rows,actor), notices=store.transferNotices(actor), transfers=notices.length;
    return {...work,transfers,total:work.total+transfers,keys:{...work.keys,give:[...work.keys.give,...notices.map(notice=>notice.id+':'+notice.kind)]}};
  };
  router.get('/shell-parts.html',(req,res)=>res.set('Cache-Control','no-store').type('html').send(shellParts(req.dieselActor)));
  // `who` names the person signed in, so what they have seen is remembered for them whatever page or site they open.
  router.get('/pending.json',(req,res)=>{
    const who=String(req.dieselActor.login??req.dieselActor.id??'');
    if (treasuryPeople && treasuryOnly(req.dieselActor)) {
      const rows=paymentsWaiting(req.dieselActor);
      return res.set('Cache-Control','no-store').json({approvals:0,returned:0,drafts:0,transfers:0,fuel:0,payments:rows.length,total:rows.length,keys:{give:rows.map(doc=>doc.id+':'+doc.rev+':'+doc.status),back:[]},who});
    }
    const work=waitingFor(req.dieselActor), fuel=fuelOffice(req.dieselActor)&&mayPostFuel(req,req.dieselActor)?waitingFuel(req.dieselActor).length:0;
    const indents=indentApproval?.askedAt?waitingIndents(store.everyEntry(),req.dieselActor,indentApproval,clock()):[];
    res.set('Cache-Control','no-store').json({...work,fuel,total:work.total+fuel,who,...(indents.length?{indents,indentApprovers:approverNames(indentApproval)}:{})});
  });
  // Search box: saved entries by number, supplier, vehicle or entry name, across the sites this person may open.
  // A module not ticked for this person in Pulse is left out of the search, the records lists, their counts and exports.
  const mayOpenType=(req,type)=>!req.dieselRights || partAllowed(req.dieselRights,partForUrl('/entries/type/'+type));
  router.get('/search.json',(req,res)=>{
    const actor=req.dieselActor;
    res.set('Cache-Control','no-store').json(searchRecords(recordsOf(actor,openSites(actor).map(([value])=>value)).filter(doc=>mayOpenType(req,doc.type)),req.query.q));
  });
  // A register normally lists the signed-in site. sites=all, or one site this person may open, widens or moves it;
  // that is how a Dashboard card opens the same records it counted.
  const registerSources = (actor,query) => {
    const places=openSites(actor).map(([value])=>value);
    // A location filter lists every site this person may open under that location.
    // Several can be ticked at once: every site under each ticked location, and each ticked site.
    // With none ticked ("All locations") the list holds every site this person may open, unless a link names sites.
    const picks=[].concat(query.location??[]).flatMap(value=>String(value).split(',')).map(value=>value.trim()).filter(Boolean);
    const named=String(query.sites??'').split(',').filter(value=>places.includes(value));
    const fromPicks=places.filter(site=>picks.some(pick=>{ const one=siteFilter(pick), under=locationFilter(pick); return one ? sameSite(site,one) : under ? locationName(site)===under : false; }));
    const chosen=picks.length ? fromPicks : named.length ? named : [...new Set([actor.site,...places])];
    const found=recordsOf(actor,chosen);
    // The Treasury people's lists of payment advices and vouchers hold every site, not only the sites they work in.
    if (treasuryPeople&&treasuryOnly(actor)&&!picks.length&&!named.length) {
      const have=new Set(found.map(doc=>doc.id));
      for (const doc of store.everyEntry()) if (treasuryDocs.includes(doc.type)&&!have.has(doc.id)) found.push(doc);
    }
    // An approved amendment is part of its order, which lists once with its A1 mark; one still waiting lists on its own.
    return withApproval(found.filter(doc=>!(doc.type==='E2'&&doc.data?.amendOf&&doc.status==='Superseded')),actor);
  };
  // The dashboard reads the saved entries of one site, or of every site this person may open.
  // Stock Statement (Stock Storage Management): a storage location's stock over a period, from every saved movement.
  // A person held to some sites reads only those in the stock and payment reports too. null: every site.
  const reportSites=actor=>{
    if (actor.admin===true||reportViewer(actor)||!(actor.siteLock||actor.assignments)) return null;
    const keys=new Set([...openSites(actor).flat(),actor.site].map(siteKey));
    return site=>keys.has(siteKey(site));
  };
  const reportStock=actor=>{ const open=reportSites(actor)??(()=>true); return {movements:store.stockMovements().filter(move=>open(move.site)),storages:statementStorages().filter(row=>open(row.site))}; };
  router.get('/stock-statement',(req,res)=>{ const {movements,storages}=reportStock(req.dieselActor); res.send(stockStatementPage(req.dieselActor,movements,storages)); });
  // Inventory opening: diesel in each storage location from the old software. Any Diesel user enters it; no approval.
  router.get('/inventory-opening',(req,res)=>res.send(inventoryOpeningPage(req.dieselActor,store.openings.list())));
  // Report Stock Movement Dump: every stock movement, filtered by company, item, date and doctype.
  router.get('/reports',(req,res)=>res.send(reportsPage(req.dieselActor)));
  // The Activity Log and the Deleted Entries are for Diesel administrators alone.
  const auditor=req=>req.dieselActor?.admin===true;
  router.get('/report/activity-log',(req,res,next)=>{
    if (!auditor(req)) return recordNotice(res,403,'The Activity Log was not opened: only a Diesel administrator may see it.');
    try { res.send(dieselReportPage(req.dieselActor,activityReport,{today:new Date(Date.now()+19800000).toISOString().slice(0,10),store,activity},req.query)); } catch (error) { next(error); }
  });
  router.use('/deleted-entries',(req,res,next)=>auditor(req)?next():recordNotice(res,403,'Deleted Entries was not opened: only a Diesel administrator may see it.'));
  const numbered=value=>{ const doc=typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value)?store.entry(value):undefined; return doc?.number?formatIndentNumber(doc.number):value; };
  router.get('/deleted-entries',(req,res)=>res.send(deletedListPage(req.dieselActor,store.deletedEntries(),{backup:backupState(),said:req.query.restored?'Restored as a draft: '+String(req.query.restored).slice(0,80)+'.':''})));
  router.get('/deleted-entries/:seq',(req,res)=>{ const row=store.deletedEntry(Number(req.params.seq)); row?res.send(deletedViewPage(req.dieselActor,row,{named:numbered})):res.sendStatus(404); });
  router.get('/deleted-entries/:seq/file/:id',(req,res)=>{ const file=store.deletedFile(Number(req.params.seq),req.params.id); file?res.attachment(file.name).type(file.mime).send(Buffer.from(file.bytes)):res.sendStatus(404); });
  router.post('/deleted-entries/:seq/restore',express.urlencoded({extended:false,limit:'2kb'}),(req,res)=>{
    const a=req.dieselActor, seq=Number(req.params.seq), row=store.deletedEntry(seq);
    if (!row) return res.sendStatus(404);
    if (req.body?.actor!==(a.actionContext??a.id)) return res.status(403).send(deletedViewPage(a,row,{named:numbered,error:'This page was opened under another site or role. Open it again.'}));
    try { const doc=store.restoreDeleted(seq,a); res.redirect(303,deletedPath+'?restored='+encodeURIComponent((byId[doc.type]?.name??'Entry')+' '+(doc.number?formatIndentNumber(doc.number):'(draft)'))); }
    catch (error) { res.status(422).send(deletedViewPage(a,store.deletedEntry(seq),{named:numbered,error:error.message})); }
  });
  // The Treasury people work on the payment advices of every site.
  const adviceDocs=actor=>{ const open=treasuryPeople&&treasuryPerson(actor)?null:reportSites(actor); return open?store.everyEntry().filter(doc=>doc.type!=='E3'||open(doc.site)):store.everyEntry(); };
  // The reports of diesel-reports/: one page for all, filled from the saved entries of the sites this person may open.
  router.get('/report/:id',async (req,res,next)=>{
    const report=reportById(req.params.id), a=req.dieselActor;
    if (!report) return next();
    try {
      const fleet=report.area==='vehicle-fuel'?await fleetOf(req,true):null, engines={E1:indentApproval,E2:orderApproval,E3:paymentApproval,E7:grnApproval,E19:transferOtp};
      const source=reportSource({docs:store.everyEntry(),movements:store.stockMovements(),sites:a.admin===true||reportViewer(a)?null:[...new Set([a.site,...openSites(a).map(([site])=>site)])],today:a.businessDay??store.dayFor(a.site),
        rates:a.dieselRates??[],vehicles:fleet?fleetVehicles(fleet.equipment,fleet.drivers):[],approvalOf:doc=>engines[doc.type]?.waiting?.(doc.id)??null});
      res.send(dieselReportPage(a,report,source,req.query));
    } catch (error) { next(error); }
  });
  router.get('/payment-advice-report',(req,res)=>res.send(paymentAdviceReportPage(req.dieselActor,adviceRows(adviceDocs(req.dieselActor)),req.query,{deleted:req.dieselActor.admin===true||reportViewer(req.dieselActor)?store.deletedAdvices():null})));
  router.get('/stock-movement-dump',(req,res)=>{ const {movements,storages}=reportStock(req.dieselActor); res.send(stockMovementDumpPage(req.dieselActor,dumpRows(movements,store.everyEntry()),req.query,storages)); });
  router.post('/inventory-opening',express.json({limit:'2mb'}),(req,res,next)=>{
    try {
      const today=req.dieselActor.businessDay??new Date(Date.now()+19800000).toISOString().slice(0,10), log=store.stockMovements();
      // An opening is the oldest stock of its storage: it cannot be dated after the storage's first other movement.
      const firstMove=(site,storage)=>log.filter(move=>move.site===site&&move.storage===storage&&move.type!=='Opening').reduce((first,move)=>!first||move.date<first?move.date:first,undefined);
      const saved=store.openings.save(req.body?.rows,req.dieselActor,{storages:statementStorages(),today,firstMove});
      res.json({saved:saved.length,openings:store.openings.list()});
    } catch(error) { if(error instanceof OpeningError) res.status(error.status).json({error:error.message}); else next(error); }
  });
  router.post('/inventory-opening/delete',express.json({limit:'8kb'}),(req,res,next)=>{
    try {
      const site=String(req.body?.site??''), storage=String(req.body?.storage??'');
      const moved=store.stockMovements().find(move=>move.site===site&&move.storage===storage&&move.type!=='Opening');
      if(moved) throw new OpeningError(storage+' already has stock movements in Pulse ('+moved.type+' '+moved.doc+'), so its opening cannot be deleted. Change its quantity instead.',409);
      store.openings.remove(site,storage,req.dieselActor); res.json({openings:store.openings.list()});
    }
    catch(error) { if(error instanceof OpeningError) res.status(error.status).json({error:error.message}); else next(error); }
  });
  // Ledger of an account from the vouchers of the sites this person may open. It follows the Voucher register's rule:
  // where entries are assigned by role, only those who see vouchers may open it; everyone else who sees vouchers may.
  // The Ledger moved to Reports as the Account Ledger; old links open it with the same account and dates.
  router.get('/account-ledger',(req,res)=>{
    const actor=req.dieselActor;
    const every=reportViewer(actor);
    if (!every && enforceVisibility && !mayViewEntryType('E21',actor)) return recordNotice(res,403,'The Account Ledger was not opened: it shows voucher balances, which your role ('+(actor.role??actor.profile??'this role')+') does not see. Ask a Diesel administrator to give you an Accounts role if you need it.');
    const sites=openSites(actor), docs=every?store.everyEntry():recordsOf(actor,sites.map(([value])=>value)), vouchers=docs.filter(doc=>['E21','E24'].includes(doc.type));
    const locations=[...new Set([...masterRows('storage-location-master').map(row=>String(row.Location??'').trim()),...vouchers.map(doc=>String(doc.data?.location??doc.site??'').trim())].filter(Boolean))].sort();
    res.send(accountLedgerPage(actor,vouchers,req.query,{today:actor.businessDay??store.dayFor(actor.site),docs,locations}));
  });
  router.get('/ledger',(req,res,next)=>{
    if (req.query.legacy!=='1') return res.redirect(302,'/entries/account-ledger'+(req.query.account?'?'+new URLSearchParams({account:req.query.account,from:req.query.from??'',to:req.query.to??'',show:'1'}).toString():''));
    next();
  });
  router.get('/ledger',(req,res)=>{
    const actor=req.dieselActor;
    if (enforceVisibility && !mayViewEntryType('E21',actor)) return recordNotice(res,403,'The Ledger was not opened: it shows voucher balances, which your role ('+(actor.role??actor.profile??'this role')+') does not see. Ask a Diesel administrator to give you an Accounts role if you need it.');
    const sites=openSites(actor), vouchers=recordsOf(actor,sites.map(([value])=>value)).filter(doc=>['E21','E24'].includes(doc.type));
    res.send(ledgerPage(actor,vouchers,req.query,{sites,today:actor.businessDay??store.dayFor(actor.site)}));
  });
  router.get('/dashboard',async (req,res)=>{
    const actor=req.dieselActor, sites=openSites(actor);
    // The Dashboard opens on All sites; one or more sites can be ticked (sent as repeated or comma-separated site values).
    const ticked=[...new Set([].concat(req.query.site??[]).flatMap(value=>String(value).split(',')).map(value=>value.trim()).filter(value=>sites.some(([open])=>open===value)))];
    const site=ticked.length&&ticked.length<sites.length?ticked.join(','):'all', chosen=site==='all'?sites.map(([value])=>value):ticked;
    // The figures are the same for every role: they count every entry of the chosen sites, as the stock book does. What this
    // person may open stays with their role.
    const found=new Map(chosen.flatMap(place=>store.list(place)).map(doc=>[doc.id,doc]));
    // Closing stock is the stock book's movements of every storage location at the chosen sites.
    const keys=new Set(chosen.map(place=>siteKey(place))), movements=store.stockMovements().filter(move=>keys.has(move.site));
    // Issue by equipment type: the type of each vehicle, from the Equipment Master.
    const fleet=req.query.tab==='issue'?await fleetOf(req,false):{equipment:[]};
    const types=new Map(fleetVehicles(fleet.equipment,[]).flatMap(vehicle=>[[plate(vehicle.no),vehicle.type],...(vehicle.reg?[[plate(vehicle.reg),vehicle.type]]:[])]));
    // The stock book keys a site by its short name; show it by the site's full name.
    const names=sites.map(([value,name])=>[siteKey(value),name]);
    res.send(dashboardPage(actor,[...found.values()],req.query,{sites,site,today:actor.businessDay??store.dayFor(actor.site),
      movements,names,vehicleType:vehicle=>types.get(plate(vehicle))??'',
      mayOpenType:type=>allowedType(type)&&(!enforceVisibility||mayViewEntryType(type,actor)),mayOpenEntry:doc=>canRead(doc,{...actor,site:doc.site??actor.site})}));
  });
  // Shift and stock for the role home screen. Stock waits until the site's opening stock is set up.
  function siteToday(actor) {
    let stock = null;
    if (!opening || siteFor(actor.site)) {
      try { stock = store.stockPicture(actor.site); } catch { stock = null; }
    }
    return { shift: store.currentShift(actor.site), stock };
  }
  function withAlerts(render, today = false) {
    return (req,res) => {
      const actor = req.dieselActor, rows = visibleRecords(actor);
      const policy = policyFor(actor.site,actor.businessDay);
      if (opening) {
        const approved=mastersFor(actor.site);
        policy.calibrations=approved.instruments;
        policy.lowStorage=lowStorage(store.storageBalances(actor.site),approved.storage);
      }
      if (policy.alerts.has('Days of stock') && (!opening || siteFor(actor.site))) {
        policy.daysOfStock=store.stockPicture(actor.site)['Days of stock'];
      }
      res.send(render(actor, rows, entryAlerts(rows, actor, policy), today ? siteToday(actor) : undefined));
    };
  }
  router.get('/alerts',withAlerts((actor, _rows, alerts) => alertsPage(actor, alerts)));
  router.get('/home',withAlerts(roleHomePage, true));
  router.get('/type/:type',(req,res)=>{
    if (!allowedType(req.params.type)) return res.sendStatus(404);
    const actor=req.dieselActor, sources=registerSources(actor,req.query), rows=sources.filter(doc=>mayOpenType(req,doc.type)&&canRead(doc,{...actor,site:doc.site??actor.site}));
    if (enforceVisibility && !mayViewEntryType(req.params.type,actor) && !rows.some(row=>row.type===req.params.type)) {
      return res.sendStatus(403);
    }
    res.send(registerPage(actor,rows,req.params.type,req.query,sources));
  });
  router.get('/start/:type',(req,res)=>{
    const module=byId[req.params.type], actor=req.dieselActor;
    if (!allowedType(req.params.type) || !module.maker) return res.sendStatus(404);
    if (mayStartEntry(actor,module)) return res.redirect(303,'/entries/new/'+module.id);
    res.redirect(303,'/entries/workspace');
  });
  router.post('/start/:type',(req,res)=>{
    const module=byId[req.params.type], actor=req.dieselActor;
    if (!allowedType(req.params.type) || !module.maker) return res.sendStatus(404);
    const context=entryCreationContext(actor,module);
    if (!context) return res.status(403).send('Your account has no maker assignment for this module.');
    if (!mayStartEntry(actor,module) && !req.activateEntryContext?.(context)) return res.sendStatus(403);
    res.redirect(303,'/entries/new/'+module.id);
  });
  // Vehicle fuel issue opens on the Diesel Issue Register form: Scan & Review of a shift's stock card, and Manual Entry.
  // The live site stock workspace keeps its earlier form.
  // A stock card is filed under the location on it, so cards are looked for at every site this person may open.
  const everySite=actor=>recordsOf(actor,[...new Set([actor.site,...openSites(actor).map(([site])=>site)])]);
  // Who posts vehicle fuel issues: the office, with the Edit right for them in Pulse. What a supervisor makes, or anyone
  // without that right, waits in Pending for Posting.
  const mayEditFuel = req => !req.dieselRights||actionAllowed(req.dieselRights,partForUrl('/entries/type/E11'),'Edit');
  const mayPostFuel = (req,actor) => actor.admin===true||(actor.supervisor!==true&&mayEditFuel(req));
  // Whoever cannot post works in Manual Entry alone: scanning, Pending for Posting and the posted cards are the office's.
  const manualOnly = req => !mayPostFuel(req,req.dieselActor), manualOnlyText='Your login makes vehicle fuel issues with Manual Entry only. Scan & Review, Pending for Posting and Posted cards are for the office.';
  // Posting needs no Bowser operator role: the office works in whichever role it has chosen. Edit changes to that role itself.
  const fuelOffice = actor => !actor.siteEntryTypes && allowedType('E11');
  const fuelSites = actor => [...new Set([actor.site,...openSites(actor).map(([site])=>site)])].filter(site=>fuelSiteOpen(actor,site));
  const waitingFuel = actor => { const sites=fuelSites(actor); return store.pendingFuel().filter(doc=>sites.includes(doc.site)); };
  const fuelForm = actor => !actor.siteEntryTypes && allowedType('E11') && mayStartEntry(actor,byId.E11);
  const fleetOf = async (req,recent) => {
    try { return (await (req.readFleet ? req.readFleet(recent) : readFleet?.(recent))) ?? {equipment:[],drivers:[]}; }
    catch { return {equipment:[],drivers:[]}; }
  };
  // The page shows a preview of the scanned card, so it may show images and PDFs the person chose on their own computer.
  const fuelPolicy="default-src 'none'; style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self'; frame-src 'self' blob:; img-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://pulse.cmll.in";
  // What the form needs from the masters and the books. An entry being edited is left out of the stock and the last
  // readings, so the form shows them as they were before it.
  async function fuelIssueData(req,a,edit) {
    const fleet=await fleetOf(req,true), stock=store.transferStock(edit?.id), today=a.businessDay??store.dayFor(a.site);
    const issues=store.fuelIssues().filter(doc=>doc.id!==edit?.id);
    const before=edit?issues.filter(doc=>doc.day<edit.day||(doc.day===edit.day&&String(doc.created??'')<=String(edit.created??''))):issues;
    // A new entry takes the last reading before its own date from the last week's entries, and from `older` for anything before it.
    const week=dayBefore(today,7);
    const locations=fuelLocations(a);
    // A vehicle under breakdown in BDMS for more than 24 hours carries the reason: saving it needs the OTP. A newer breakdown is only named.
    const open=await recentBreakdowns(), down=breakdownsNeedingOtp(open);
    const vehicles=fleetVehicles(fleet.equipment,fleet.drivers,tankCapacities(masterRows('cost-centre-vehicle-master'))).map(vehicle=>{
      const row=breakdownOf(vehicle.no,down,vehicle.reg); return row?{...vehicle,down:breakdownMessage(vehicle.no,row)}:breakdownOf(vehicle.no,open,vehicle.reg)?{...vehicle,downNew:true}:vehicle; });
    return { vehicles, drivers:driverNames(fleet.drivers), people:peopleById(fleet.drivers), locations, held:Boolean(a.siteLock||a.fuelSite),
      storages:Object.fromEntries(locations.map(location=>[location,fuelStorages(location,stock)])), older:lastReadings(issues.filter(doc=>doc.day<week)),
      ...(edit?{last:lastReadings(before),next:nextReadings((kept=>issues.filter(doc=>!kept.has(doc)))(new Set(before)))}:{}),
      entries:issues.filter(doc=>doc.day>=week).map(shiftRow), reading:stockCardAi.enabled, today,
      ...(edit?{edit:{id:edit.id,rev:edit.rev,day:edit.day,no:formatIndentNumber(edit.number),at:edit.created,by:edit.createdBy??'',data:edit.data,pending:edit.status===pendingPosting}}:{}),
      mayPost:mayPostFuel(req,a), waiting:waitingFuel(a).length };
  }
  // The storages, with their stock lots, of every location this person issues diesel at; an entry being edited is left out.
  const chargeableData=(a,edit)=>{ const stock=store.transferStock(edit); return {stores:Object.fromEntries(fuelLocations(a).map(location=>[location,fuelStorages(location,stock).map(({code,name,stock:held,lots})=>({code,name,stock:held,lots}))]))}; };
  const mayEditChargeable=(req,doc,a)=>isChargeable(doc)&&fuelSiteOpen(a,doc.site)&&['Posted','Draft',pendingPosting].includes(doc.status)&&a.site===doc.site&&mayStartEntry(a,byId.E25)
    &&(!req.dieselRights||actionAllowed(req.dieselRights,partForUrl('/entries/type/E25'),'Edit'))&&!store.editRefusal(doc.id,a,{admin:a.admin===true});
  // The form of a saved fuel issue opens only for someone who may save it: the Bowser operator role of its site, with the
  // right to edit, and an entry nothing else holds.
  const mayEditFuelIssue=(req,doc,a)=>isFuelIssue(doc)&&fuelSiteOpen(a,doc.site)&&['Posted','Draft',pendingPosting].includes(doc.status)&&a.site===doc.site&&fuelForm(a)
    &&(!req.dieselRights||actionAllowed(req.dieselRights,partForUrl('/entries/type/E11'),'Edit'))&&!store.editRefusal(doc.id,a,{admin:a.admin===true});
  router.get('/new/E11',async (req,res,next)=>{
    const a=req.dieselActor;
    if (!fuelForm(a)) return next();
    a.fuelIssue=await fuelIssueData(req,a);
    res.set('Content-Security-Policy',fuelPolicy).send(detailPage(a,store.fresh('E11',a),store.list(a.site),[],null,fuelIssueDefinition()));
  });
  // Edit on a saved fuel issue: the same form, filled in. Nothing changes until it is saved.
  router.get('/record/:id',async (req,res,next)=>{
    if (req.query.edit!=='1') return next();
    const a=req.dieselActor;
    let doc; try { doc=store.read(req.params.id,a.site,a); } catch { return next(); }
    if (!mayEditFuelIssue(req,doc,a)) return next();
    a.fuelIssue=await fuelIssueData(req,a,doc);
    res.set('Content-Security-Policy',fuelPolicy).send(detailPage(a,{...doc,editing:true},store.list(a.site),[],null,fuelIssueDefinition()));
  });
  // The stock of each storage now, for a form that has been open while others saved. An entry being edited is left out.
  router.get('/fuel-issue/stock.json',(req,res)=>{
    const a=req.dieselActor;
    if (!fuelForm(a)) return res.sendStatus(403);
    const edit=typeof req.query.edit==='string' && /^[\w-]{1,64}$/.test(req.query.edit) ? req.query.edit : undefined, stock=store.transferStock(edit);
    res.set('Cache-Control','no-store').json({storages:Object.fromEntries(fuelLocations(a).map(location=>[location,fuelStorages(location,stock).map(({code,stock:litres,lots})=>({code,stock:litres,lots}))]))});
  });
  // A stock card is read for the Scan & Review page. Nothing is saved by reading it.
  router.post(['/fuel-issue/read-card','/fuel-issue/register'],(req,res,next)=>manualOnly(req)?res.status(403).json({error:manualOnlyText}):next());
  router.post('/fuel-issue/read-card',express.json({limit:'30mb'}),async (req,res)=>{
    if (!fuelForm(req.dieselActor)) return res.sendStatus(403);
    res.set('Cache-Control','no-store');
    const pages=req.body?.pages;
    if (!Array.isArray(pages)||!pages.length||pages.length>4||pages.some(page=>typeof page!=='string'||page.length>7_200_000||!/^[A-Za-z0-9+/]*={0,2}$/.test(page))) {
      return res.status(422).json({error:'Choose up to four pages of the stock card, each a PDF, JPG or PNG up to 5 MB.'});
    }
    // The same file is refused before it is read: it is already posted, and reading it again costs a call.
    const buffers=pages.map(page=>Buffer.from(page,'base64')), fingerprint=cardFingerprint(buffers), posted=store.list(req.dieselActor.site);
    const again=sameCard({fingerprint},posted);
    if (again) return res.json({read:false,duplicate:again,reason:'This stock card is already uploaded and posted.'});
    if (!stockCardAi.enabled) return res.json({read:false,reason:'Reading a stock card needs the AI reading service, which is not set up on this server. Use Manual Entry, or ask the administrator to add the reading key.'});
    const card=await stockCardAi.read(buffers);
    if (!card) return res.json({read:false,reason:'Diesel could not read this stock card. Check that the photo is sharp, straight and shows the whole sheet, then try again, or use Manual Entry.'});
    // Another photo or scan of a posted card reads the same: the page warns before anything is reviewed.
    const similar=sameCard({day:card.header?.date,shift:card.header?.shift,bowser:card.header?.bowser,lines:card.rows.map(row=>({vehicle:row.equipment,litres:row.qty}))},posted);
    res.json({read:true,card,fingerprint,...(similar?{duplicate:similar}:{})});
  });
  // A reviewed stock card is posted as one Vehicle fuel issue per line, all together or none.
  router.post('/fuel-issue/register',express.json({limit:'32mb'}),async (req,res)=>{
    const a=req.dieselActor;
    if (req.body?.actor!==(a.actionContext ?? a.id)) return res.status(403).json({error:'This page was opened under another site or role. Refresh the page and try again.'});
    if (!fuelForm(a)) return res.sendStatus(403);
    const rows=req.body.rows;
    if (!Array.isArray(rows)||!rows.length) return res.status(422).json({error:'The stock card has no entries to post. Read a card or add the entries first.'});
    if (rows.length>200) return res.status(422).json({error:'A stock card can post up to 200 entries at a time. Split the card and post it in parts.'});
    // One card is posted once: the same file always, and a card that reads the same unless the person said it is another card.
    const fingerprint=/^[a-f0-9]{64}$/.test(req.body.sheet?.cardHash??'')?req.body.sheet.cardHash:'';
    const again=sameCard({fingerprint,day:req.body.day,shift:rows[0]?.shift,bowser:req.body.sheet?.bowser,lines:rows.map(row=>({vehicle:row?.vehicle,litres:row?.litres}))},everySite(a));
    if (again&&(again.how==='file'||req.body.notDuplicate!==true)) return res.status(409).json({duplicate:again,error:again.how==='file'
      ?'This stock card is already posted as '+(again.first===again.last?again.first:again.first+' – '+again.last)+'. Nothing was posted again.'
      :again.matched+' of '+again.total+' entries on this card are already posted as '+(again.first===again.last?again.first:again.first+' – '+again.last)+'. If it is a different card, confirm it and post again.'});
    const fleet=await fleetOf(req,false), vehicles=fleetVehicles(fleet.equipment,fleet.drivers), ref=randomUUID(), people=peopleById(fleet.drivers,fleet.employees);
    const sheet={...req.body.sheet}, bowserDriver=personById(people,sheet.bowserDriver); if (bowserDriver) sheet.bowserDriver=bowserDriver.name;
    const named=(index,row)=>'Entry '+(index+1)+(row?.vehicle?' ('+String(row.vehicle).slice(0,40)+')':'')+' was not posted: ';
    try {
      const prepared=rows.map((row,index)=>{
        try { return checkFuelIssue(a,{...(row&&typeof row==='object'?row:{}),source:'Scan & Review',register:JSON.stringify({...sheet,ref})},vehicles,[],people); }
        catch (error) { throw Error(named(index,row)+error.message+' Nothing on this card was posted.'); }
      });
      // As in Manual Entry, a vehicle under breakdown in BDMS for more than 24 hours needs the OTP; one OTP covers the card.
      const stopped=breakdownsNeedingOtp(await currentBreakdowns()), broken=new Map();
      for (const data of prepared) {
        const row=breakdownOf(data.vehicle,stopped,vehicles.find(v=>v.no===data.vehicle)?.reg??''); if (row) broken.set(data,row);
      }
      const names=[...new Set([...broken.keys()].map(data=>data.vehicle))].sort(), otpKey=a.id+'|card|'+names.join('|').toUpperCase();
      if (broken.size) {
        const typed=String(req.body.breakdownOtp??'').trim(), held=breakdownOtps.get(otpKey), are=names.join(', ')+(names.length>1?' are':' is');
        if (!(held && held.expires>Date.now() && typed && typed===held.code)) {
          if (typed) return res.status(409).json({otpRequired:true,error:'That OTP is wrong or has expired. Enter the OTP sent on Telegram, or ask for a new one.'});
          const approvers=(indentApproval?.people?.()??[]).filter(person=>person.chat), bot=indentApproval?.telegram;
          if (!approvers.length||!bot) return res.status(422).json({error:are+' under breakdown in BDMS for more than 24 hours, and no Indent approver has Telegram linked to receive the OTP. Nothing on this card was posted.'});
          const code=String(randomInt(100000,1000000));
          breakdownOtps.set(otpKey,{code,expires:Date.now()+10*60_000,to:approvers.map(person=>person.name)});
          const text='🔧 OTP '+code+' to issue diesel from a scanned stock card to vehicles under breakdown in BDMS for more than 24 hours:\n'
            +[...broken].map(([data,row])=>data.vehicle+' · '+Number(data.litres||0).toLocaleString('en-IN')+' L'+(row.reference?' ('+row.reference+(row.status?', '+row.status:'')+')':'')).join('\n').slice(0,3000)
            +'\nAsked by '+(a.employee?.name??a.requestedBy??'a Diesel user')+' at '+(prepared[0].location??a.site)+'.\nValid 10 minutes. Share it only if this issue is allowed.';
          await Promise.all(approvers.map(person=>bot.send('sendMessage',{chat_id:person.chat,text}).catch(()=>null)));
          return res.status(409).json({otpRequired:true,error:are+' under breakdown in BDMS for more than 24 hours. An OTP was sent on Telegram to '+approvers.map(person=>person.name).join(', ')+'. Enter it to post this card.'});
        }
      }
      const saved=[], matched=new Set(), hold=!mayPostFuel(req,a);
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const [index,data] of prepared.entries()) {
          try {
            // A line a supervisor already entered by hand, still waiting, is posted from the card instead of being added twice.
            const twin=hold?null:store.pendingFuel().find(doc=>!matched.has(doc.id)&&doc.site===a.site&&doc.day===req.body.day&&doc.data?.source!=='Scan & Review'&&doc.data?.shift===data.shift&&doc.data?.storage===data.storage&&plate(doc.data?.vehicle)===plate(data.vehicle)&&Math.abs(Number(doc.data?.litres)-Number(data.litres))<=0.01);
            if (twin) matched.add(twin.id);
            saved.push(store.write(twin?.id??randomUUID(),a,{type:'E11',action:'Submit',rev:twin?.rev??0,day:req.body.day,hold,...(twin?{reopen:true}:{}),data:twin?{...twin.data,...data}:data}));
          }
          catch (error) { throw Error(named(index,data)+error.message+' Nothing on this card was posted.'); }
        }
        // The scan of the card is kept with it (up to four pages), so the posted card can be viewed and exported with it.
        const scans=Array.isArray(req.body.scans)?req.body.scans.slice(0,4):[];
        scans.forEach((scan,index)=>{
          const mime=['application/pdf','image/jpeg','image/png'].includes(scan?.mime)?scan.mime:'';
          if (!mime||typeof scan.data!=='string'||scan.data.length>7_200_000||!/^[A-Za-z0-9+/]*={0,2}$/.test(scan.data)) return;
          db.prepare('INSERT INTO entry_review_files VALUES(?,?,?,?,?)').run(randomUUID(),'card:'+ref,String(scan.name||'Page '+(index+1)).slice(0,120),mime,Buffer.from(scan.data,'base64'));
        });
        db.exec('COMMIT');
        breakdownOtps.delete(otpKey);
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      res.json({ref,count:saved.length,litres:saved.reduce((sum,doc)=>sum+doc.data.litres,0),first:formatIndentNumber(saved[0].number),
        last:formatIndentNumber(saved.at(-1).number),at:saved.at(-1).created,entries:saved.map(shiftRow),held:hold,matched:matched.size});
    } catch (error) { res.status(422).json({error:error.message}); }
  });
  // The name behind an employee ID that the page's own Driver Master list does not have.
  router.get('/fuel-issue/person.json',async (req,res)=>{
    if (!fuelForm(req.dieselActor)) return res.sendStatus(403);
    const fleet=await fleetOf(req,false);
    res.set('Cache-Control','no-store').json({person:personById(peopleById(fleet.drivers,fleet.employees),String(req.query.id??'').slice(0,40))});
  });
  // Posted stock cards: the list with a vehicle search, one card with its scan and review, the card as a PDF, a scan page.
  const cardScans=ref=>db.prepare("SELECT name,mime,bytes FROM entry_review_files WHERE doc=? ORDER BY rowid").all('card:'+ref);
  const fuelRecords=a=>everySite(a).filter(doc=>doc.type!=='E11'||fuelSiteOpen(a,doc.site));
  const cardOf=(a,ref)=>postedCards(fuelRecords(a),{waiting:true}).find(card=>card.ref===ref);
  // Pending for Posting: what the supervisors made, for the office to check, correct and post.
  router.get('/fuel-issue/pending',async (req,res,next)=>{
    if (manualOnly(req)) return res.status(403).type('text').send(manualOnlyText);
    const a=req.dieselActor;
    if (!allowedType('E11')) return res.sendStatus(404);
    try {
      const fleet=await fleetOf(req,true), vehicles=fleetVehicles(fleet.equipment,fleet.drivers,tankCapacities(masterRows('cost-centre-vehicle-master')));
      const waiting=waitingFuel(a).length, rows=waiting?pendingRows(store.everyEntry(),{sites:fuelSites(a),vehicles,today:a.businessDay??store.dayFor(a.site)}):[];
      res.set('Cache-Control','no-store').send(shellPage('Pending for Posting',a,'E11','/entries/type/E11',pendingPage(a,rows,{mayPost:fuelOffice(a)&&mayPostFuel(req,a),mayEdit:fuelOffice(a)&&mayEditFuel(req),opensForm:fuelForm(a)})));
    } catch (error) { next(error); }
  });
  router.post('/fuel-issue/post',express.json({limit:'100kb'}),(req,res)=>{
    const a=req.dieselActor, items=req.body?.items;
    if (req.body?.actor!==(a.actionContext ?? a.id)) return res.status(403).json({error:'This page was opened under another site or role. Refresh the page and try again.'});
    if (!fuelOffice(a)||!mayPostFuel(req,a)) return res.status(403).json({error:'Your login cannot post vehicle fuel issues. The office posts them: it needs the Edit right for Vehicle fuel issue in Pulse, and a supervisor’s login cannot have it.'});
    if (!Array.isArray(items)||!items.length||items.length>300) return res.status(422).json({error:'Select 1 to 300 entries to post.'});
    // Oldest first, so each reading is checked after the one before it is posted. One that is refused stays waiting.
    const sites=fuelSites(a), wanted=items.map(item=>({...item,doc:store.pendingFuel().find(doc=>doc.id===item?.id)})).sort((x,y)=>String(x.doc?.day).localeCompare(String(y.doc?.day))||String(x.doc?.created).localeCompare(String(y.doc?.created)));
    const posted=[], kept=[];
    for (const {id,rev,doc} of wanted) {
      const number=doc?formatIndentNumber(doc.number):'';
      if (!doc||!sites.includes(doc.site)) { kept.push({id,number,reason:'It is no longer waiting to be posted. Refresh the page.'}); continue; }
      try { store.postFuelIssue(id,{...a,site:doc.site},rev); posted.push(id); } catch (error) { kept.push({id,number,reason:error.message}); }
    }
    res.json({posted,kept});
  });
  router.get('/fuel-issue/cards',(req,res)=>{
    if (manualOnly(req)) return res.status(403).type('text').send(manualOnlyText);
    const a=req.dieselActor;
    if (!allowedType('E11')) return res.sendStatus(404);
    const rows=fuelRecords(a), q=typeof req.query.q==='string'?req.query.q.trim().slice(0,40):'';
    res.send(shellPage('Posted stock cards',a,'E11','/entries/type/E11',cardsList(postedCards(rows),{q,issues:q?vehicleIssues(rows,q):[]})));
  });
  router.use('/fuel-issue/card',(req,res,next)=>manualOnly(req)?res.status(403).type('text').send(manualOnlyText):next());
  router.get('/fuel-issue/card/:ref.pdf',async (req,res)=>{
    const card=allowedType('E11')&&cardOf(req.dieselActor,req.params.ref);
    if (!card) return res.status(404).type('text').send('This stock card is not posted at your site, so it cannot be exported. Open it from Posted stock cards.');
    const file=await cardPdf(card,cardScans(card.ref));
    res.type('application/pdf').set('Content-Disposition',`attachment; filename="Stock card ${card.location} ${String(card.day).split('-').reverse().join('-')} ${card.shift}.pdf"`).send(file);
  });
  router.get('/fuel-issue/card/:ref/scan/:n',(req,res)=>{
    const card=allowedType('E11')&&cardOf(req.dieselActor,req.params.ref), scan=card&&cardScans(card.ref)[Number(req.params.n)];
    if (!scan) return res.sendStatus(404);
    res.type(scan.mime).set('Cache-Control','private, max-age=86400').send(scan.bytes);
  });
  router.get('/fuel-issue/card/:ref',(req,res)=>{
    const a=req.dieselActor, card=allowedType('E11')&&cardOf(a,req.params.ref);
    if (!card) return res.status(404).type('text').send('This stock card is not posted at your site. Open it from Posted stock cards.');
    res.set('Content-Security-Policy',fuelPolicy).send(shellPage('Stock card '+card.location,a,'E11','/entries/fuel-issue/cards',cardView(card,cardScans(card.ref))));
  });
  // A payment advice may hold one vendor's references at several sites: its page reads the entries of every site the person pays for.
  const paymentRows=(person,site)=>[...new Map([...store.list(site),...paymentSites(person).flatMap(place=>store.list(place.site))].map(row=>[row.id,row])).values()];
  router.get('/new/:type',(req,res)=>{
    const a=req.dieselActor, t=byId[req.params.type];
    if (!allowedType(req.params.type) || !t.maker) return res.sendStatus(404);
    // Delivery / Diversion Schedules are made from approved POs; New entry opens their list.
    if (t.id==='E4') return res.redirect(303,'/entries/type/E4');
    // A payment advice started from Payment advice › To pay opens with the ticked items chosen, at their site.
    if (t.id==='E3'&&req.query.refs) {
      const refs=startingReferences(req.query.refs), site=typeof req.query.site==='string'?req.query.site:'', writer=site&&paymentActor(a,site);
      if(!refs||!writer) return res.status(422).send('The items chosen to pay could not be opened: choose them again on Payment advice › To pay, from a site where you prepare payments.');
      const advice=store.fresh('E3',writer);
      advice.data={...advice.data,location:paymentLocation(site),references:refs};
      // The form is opened under the person's own site and role, as a normal New entry is; Save files it under the site of its references.
      return res.send(detailPage({...writer,actionContext:a.actionContext??a.id},advice,paymentRows(a,site),[],null,store.definition('E3',site)));
    }
    if (!mayStartEntry(a,t)) return res.status(403).send(assigned
      ? 'Your selected assignment cannot create this entry. Use New entry in Workspace to choose a permitted site.'
      : 'Use New entry in Workspace to choose a site for this module.');
    if (opening) {
      const config=siteFor(a.site);
      if (!config) return res.redirect(303,'/entries/opening-stock');
      if (t.id==='E5'&&!config.receiptScenarios.length) {
        return res.status(409).send('Approve the receipt scenario in Location Master before allowing a tanker in.');
      }
      if (t.id==='E11'&&(!config.vehicles.length||!config.drivers.length||!config.storage.some(row=>row.type==='Bowser'))) {
        return res.status(409).send('Approve vehicles and drivers for this site and include a bowser in opening stock before recording a fuel issue.');
      }
      if (t.id==='E10A'&&!['UG tank','Bowser'].every(type=>config.storage.some(row=>row.type===type))) {
        return res.status(409).send('Opening stock must include a tank and a bowser to record a transfer between them.');
      }
    }
    if (t.id==='E1') {
      try {
        const doc=store.openIndent(a);
        doc.selectedSite=req.query.site===a.site?a.site:'';
        const closed=indentClosed(a,clock()), html=detailPage(a,doc,store.list(a.site),[],doc.selectedSite?store.stockPicture(a.site,doc.day):{},store.definition(t.id,a.site));
        // Outside the indent hours the form opens with the reason on it and nothing to save with.
        return res.send(closed?html.replace(/<div class="context-bar">/,'<p class="indent-closed" role="alert">'+closed+'</p>$&').replace('<body ','<body data-indent-closed="1" '):html);
      }
      catch(error) { return res.status(422).send(error.message); }
    }
    const blank=store.fresh(t.id,a);
    // Amend PO: the approved order's form with all its details, every field editable, saved as its amendment.
    if (t.id==='E2'&&typeof req.query.amend==='string') {
      let order;
      try { order=store.read(req.query.amend,a.site); } catch { order=null; }
      if (!order||order.type!=='E2') return res.status(404).send('That purchase order was not found at this site. Open Amend PO from the approved purchase order.');
      if (order.status!=='Posted'||order.data?.amendOf) return res.status(409).send('Only an approved purchase order can be amended.');
      if (order.site!==a.site) return res.status(409).send('Open the purchase order from its own site ('+order.site+') to amend it.');
      const open=store.list(a.site).find(row=>row.type==='E2'&&row.data?.amendOf===order.id&&['Draft','Returned','Awaiting approval'].includes(row.status));
      if (open) return res.redirect(303,'/entries/record/'+open.id);
      blank.data={...order.data,amendOf:order.id,amendReason:''};
      blank.selectedSite=order.site;
      blank.amending={id:order.id,number:order.number,no:(Number(order.amendmentNo)||0)+1};
      return res.send(detailPage(a,blank,store.list(a.site),[],null,store.definition(t.id,a.site)));
    }
    // The transfers show the stock lots of each storage location.
    if (['E19','E20','E22'].includes(t.id)) a.transferStock=store.transferStock();
    if (t.id==='E25') a.chargeable={...chargeableData(a),waits:!mayPostFuel(req,a)};
    // A new purchase order shows a site only after the person has picked it on the form.
    if (t.id==='E2') blank.selectedSite=req.query.site===a.site?a.site:'';
    // A supplier bill offers the pending GRN bills of every site this person passes bills for.
    if (t.id==='E8') a.supplierBills=supplierBillChoices(a,site=>store.list(site),{orderOf:store.entry});
    if (t.id==='E9') a.freightTrips=freightAdviceChoices(a,site=>store.list(site));
    if (['E21','E24'].includes(t.id)) a.voucherChoices=voucherChoices(a,site=>store.list(site));
    if (t.id==='E23') a.debitNoteChoices=debitNoteChoices(a,site=>store.list(site));
    res.send(detailPage(a,blank,store.list(a.site),[],null,store.definition(t.id,a.site)));
  });
  // A saved purchase order as a PDF, for anyone who may open the record.
  router.get('/record/:id/purchase-order.pdf',async (req,res,next)=>{
    const a=req.dieselActor;
    let doc;
    try { doc=store.read(req.params.id,a.site); } catch { return res.sendStatus(404); }
    if (doc.type!=='E2' || !canRead(doc,a)) return res.sendStatus(404);
    try {
      const bytes=await purchaseOrderPdf(doc,store.list(a.site));
      res.attachment((doc.number||'purchase-order-draft').replace(/[^\w.-]+/g,'-')+'.pdf').type('application/pdf').send(Buffer.from(bytes));
    } catch(error) { next(error); }
  });
  // A party's ledger for the Ledger balance window on a payment advice: opening, total debit and credit, balance, entries.
  router.get('/party-ledger',(req,res)=>{
    const party=typeof req.query.party==='string'?req.query.party.trim():'';
    if (!party) return res.status(422).json({error:'Choose the party first.'});
    res.json(partyLedger(store.everyEntry(),party,masterRows('account-master')));
  });
  // A Payment Advice as a PDF in the company layout, once its payment is released (Treasury confirmed the UTR).
  // A passed Freight bill's debit note on the transporter, as a PDF. Older bills work it out from what they saved.
  router.get('/record/:id/debit-note.pdf',async (req,res,next)=>{
    const a=req.dieselActor;
    let doc;
    try { doc=store.read(req.params.id,a.site); } catch { return res.sendStatus(404); }
    if (doc.type!=='E9' || !canRead(doc,a)) return res.sendStatus(404);
    const note=doc.status==='Posted'&&isFreightAdvice(doc)?freightDebitNote(doc):null;
    if (!note) return res.status(409).type('text').send('This freight bill has no debit note: nothing was deducted from the transporter.');
    try {
      const bytes=await freightDebitNotePdf(note);
      res.attachment((note.number||'debit-note').replace(/[^\w.-]+/g,'-')+'.pdf').type('application/pdf').send(Buffer.from(bytes));
    } catch(error) { next(error); }
  });
  router.get('/record/:id/payment-advice.pdf',async (req,res,next)=>{
    const a=req.dieselActor;
    let doc;
    try { doc=store.read(req.params.id,treasuryHome(a,req.params.id)??a.site); } catch { return res.sendStatus(404); }
    if (doc.type!=='E3' || !canRead(doc,a)) return res.sendStatus(404);
    if (doc.status!=='Posted' || !(doc.result?.utr || doc.result?.confirmedAt)) return res.status(409).type('text').send('The Payment Advice PDF is ready once the payment is released.');
    try {
      const rows=store.everyEntry(), party=doc.result?.supplier??doc.data?.party;
      const references=new Map(rows.map(row=>[row.id,formatIndentNumber(row.type==='E8'?row.data?.bill||row.number:row.number)]));
      const bank=accountBankRows(masterRows('account-master'))[party]??{};
      // Ledger Outstanding: the party's opening from the Account Master plus Diesel's entries, as the ledger window shows.
      const ledgerBalance=partyLedger(rows,party,masterRows('account-master')).balance;
      const bytes=await paymentAdvicePdf(doc,{rows,references,bank,location:doc.data?.location,ledgerBalance});
      res.attachment((doc.number||'payment-advice').replace(/[^\w.-]+/g,'-')+'.pdf').type('application/pdf').send(Buffer.from(bytes));
    } catch(error) { next(error); }
  });
  // The payment section of a saved purchase order: its own page, opened from the link on the order.
  router.get('/record/:id/payment',(req,res)=>{
    const a=req.dieselActor;
    let doc;
    try { doc=store.read(req.params.id,a.site); } catch { return res.sendStatus(404); }
    if (doc.type!=='E2' || !doc.rev || !canRead(doc,a)) return res.sendStatus(404);
    // Open the payment section of a PO = a new Payment Advice, the same form as in Workspace, with this PO chosen for its balance.
    if (req.query.old!=='1') {
      const writer=paymentActor(a,doc.site);
      if (!writer) return res.status(403).send('Only Accounts can prepare a payment advice for this purchase order. Ask a Diesel administrator for the Accounts role at this site.');
      let ref;
      try { ref=store.paymentReferences(writer,{day:store.dayFor(doc.site)}).find(row=>row.kind==='Order'&&(row.id===doc.id||row.po===doc.id)); } catch {}
      if (ref&&ref.balance>0) return res.redirect(303,'/entries/new/E3?'+new URLSearchParams({site:doc.site,refs:JSON.stringify([{reference:ref.id,kind:'Order',amount:Math.round(ref.balance*100)/100}])}));
      if (ref) return res.status(409).type('html').send('<!doctype html><meta charset="utf-8"><title>Already paid</title><link rel="stylesheet" href="/theme/assets/fonts.css"><style>body{font:14px var(--font);margin:48px auto;max-width:640px;padding:0 20px;color:#1f2937}a{color:#4c1d95}</style><h1 style="font-size:20px">Nothing left to pay on this purchase order</h1><p>Its full amount is already paid or sits in a payment advice.</p><p><a href="/entries/type/E3">Open Payment advices →</a> · <a href="/entries/record/'+encodeURIComponent(doc.id)+'">← Back to the purchase order</a></p>');
    }
    const payments=store.list(a.site).filter(row=>row.type==='E3'&&canRead(row,a));
    res.send(paymentPage(a,doc,{saved:req.query.saved==='1',payments:!enforceVisibility||mayViewEntryType('E3',a)||payments.length?payments:undefined}));
  });
  router.post('/record/:id/payment',express.json({limit:'64kb'}),(req,res)=>{
    const a=req.dieselActor;
    if (req.body?.actor!==(a.actionContext ?? a.id)) return res.status(403).json({error:'Switch back to the site and role that opened this page.'});
    try {
      const current=store.read(req.params.id,a.site);
      if (current.type!=='E2' || !canRead(current,a)) return res.sendStatus(404);
      const doc=store.savePayment(req.params.id,a,req.body);
      res.json({url:paymentPath(doc)+'?saved=1'});
    } catch (e) { res.status(422).json({error:e.message}); }
  });
  // A record that does not open says why, in words, instead of a bare Not Found.
  const recordNotice=(res,status,message)=>res.status(status).type('html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Record not opened</title><link rel="stylesheet" href="/theme/assets/fonts.css"><style>body{font:14px var(--font);margin:48px auto;max-width:640px;padding:0 20px;color:#1f2937}a{color:#4c1d95}</style><h1 style="font-size:20px">This record did not open</h1><p>'+String(message).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])+'</p><p><a href="/entries/">← Back to Diesel entries</a></p>');
  // Double-clicking a document number anywhere opens its document: the number is looked up and the record opened,
  // with the record's own access checks.
  router.get('/open',(req,res)=>{
    const id=store.byNumber(req.query.number);
    if(!id) return recordNotice(res,404,'No document numbered '+String(req.query.number??'').slice(0,80)+' is in Diesel. It may be a number from another system, or the entry was deleted.');
    res.redirect(303,'/entries/record/'+id);
  });
  // Quick view of a document by its number, for the side panel: the same access checks as opening the record.
  router.get('/peek.json',(req,res)=>{
    res.set('Cache-Control','no-store');
    const number=String(req.query.number??'').slice(0,80), id=store.byNumber(number);
    const refuse=(status,message)=>res.status(status).json({message});
    if (!id) return refuse(404,'No document numbered '+number+' is in Diesel. It may be a number from another system, or the entry was deleted.');
    const where=store.whereIs(id), a={...req.dieselActor};
    if (where && where.site!==a.site) {
      const places=new Set([...openSites(a).map(([site])=>site),...materialInSites(a),...deliveryScheduleSites(a)]);
      if (places.has(where.site)||treasuryHome(a,id)) a.site=where.site;
    }
    let doc;
    try { doc=store.read(id,a.site,a); }
    catch { return refuse(403,'The document '+number+' is filed under '+(where?.site??'another site')+', which your login is not working in. Choose that site in the site and role picker to open it.'); }
    if (!canRead(doc,a) && !transferOpenTo(doc,a,approverLogins)) return refuse(403,doc.status==='Draft'
      ? 'The document '+number+' is a draft, and a draft opens only for the person who saved it.'
      : 'Your role ('+(a.role??a.profile??'')+') does not open the '+(byId[doc.type]?.name??'document')+' '+number+'. Switch to a role that works on it.');
    res.json(quickView(doc,store.everyEntry()));
  });
  router.get('/record/:id',(req,res)=>{
    const a=req.dieselActor, homeOfPage=a.site;
    const where=store.whereIs(req.params.id);
    if (!where) return recordNotice(res,404,'This record is not in Diesel. It may have been deleted, or the link is incomplete.');
    // A record filed under another site this person may open (a location's purchase order, a register across sites)
    // opens as that site, as the lists that show it do.
    if (where.site!==a.site) {
      const places=new Set([...openSites(a).map(([site])=>site),...materialInSites(a),...deliveryScheduleSites(a)]);
      if (places.has(where.site)||treasuryHome(a,req.params.id)) a.site=where.site;
    }
    let doc;
    try { doc=store.read(req.params.id,a.site,a); if (doc.type==='E1'&&doc.status==='Posted'&&req.query.edit==='1'&&!store.editRefusal(doc.id,a,{admin:a.admin===true})) doc={...doc,editing:true}; }
    catch { return recordNotice(res,404,'This record is filed under '+where.site+', which your login is not working in. Choose '+where.site+' in the site and role picker, then open it again.'); }
    // An Inter Unit Transfer opens for the people who approve or receive it, whatever role they are working in.
    // Every saved record ends with its Document Reference strip: the earlier and later documents of its chain.
    // A saved record also gets Edit / Delete at the top right, which opens a small window over the page.
    { const send=res.send.bind(res), refs=documentReferences(doc,store.everyEntry());
      const why=verb=>doc.status==='Draft' ? '' : store.changeRefusal(doc.id,adviceEditor(doc,{...a,site:doc.site})??{...a,site:doc.site},{admin:a.admin===true,verb});
      // The person who made it may delete it from any site and role; Edit asks for the one it was made in.
      const change=why('changed'), tools=recordActionTools(doc, change&&why('deleted') ? change : '', Boolean(change));
      // An approved indent also gets Close indent, for the people who may close it and hold the Edit right in Pulse.
      const close=doc.type==='E1'&&indentCloseTools(doc,store.everyEntry(),store.mayCloseIndent(doc,a,closeRights(a))&&(!req.dieselRights||actionAllowed(req.dieselRights,partForUrl('/entries/type/E1'),'Edit')));
      const fresh=byId[doc.type]?.maker&&allowedType(doc.type)&&!treasuryOnly(a)&&(!req.dieselRights||actionAllowed(req.dieselRights,partForUrl('/entries/type/'+doc.type),'Create'))?newEntryTool(a,byId[doc.type]):'';
      res.send=body=>{
        if (typeof body!=='string') return send(body);
        let page=body;
        if (fresh) page=page.replace('<div class="page-tools">','<div class="page-tools">'+fresh);
        if (refs&&page.includes('<section id="offline-entries"')) page=page.replace('<section id="offline-entries"',refs+'<section id="offline-entries"');
        if (tools&&page.includes('<div class="page-tools">')) page=page.replace('<div class="page-tools">','<div class="page-tools">'+tools.button).replace('</body>',tools.window+'<script type="module" src="/entries/assets/record-actions.js"></script></body>');
        if (close&&page.includes('<div class="page-tools">')) page=page.replace('<div class="page-tools">','<div class="page-tools">'+close.button).replace('</body>',close.window+'<script type="module" src="/entries/assets/indent-close.js"></script></body>');
        return send(page);
      }; }
    // A payment advice left as a draft opens its form for the people who may change it, not a page nobody can save from.
    if (doc.type==='E3'&&doc.status==='Draft'&&doc.rev>0&&req.query.form!=='1') {
      const accounts=adviceEditor(doc,a);
      if (accounts&&doc.maker===accounts.id&&(accounts.profile!==a.profile||where.site!==homeOfPage)&&req.activateEntryContext?.({site:accounts.site,role:accounts.profile})) return res.redirect(303,'/entries/record/'+doc.id+'?form=1');
    }
    if (!canRead(doc,a) && !transferOpenTo(doc,a,approverLogins)) return recordNotice(res,404,doc.status==='Draft'
      ? 'This is a draft, and a draft opens only for the person who saved it.'
      : 'Your role ('+(a.role??a.profile??'')+') does not open this kind of entry. Switch to a role that works on it.');
    try {
      withApproval([doc],a);
      if (['E19','E20','E22'].includes(doc.type)) a.transferStock=store.transferStock(doc.id);
      if ((req.query.edit==='1'||doc.status==='Draft')&&mayEditChargeable(req,doc,a)) { doc={...doc,editing:true}; a.chargeable={...chargeableData(a,doc.id),waits:!mayPostFuel(req,a)}; }
      if (doc.type==='E8') a.supplierBills=supplierBillChoices(a,site=>store.list(site),{recordId:doc.id,savedGrn:doc.data.grn,orderOf:store.entry});a.orderOf=store.entry;
      if (doc.type==='E9'&&doc.data.location!==undefined) a.freightTrips=freightAdviceChoices(a,site=>store.list(site),{recordId:doc.id});
      if (['E21','E24'].includes(doc.type)) a.voucherChoices=voucherChoices(a,site=>store.list(site));
      if (doc.type==='E23') a.debitNoteChoices=debitNoteChoices(a,site=>store.list(site));
      let picture=null;
      if(doc.type==='E1') {
        // Historical records remain readable if their date predates the site's opening stock.
        try {picture=store.stockPicture(a.site,doc.day);} catch { /* Show the stock availability message. */ }
      }
      // A schedule made from a PO: the buyer of its site may route it, until Material In is made against it.
      if (doc.type==='E4'&&doc.result?.auto) {
        const received=store.everyEntry().some(row=>row.type==='E18'&&row.data?.ds===doc.id&&!['Draft','Returned','Superseded'].includes(row.status));
        const buyer=deliveryScheduleActor(a,doc.site);
        doc.route={may:Boolean(buyer)&&!received,refusal:received?'Material In is made, so the route is fixed.':buyer?'':'Only the Procurement Executive of '+doc.site+' updates the route.',
          sites:entrySiteDirectory(a).map(row=>row.name)};
      }
      // A record saved before Created By was kept shows its maker's name when Diesel knows it.
      if (!doc.createdBy && doc.maker && store.knownName(doc.maker)) doc.createdBy=store.knownName(doc.maker);
      res.send(detailPage(a,doc,doc.type==='E3'?paymentRows(a,a.site):store.list(a.site),store.history(doc.id),picture,store.definition(doc.type,a.site),
        remoteApproval?.enabled(doc,a)));
    }
    catch (error) {
      console.error('Record page failed', req.params.id, error);
      recordNotice(res,500,'Diesel could not draw this record: '+(error?.message||'unknown error')+'. Send this message to support with the record link.');
    }
  });
  router.get('/file/:id',(req,res)=>{
    try {
      const actor = req.dieselActor;
      // A file opens wherever its record does: at the site worked in, or at another site this person may open.
      const home=store.whereIs(store.fileOf(req.params.id))?.site, site=home&&(placesOf(actor).has(home)||treasuryHome(actor,store.fileOf(req.params.id)))?home:actor.site;
      const f=store.file(req.params.id,site);
      if (!canRead(store.read(f.doc,site),{...actor,site})) return res.sendStatus(404);
      res.attachment(f.name).type(f.mime).send(Buffer.from(f.bytes));
    }
    catch { res.sendStatus(404); }
  });
  router.get('/bank-file/:id',(req,res)=>{
    try {
      const d=store.read(req.params.id,req.dieselActor.site);
      if(!(treasuryPeople?treasuryPerson(req.dieselActor):entryRole(req.dieselActor)==='Treasury')||d.type!=='E3'||!d.result.bankFileAt||!canRead(d,req.dieselActor)) return res.sendStatus(403);
      res.attachment(d.number+(opening?'-advice.csv':'-review.csv')).type('text/csv')
        .send(entryCsv(paymentAdviceCsvRows(d,store.list(d.site))));
    } catch {res.sendStatus(404);}
  });
  if (inbox) router.post('/approval/:id/:step',express.json({limit:'4kb'}),(req,res)=>{
    try {
      if(req.params.step==='request') return res.json({code:inbox.issue(req.params.id,req.dieselActor)});
      if(req.params.step==='confirm') return res.json({url:'/entries/record/'+inbox.confirm(req.params.id,req.dieselActor,req.body.code).id});
      res.sendStatus(404);
    } catch(e) {res.status(422).json({error:e.message});}
  });
  // Records ticked on the register: only those are exported.
  const picked = (rows,ids) => { const chosen=new Set(String(ids??'').split(',').filter(Boolean)); return chosen.size?rows.filter(doc=>chosen.has(doc.id)):rows; };
  // Columns chosen in the Export window (cols=name|name…): only those are written, in the register's own order.
  const chosenColumns = (table,cols) => {
    const wanted=new Set(String(cols??'').split('|').map(name=>name.trim()).filter(Boolean));
    if (!wanted.size||!table.length) return table;
    const keep=table[0].map((name,index)=>wanted.has(String(name))?index:-1).filter(index=>index>=0);
    return keep.length?table.map(row=>keep.map(index=>row[index])):table;
  };
  // The filters an export was made with, for its Filters sheet and the PDF's first line.
  const exportFilters = query => [['Entry',query.type?byId[query.type]?.name??query.type:'All entries'],['Search',query.q],['Status',query.status],
    ['Location',[].concat(query.location??[]).join(', ')||(query.sites&&query.sites!=='all'?String(query.sites):'')],['From',query.from?String(query.from).split('-').reverse().join('-'):''],['To',query.to?String(query.to).split('-').reverse().join('-'):'']]
    .filter(([,value])=>value);
  const exportedRows = (req) => {
    const actor=req.dieselActor,sources=registerSources(actor,req.query);
    return [picked(filterRegister(sources.filter(doc=>mayOpenType(req,doc.type)&&canRead(doc,{...actor,site:doc.site??actor.site})),req.query.type,registerFilters(req.query),sources),req.query.ids),sources];
  };
  for (const [extension,mime,serialize] of [
    ['csv','text/csv',(rows,sources,cols)=>entryCsv(chosenColumns(purchaseOrdersOnly(rows)?purchaseOrderExportRows(rows,sources):entryCsvRows(rows,sources),cols))],
    ['xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',(rows,sources,cols,filters)=>registerWorkbook(chosenColumns(purchaseOrdersOnly(rows)?purchaseOrderExportRows(rows,sources):entryExportRows(rows,sources),cols),{sheetName:purchaseOrdersOnly(rows)?'Purchase Orders':'Diesel Entries',filters})],
  ]) router.get('/export.'+extension,(req,res)=>{
    const [rows,sources]=exportedRows(req);
    res.attachment((purchaseOrdersOnly(rows)?'diesel-purchase-orders.':'diesel-entries.')+extension).type(mime).send(serialize(rows,sources,req.query.cols,exportFilters(req.query)));
  });
  // The columns an export of this register would have, for the Export window's tick boxes.
  router.get('/export-columns.json',(req,res)=>{
    const [rows,sources]=exportedRows(req);
    const table=rows.length?(purchaseOrdersOnly(rows)?purchaseOrderExportRows(rows,sources):entryExportRows(rows,sources)):[[]];
    res.set('Cache-Control','no-store').json({columns:table[0].map(String),count:rows.length});
  });
  // The register as a PDF: purchase orders in full, one after another; any other register as a list.
  router.get('/export.pdf',async (req,res,next)=>{
    const [rows,sources]=exportedRows(req);
    try {
      const orders=purchaseOrdersOnly(rows)&&!req.query.cols;
      const list=chosenColumns(entryExportRows(rows,sources),req.query.cols);
      // A3 or A4, landscape or portrait, as chosen in Export PDF; A3 landscape otherwise. Every column is printed.
      const layout={size:req.query.size==='a4'?'a4':'a3',orientation:req.query.orient==='portrait'?'portrait':'landscape',filters:exportFilters(req.query).map(([name,value])=>name+': '+value).join(' · ')};
      const title=req.query.type&&byId[req.query.type]?byId[req.query.type].name+' register':'Diesel entries';
      const bytes=orders ? await purchaseOrdersPdf(rows.slice(0,200),sources)
        : await registerPdf(title,list[0].map(String),list.slice(1).map(row=>row.map(cell=>String(cell??''))),layout);
      res.attachment(orders?'diesel-purchase-orders.pdf':'diesel-entries.pdf').type('application/pdf').send(Buffer.from(bytes));
    } catch(error) { next(error); }
  });
  // CSV downloads are not offered: a table goes out as Excel or PDF. The month-end journal is its CSV as an Excel sheet.
  const csvAsExcel=text=>{
    const rows=[]; let row=[], cell='', quoted=false;
    for (let i=0;i<text.length;i++) { const c=text[i];
      if (quoted) { if (c==='"'&&text[i+1]==='"') { cell+='"'; i++; } else if (c==='"') quoted=false; else cell+=c; }
      else if (c==='"') quoted=true; else if (c===',') { row.push(cell); cell=''; } else if (c==='\n') { row.push(cell.replace(/\r$/,'')); rows.push(row); row=[]; cell=''; } else cell+=c; }
    if (cell||row.length) { row.push(cell); rows.push(row); }
    const html=value=>String(value).replace(/^\uFEFF/,'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]);
    return '<html><head><meta charset="utf-8"></head><body><table>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+html(v)+'</td>').join('')+'</tr>').join('')+'</table></body></html>';
  };
  router.get('/accounting/:id.xls',(req,res)=>{
    const actor = req.dieselActor;
    if (!['Head – Accounts','CFO'].includes(entryRole(actor))) return res.sendStatus(403);
    let close;
    try { close=store.read(req.params.id,actor.site); } catch { return res.sendStatus(404); }
    if (close.type !== 'E17' || close.status !== 'Posted') return res.sendStatus(404);
    res.attachment(close.number+'-review-journal.xls').type('application/vnd.ms-excel').send(csvAsExcel(closeJournalCsv(close)));
  });
  router.get('/accounting/:id.csv',(req,res)=>{
    const actor = req.dieselActor;
    if (!['Head – Accounts','CFO'].includes(entryRole(actor))) return res.sendStatus(403);
    let close;
    try { close=store.read(req.params.id,actor.site); } catch { return res.sendStatus(404); }
    if (close.type !== 'E17' || close.status !== 'Posted') return res.sendStatus(404);
    res.attachment(close.number+'-review-journal.csv').type('text/csv').send(closeJournalCsv(close));
  });
  // OTP approval: the person who saved a Purchase Order, Payment Advice or Inter Unit Transfer request types the OTPs the
  // approvers gave them. Resend OTP sends new ones, and the earlier ones stop working.
  const otpEngine=type=>type==='E2'?orderApproval:type==='E3'?paymentApproval:type==='E7'?grnApproval:type==='E19'?transferOtp:null;
  for (const step of ['confirm','resend']) router.post('/record/:id/otp/'+step,express.json({limit:'4kb'}),async (req,res)=>{
    const actor=req.dieselActor;
    if (req.body?.actor!==(actor.actionContext ?? actor.id)) return res.status(403).json({error:'This page was opened under another site or role. Refresh the page and try again.'});
    const doc=openSites(actor).flatMap(([site])=>store.list(site)).find(row=>row.id===req.params.id);
    const engine=doc&&otpEngine(doc.type);
    if (!doc || !engine?.confirm) return res.status(404).json({error:'This entry is not waiting for OTP approval. Refresh the page.'});
    if (doc.maker!==actor.id && !savedAdvice(doc,actor)) return res.status(403).json({error:'Only the person who saved '+formatIndentNumber(doc.number)+' types its OTPs. Approvers approve it from My approvals.'});
    try {
      if (step==='resend') {
        const sent=await engine.resend(doc,store.list(doc.site));
        return res.json({message:'New OTPs sent'+(sent?' to '+sent+' approver'+(sent===1?'':'s')+' on Telegram':'')+'. The earlier OTPs no longer work.'});
      }
      const codes=req.body?.codes&&typeof req.body.codes==='object'?req.body.codes:{};
      const outcome=await engine.confirm(doc.id,doc.rev,codes);
      if (outcome.approved) {
        const decision=engine.waiting(doc.id);
        if (doc.type==='E2') store.decideOrder(doc.id,{status:'approved',by:decision?.decided_by});
        else if (doc.type==='E3') { const advice=store.decidePayment(doc.id,{status:'approved',by:decision?.decided_by,login:decision?.decided_login}); if (advice) otpApprovals.paid?.waiting?.(advice); }
        else if (doc.type==='E7') store.decideGrn(doc.id,{status:'approved',by:decision?.decided_by});
        else store.decideTransfer(doc.id,{status:'approved',by:decision?.decided_by});
        return res.json({approved:true,url:'/entries/record/'+doc.id,message:'Approved.'});
      }
      if (outcome.problems.length) return res.status(422).json({error:outcome.problems.join(' ')+(outcome.waiting.length?' Still waiting for: '+outcome.waiting.join(', ')+'.':'')});
      res.json({approved:false,message:'OTP accepted. Still waiting for: '+outcome.waiting.join(', ')+'.'});
    } catch (e) { res.status(422).json({error:e.message}); }
  });
  // Delete, offered on a saved Freight Advice to the person who made it and to a Diesel administrator.
  router.post('/freight-advice/:id/delete',express.json({limit:'2kb'}),(req,res)=>{
    const actor=req.dieselActor;
    if (req.body?.actor!==(actor.actionContext ?? actor.id)) return res.status(403).json({error:'This page was opened under another site or role. Refresh the page and try again.'});
    const doc=openSites(actor).flatMap(([site])=>store.list(site)).find(row=>row.id===req.params.id&&row.type==='E9');
    if (!doc) return res.status(404).json({error:'This debit note or freight advice is no longer there. It may already have been deleted. Refresh the list.'});
    try {
      const writer=paymentActor(actor,doc.site)??actor;
      store.removeFreightAdvice(doc.id,writer,{admin:actor.admin===true,reason:()=>deleteReason(req.body)});
      res.json({url:'/entries/type/E9'});
    } catch (e) { res.status(422).json({error:e.message}); }
  });
  // Edit and Delete of any saved record, from the small window at the top right of the record. Only the last stage of a
  // chain can be changed; the window says why when it cannot.
  const placesOf=actor=>new Set([actor.site,...openSites(actor).map(([site])=>site),...materialInSites(actor),...deliveryScheduleSites(actor)]);
  // Several ticked records of a records list deleted together, by the people named in bulk-delete.mjs.
  router.post('/bulk-delete',express.json({limit:'100kb'}),bulkDeleteRoute({db,store,placesOf}));
  for (const step of ['edit','delete']) router.post('/record/:id/'+step,express.json({limit:'2kb'}),(req,res)=>{
    const actor=req.dieselActor;
    if (req.body?.actor!==(actor.actionContext ?? actor.id)) return res.status(403).json({error:'This page was opened under another site or role. Refresh the page and try again.'});
    const where=store.whereIs(req.params.id);
    if (!where) return res.status(404).json({error:'This entry is no longer there. It may already have been deleted. Refresh the page.'});
    if (!placesOf(actor).has(where.site)) return res.status(403).json({error:'This entry is filed under '+where.site+', which your login is not working in. Choose '+where.site+' in the site and role picker first.'});
    if (['E11','E25'].includes(where.type)&&!fuelSiteOpen(actor,where.site)) return res.status(403).json({error:'You work on vehicle fuel issues of '+[actor.fuelSite].flat().join(' and ')+' only. This one is of '+where.site+'.'});
    // A Payment advice is deleted only by one who holds its Delete right; the hidden button is not the only guard.
    if (step==='delete'&&where.type==='E3'&&req.dieselRights&&!actionAllowed(req.dieselRights,partForUrl('/entries/type/E3'),'Delete')) return res.status(403).json({error:actionRefusal(partForUrl('/entries/type/E3'),'Delete')});
    const writer={...actor,site:where.site,...(actor.id===actor.site+'-'+actor.profile?{homeId:where.site+'-'+actor.profile}:{})};
    try {
      if (step==='delete') {
        store.remove(req.params.id,writer,{admin:actor.admin===true,reason:()=>deleteReason(req.body)});
        return res.json({url:'/entries/type/'+where.type,message:'Deleted.'});
      }
      const doc=store.read(req.params.id,where.site,writer);
      if (doc.type==='E4'&&doc.result?.auto) return res.status(422).json({error:'This Delivery / Diversion Schedule is made from its PO. Change where it goes with Update Route, or edit the PO.'});
      // An approved indent opens its form to edit and stays approved until it is saved again (then it goes for approval).
      if (doc.type==='E1' && doc.status==='Posted') {
        const refusal=store.editRefusal(doc.id,writer,{admin:actor.admin===true});
        if (refusal) return res.status(422).json({error:refusal});
        if (where.site!==actor.site) req.activateEntryContext?.({site:where.site,role:actor.profile});
        return res.json({url:'/entries/record/'+doc.id+'?edit=1'});
      }
      // A Vehicle fuel issue opens its form and stays posted, with its stock and voucher, until it is saved again.
      if (isFuelIssue(doc)||isChargeable(doc)) {
        const refusal=store.editRefusal(doc.id,writer,{admin:actor.admin===true});
        if (refusal) return res.status(422).json({error:refusal});
        const place=entryCreationContext({...actor,site:where.site},byId[doc.type]);
        const here=place&&place.site===actor.site&&place.role===actor.profile;
        if (!place||place.site!==where.site||(!here&&!req.activateEntryContext?.(place))) return res.status(422).json({error:'The '+byId[doc.type].name+' '+formatIndentNumber(doc.number)+' was not opened because it is edited in the Bowser operator role of '+where.site+', which your login does not have. Ask your Pulse administrator for that role.'});
        return res.json({url:'/entries/record/'+doc.id+'?edit=1'});
      }
      const accounts=adviceEditor(doc,{...actor,site:where.site});
      if (doc.type==='E3'&&actor.admin===true&&!accounts) return res.status(422).json({error:'The Payment advice '+formatIndentNumber(doc.number)+' was not opened for editing because it is edited in the Accounts Executive role of '+where.site+', which your login does not have.'});
      if (doc.status!=='Draft') store.write(doc.id,accounts??writer,{action:'Edit',rev:doc.rev,admin:actor.admin===true});
      if (doc.type==='E1') indentApproval?.withdraw?.(doc.id);
      if (doc.type==='E2') orderApproval?.withdraw?.(doc.id);
      // The OTPs sent for the advice as it was stop working, and its approvers are told it is being edited.
      if (doc.type==='E3') paymentApproval?.withdraw?.(doc.id);
      if (accounts) { if (accounts.site!==actor.site||accounts.profile!==actor.profile) req.activateEntryContext?.({site:accounts.site,role:accounts.profile}); }
      else if (where.site!==actor.site) req.activateEntryContext?.({site:where.site,role:actor.profile});
      res.json({url:'/entries/record/'+doc.id});
    }
    catch (e) { res.status(422).json({error:e.message}); }
  });
  // Close indent: the litres left on an approved indent are given up for good.
  router.post('/record/:id/close',express.json({limit:'2kb'}),(req,res)=>{
    const actor=req.dieselActor;
    if (req.body?.actor!==(actor.actionContext ?? actor.id)) return res.status(403).json({error:'This page was opened under another site or role. Refresh the page and try again.'});
    const where=store.whereIs(req.params.id);
    if (!where||where.type!=='E1') return res.status(404).json({error:'This Diesel indent is no longer there. Refresh the page.'});
    if (!placesOf(actor).has(where.site)) return res.status(403).json({error:'This indent is filed under '+where.site+', which your login is not working in. Choose '+where.site+' in the site and role picker first.'});
    try {
      carryApprovals(where.site);
      const doc=store.closeIndent(req.params.id,{...actor,site:where.site},{...closeRights(actor),reason:req.body.reason});
      res.json({url:'/entries/record/'+doc.id,message:'Closed'});
    } catch (e) { res.status(422).json({error:e.message}); }
  });
  // Update Route on a Delivery / Diversion Schedule made from a PO, by the Procurement Executive of its site.
  router.post('/record/:id/route',express.json({limit:'2kb'}),(req,res)=>{
    const actor=req.dieselActor;
    if (req.body?.actor!==(actor.actionContext ?? actor.id)) return res.status(403).json({error:'This page was opened under another site or role. Refresh the page and try again.'});
    const where=store.whereIs(req.params.id);
    if (!where||where.type!=='E4') return res.status(404).json({error:'This Delivery / Diversion Schedule is no longer there. Refresh the page.'});
    const buyer=deliveryScheduleActor(actor,where.site);
    if (!buyer) return res.status(403).json({error:'Only the Procurement Executive of '+where.site+' updates the route.'});
    const to=typeof req.body.to==='string'?req.body.to.trim():'';
    if (!entrySiteDirectory(actor).some(row=>row.name===to)) return res.status(422).json({error:'Select diversion site'});
    try { const doc=store.routeSchedule(req.params.id,{...buyer,requestedBy:actor.requestedBy,employee:actor.employee},to); res.json({url:'/entries/record/'+doc.id,message:'Route updated'}); }
    catch (e) { res.status(422).json({error:e.message}); }
  });
  // Edit and Delete, offered when a Delivery / Diversion Schedule is clicked in its records list.
  const scheduleFor=(actor,id)=>{
    const doc=[...scheduleRecords(actor),...store.list(actor.site)].find(row=>row.id===id&&row.type==='E4');
    return doc&&canRead(doc,{...actor,site:doc.site})?doc:null;
  };
  for (const step of ['edit','delete']) router.post('/delivery-schedule/:id/'+step,express.json({limit:'2kb'}),(req,res)=>{
    const actor=req.dieselActor;
    if (req.body?.actor!==(actor.actionContext ?? actor.id)) return res.status(403).json({error:'This page was opened under another site or role. Refresh the page and try again.'});
    const doc=scheduleFor(actor,req.params.id);
    if (!doc) return res.status(404).json({error:'This Delivery / Diversion Schedule is no longer there. It may already have been deleted. Refresh the list.'});
    try {
      if (step==='delete') {
        store.remove(doc.id,{...actor,site:doc.site},{admin:actor.admin===true});
        return res.json({url:'/entries/type/E4'});
      }
      // A schedule made from its PO is changed on its page with Update Route, so Edit opens that page.
      if (doc.result?.auto) {
        if (doc.site!==actor.site) req.activateEntryContext?.({site:doc.site,role:actor.profile});
        return res.json({url:'/entries/record/'+doc.id});
      }
      // A schedule is edited from the site it is filed under, in the role that makes schedules.
      const writer=deliveryScheduleActor(actor,doc.site)??{...actor,site:doc.site};
      if (doc.status==='Posted') store.write(doc.id,writer,{action:'Edit',rev:doc.rev});
      if (writer.site!==actor.site||writer.profile!==actor.profile) req.activateEntryContext?.({site:writer.site,role:writer.profile});
      res.json({url:'/entries/record/'+doc.id});
    }
    catch (e) { res.status(422).json({error:e.message}); }
  });
  router.post('/record/:id',express.json({limit:'40mb'}),async (req,res)=>{
    const actor=req.dieselActor;
    if (req.body?.actor!==(actor.actionContext ?? actor.id)) return res.status(403).json({error:'Switch back to the site and role that prepared this action.'});
    if (req.body.offlineScope!==undefined && req.body.offlineScope!==actor.offlineScope) {
      return res.status(403).json({error:'Sign in with the Pulse account that prepared this action.'});
    }
    if (req.body.type!==undefined && !allowedType(req.body.type)) return res.sendStatus(404);
    // The Treasury people only look at vouchers and other records: their three steps on a payment advice are all they save.
    if (treasuryPeople && treasuryOnly(actor) && !['Treasury approve','Return to Accounts','Confirm UTR'].includes(req.body.action)) return res.status(403).json({error:'Your login views payment advices and vouchers, and does the Treasury steps of a payment advice. It does not change other records.'});
    // A new document needs the Create right for its module in Pulse Users & employees → Diesel.
    if (req.dieselRights && req.body.type!==undefined && !store.typeOf(req.params.id)) {
      const part=partForUrl('/entries/type/'+req.body.type);
      if (part && !actionAllowed(req.dieselRights,part,'Create')) return res.status(403).json({error:actionRefusal(part,'Create')});
    }
    // Saving a changed fuel issue needs the Edit right, as opening it does.
    if (req.dieselRights && req.body.reopen===true && ['E11','E25'].includes(store.typeOf(req.params.id))) {
      const part=partForUrl('/entries/type/E11');
      if (part && !actionAllowed(req.dieselRights,part,'Edit')) return res.status(403).json({error:actionRefusal(part,'Edit')});
    }
    if (indentActions.has(req.body.action) && (store.typeOf(req.params.id)??req.body.type)==='E1') {
      const closed=indentClosed(actor,clock());
      if (closed) return res.status(422).json({error:closed});
    }
    if ((req.body.action==='Save indent'||(req.body.type==='E1'&&req.body.action==='Save draft')) && req.body.site!==actor.site) {
      return res.status(422).json({error:'Select a location before saving this indent.'});
    }
    // A purchase order sent to the listed approvers is decided by them alone, not by the review roles.
    if (['Approve','Return'].includes(req.body.action) && orderApproval?.waiting(req.params.id)) {
      return res.status(422).json({error:'This purchase order is approved or declined by the people on the purchase order approver list.'});
    }
    try {
      // Whether a fuel issue is posted or waits is decided here, never by the page.
      delete req.body.hold;
      if (['E11','E25'].includes(req.body.type) && req.body.action==='Submit') req.body.hold=!mayPostFuel(req,actor);
      let writer=actor;
      // Diesel charged to a transporter leaves a listed storage of a location this person issues diesel at.
      if (req.body.type==='E25') {
        if (req.body.action!=='Submit') throw Error('Diesel Chargeable Issue is saved directly. Press Save.');
        const location=String(req.body.data?.location??'').trim(), storage=String(req.body.data?.storage??'').trim();
        if (location&&!fuelLocations(actor).includes(location)) throw Error(location+' is not one of your locations. Select a listed location.');
        if (location&&storage&&!fuelStorages(location).some(row=>row.code===storage)) throw Error('Storage location '+storage+' is not listed for '+location+' in the Storage Location Master. Select a listed bowser or tank.');
      }
      // A Vehicle fuel issue on the Diesel Issue Register form is checked against the masters first.
      if(req.body.type==='E11' && isFuelIssueData('E11',req.body.data) && ['Submit','Save draft'].includes(req.body.action)) {
        if(!fuelForm(actor)) throw Error('Vehicle fuel issue is entered in the Bowser operator role. Open it from Workspace, New entry.');
        const fleet=await fleetOf(req,false), vehicles=fleetVehicles(fleet.equipment,fleet.drivers);
        let down=breakdownsNeedingOtp(await currentBreakdowns());
        // A vehicle under breakdown in BDMS for more than 24 hours can still be given diesel, but only with an OTP the Indent approvers get on Telegram.
        const listed=vehicles.find(v=>String(v.no).toUpperCase()===String(req.body.data?.vehicle??'').toUpperCase());
        // The OTP was asked when the supervisor made a waiting entry; posting it for the same vehicle does not ask again.
        const waitingOne=store.pendingFuel().find(doc=>doc.id===req.params.id);
        if (waitingOne&&plate(waitingOne.data.vehicle)===plate(req.body.data?.vehicle)) down=[];
        const broken=req.body.action==='Submit'?breakdownOf(req.body.data?.vehicle,down,listed?.reg??''):null;
        if (broken) {
          const otpKey=actor.id+'|'+String(req.body.data.vehicle).toUpperCase(), held=breakdownOtps.get(otpKey), typed=String(req.body.breakdownOtp??'').trim();
          if (held && held.expires>Date.now() && typed && typed===held.code) {
            breakdownOtps.delete(otpKey);
            for (let row=broken; row; row=breakdownOf(req.body.data.vehicle,down,listed?.reg??'')) down=down.filter(other=>other!==row);
            req.body.data={...req.body.data,breakdownIssue:{reference:broken.reference??'',status:broken.status??'',since:broken.since??'',otpTo:held.to,at:new Date().toISOString()}};
          } else {
            if (typed) return res.status(409).json({otpRequired:true,error:'That OTP is wrong or has expired. Enter the OTP sent on Telegram, or ask for a new one.'});
            const people=(indentApproval?.people?.()??[]).filter(person=>person.chat), bot=indentApproval?.telegram;
            if (!people.length||!bot) return res.status(422).json({error:breakdownMessage(req.body.data.vehicle,broken)+' No Indent approver has Telegram linked to receive the OTP, so it cannot be issued now.'});
            const code=String(randomInt(100000,1000000));
            breakdownOtps.set(otpKey,{code,expires:Date.now()+10*60_000,to:people.map(person=>person.name)});
            const text='🔧 OTP '+code+' to issue diesel to '+req.body.data.vehicle+', under breakdown in BDMS for more than 24 hours'+(broken.reference?' ('+broken.reference+(broken.status?', '+broken.status:'')+')':'')+'.\n'
              +'Asked by '+(actor.employee?.name??actor.requestedBy??'a Diesel user')+' at '+(req.body.data.location??actor.site)+' for '+Number(req.body.data.litres||0).toLocaleString('en-IN')+' L.\nValid 10 minutes. Share it only if this issue is allowed.';
            await Promise.all(people.map(person=>bot.send('sendMessage',{chat_id:person.chat,text}).catch(()=>null)));
            return res.status(409).json({otpRequired:true,error:req.body.data.vehicle+' is under breakdown in BDMS for more than 24 hours. An OTP was sent on Telegram to '+people.map(person=>person.name).join(', ')+'. Enter it to save.'});
          }
        }
        req.body.data=checkFuelIssue(actor,req.body.data,vehicles,down,peopleById(fleet.drivers,fleet.employees));
      }
      // A Delivery / Diversion Schedule is never made without a purchase order, not even as a draft.
      if(req.body.type==='E4' && ['Submit','Save draft'].includes(req.body.action) && !req.body.data?.po) throw Error('Choose a purchase order. A Delivery / Diversion Schedule cannot be saved without one.');
      if(req.body.type==='E4' && req.body.data?.location && req.body.data?.deliveryLocation && scheduleLocation(req.body.data.deliveryLocation)!==req.body.data.location) throw Error('Choose a delivery location under '+req.body.data.location+'.');
      if(req.body.type==='E4' && ['Submit','Save draft'].includes(req.body.action) && req.body.data?.po) {
        const rows=scheduleRecords(actor), existing=rows.find(row=>row.id===req.params.id);
        if(existing&&existing.type!=='E4') throw Error('Choose a Delivery / Diversion Schedule entry.');
        writer=deliveryScheduleSelection(actor,rows,{po:req.body.data.po,location:req.body.data.location,day:req.body.day,
          recordId:existing?.id,savedSite:existing?.site,requireSelectable:true});
        if((writer.site!==actor.site||writer.profile!==actor.profile)&&!req.activateEntryContext) throw Error('Open the Delivery / Diversion Schedule from its permitted site.');
      }
      // Material In is filed under the site of its Delivery / Diversion Schedule, and is never saved without one.
      if(req.body.type==='E18' && ['Submit','Save draft'].includes(req.body.action)) {
        if(!req.body.data?.ds) throw Error('Choose a Delivery / Diversion Schedule. Material In cannot be saved without one.');
        const rows=materialInRecords(actor), existing=rows.find(row=>row.id===req.params.id);
        if(existing&&existing.type!=='E18') throw Error('Choose a Material In entry.');
        writer=materialInSelection(actor,rows,{ds:req.body.data.ds,site:req.body.data.receivingSite,day:req.body.day,recordId:existing?.id,savedSite:existing?.site});
        if((writer.site!==actor.site||writer.profile!==actor.profile)&&!req.activateEntryContext) throw Error('Open Material In from the site of its Delivery / Diversion Schedule.');
      }
      // A new GRN is filed under the site of its purchase order, as the Material In is, whichever site the login works in.
      if(req.body.type==='E7' && ['Submit','Save draft'].includes(req.body.action) && req.body.data?.po && !store.typeOf(req.params.id)) {
        const home=store.whereIs(req.body.data.po)?.site;
        if(home&&home!==actor.site) {
          writer=materialInActor(actor,home);
          if(!writer||!placesOf(actor).has(home)) throw Error('The GRN was not saved: its purchase order is of '+home+', where your login may not receive diesel. Ask for the Site Store role at '+home+'.');
          if(!req.activateEntryContext) throw Error('Open the GRN from the site of its purchase order.');
        }
      }
      // A new or draft payment advice is filed under the site of the references chosen for its location.
      if(req.body.type==='E3' && ['Submit','Save draft'].includes(req.body.action) && req.body.data?.location) {
        const places=new Map();
        for(const [site] of openSites(actor)) for(const row of store.list(site)) places.set(row.id,row.site);
        const saved=places.get(req.params.id);
        const filed=paymentWriter(actor,{location:req.body.data.location,references:req.body.data.references,siteOf:id=>places.get(id),saved});
        // The advice shows the location of what it pays, whatever was chosen before the references were picked.
        writer=filed.writer; req.body.data.location=filed.location;
        if(saved&&saved!==writer.site) throw Error('A saved payment advice stays filed under '+saved+'. Keep at least one reference of '+saved+' on it, or start a new advice.');
        if((writer.site!==actor.site||writer.profile!==actor.profile)&&!req.activateEntryContext) throw Error('Open the payment advice from the site of its references.');
      }
      // A supplier bill is filed under the site of its GRN, worked as Accounts there.
      if(req.body.type==='E8' && ['Submit','Save draft'].includes(req.body.action) && req.body.data?.location!==undefined) {
        const places=new Map();
        for(const [site] of openSites(actor)) for(const row of store.list(site)) places.set(row.id,row.site);
        writer=supplierBillWriter(actor,{grn:req.body.data.grn,siteOf:id=>id&&places.get(id),savedSite:places.get(req.params.id)});
        if((writer.site!==actor.site||writer.profile!==actor.profile)&&!req.activateEntryContext) throw Error('Open the supplier bill from the site of its GRN.');
      }
      // A freight advice is filed under the site of its trips' GRNs, worked as Accounts there.
      if(req.body.type==='E9' && ['Submit','Save draft'].includes(req.body.action) && req.body.data?.location!==undefined) {
        const places=new Map();
        for(const [site] of openSites(actor)) for(const row of store.list(site)) places.set(row.id,row.site);
        writer=freightAdviceWriter(actor,{location:req.body.data.location,trips:req.body.data.trips,siteOf:id=>id&&places.get(id),savedSite:places.get(req.params.id),sites:paymentSites(actor)});
        if((writer.site!==actor.site||writer.profile!==actor.profile)&&!req.activateEntryContext) throw Error('Open the freight advice from the site of its trips.');
      }
      // A voucher is filed under the site chosen as its Location, worked as Accounts there.
      if(['E21','E23','E24'].includes(req.body.type) && ['Submit','Save draft'].includes(req.body.action)) {
        const places=new Map();
        for(const [site] of openSites(actor)) for(const row of store.list(site)) places.set(row.id,row.site);
        writer=voucherWriter(actor,req.body.data?.location,places.get(req.params.id),req.body.type==='E23'?'debit note':'voucher');
        if((writer.site!==actor.site||writer.profile!==actor.profile)&&!req.activateEntryContext) throw Error('Open the '+(req.body.type==='E23'?'debit note':'voucher')+' from the site of its Location.');
      }
      // The Treasury approval, the payment and a return are recorded at the advice's own site, whichever site the person works in.
      const release=treasuryPeople && ['Treasury approve','Return to Accounts','Confirm UTR'].includes(req.body.action);
      if (release) {
        const home=store.whereIs(req.params.id)?.site;
        if (home) writer={...actor,site:home};
      }
      // The vendor bank details Treasury pays to are kept on the advice, from the Account Master, never from the page.
      delete req.body.bankDetails;
      if(req.body.action==='Confirm UTR'){ const current=store.list(writer.site).find(row=>row.id===req.params.id); const party=current?.result?.supplier??current?.data?.party;
        if(party&&actor.accountBanks?.[party]) req.body.bankDetails=actor.accountBanks[party]; }
      const doc=store.write(req.params.id,writer,req.body);
      if(!release&&['E3','E4','E7','E8','E9','E18','E21','E23','E24'].includes(doc.type)&&(writer.site!==actor.site||writer.profile!==actor.profile)) req.activateEntryContext({site:writer.site,role:writer.profile});
      // A saved indent goes to its approvers on Telegram. Delivery never holds up or fails the save.
      if (req.body.action==='Save indent' && doc.type==='E1') { if (req.body.reopen===true) await indentApproval?.withdraw?.(doc.id); indentApproval?.requested(doc); }
      // A saved purchase order goes to its own approvers with its PDF. Taking it back to edit withdraws the request.
      if (doc.type==='E2' && req.body.action==='Submit' && doc.status==='Awaiting approval') orderApproval?.requested(doc,store.list(doc.site));
      if (doc.type==='E2' && req.body.action==='Edit') orderApproval?.withdraw(doc.id);
      // A saved Payment Advice, or an Inter Unit Transfer request, goes to its approvers on Telegram with their OTPs.
      if (doc.type==='E3' && req.body.action==='Submit' && doc.status==='Awaiting approval') paymentApproval?.requested(doc,store.list(doc.site));
      // A GRN goes to the GRN approvers on Telegram with their OTPs.
      if (doc.type==='E7' && req.body.action==='Submit' && doc.status==='Awaiting approval') grnApproval?.requested(doc,store.list(doc.site));
      // A paid advice is told to the Telegram groups of its location, with the advice as a PDF.
      if (doc.type==='E3' && req.body.action==='Confirm UTR' && doc.status==='Posted') otpApprovals.paid?.paid(doc);
      // An advice that now waits for a Treasury step is told to the people of that step on Telegram, once.
      if (doc.type==='E3') otpApprovals.paid?.waiting?.(doc);
      if (doc.type==='E19' && req.body.action==='Submit' && doc.status==='Requested' && (transferApprovers?.people?.(doc.data?.toSite)?.length)) transferOtp?.requested(doc,store.list(doc.site));
      res.json({url:'/entries/record/'+doc.id,status:doc.status,number:formatIndentNumber(doc.number),
        ...(doc.type==='E11'&&isFuelIssueData('E11',doc.data)?{entry:shiftRow(doc)}:{})});
    }
    catch (e) { res.status(422).json({error:e.message}); }
  });
  // The entry store, for features outside the router that read the records (the Telegram summaries).
  router.store=store;
  return router;
}
