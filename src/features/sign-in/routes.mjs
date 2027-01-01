import { laterWrites } from '../../data/quick-reads.mjs';
import { createActivityStore } from '../activity-log/activity-store.mjs';
import { registerRequestLog } from '../activity-log/request-log.mjs';
import { createIdleWatch } from './idle-sign-out.mjs';
import { createHrEmployees, notListed } from '../hr-employees/hr-employees.mjs';
import { registerHrEmployeeMaster } from '../hr-employees/hr-employee-master-routes.mjs';
import { setBreakdownReader } from '../entries/vehicle-breakdowns.mjs';
import { fileURLToPath } from 'node:url';
import { taxMasterRecords } from '../entries/diesel-rates.mjs';
import { companyRecords } from '../company-records/company-records.mjs';
import { createPulseClient, isProof, newProof, sameProof } from './pulse-client.mjs';
import { createSessionValidation } from './session-validation.mjs';
import { createSessionMemory } from './session-memory.mjs';
import { loginPage, signInPage, signedOutPage } from './page.mjs';
import { registerItemSubmissions } from '../masters/item-submission-routes.mjs';
import { registerHostedReview } from '../entries/hosted-review.mjs';
import { entryAssignments } from '../entries/entry-access.mjs';
import { recordMasters } from '../masters/records-fields.mjs';
import { createApprovalDelivery } from '../entries/approval-delivery.mjs';
import { registerIndentApproval } from '../indent-approval/approval-routes.mjs';
import { registerTransferApprovers } from '../indent-approval/transfer-approvers.mjs';
import { orderKind, paymentKind, grnKind } from '../indent-approval/approval-kinds.mjs';
import { phoneKey } from '../indent-approval/approval-store.mjs';
import { registerSummaryBot } from '../diesel-summary/summary-bot.mjs';
import { registerPaymentGroups } from '../payment-advice/payment-groups.mjs';
import { telegramApprovalPath } from '../entries/remote-approval.mjs';
import { approvedLocationDirectory } from '../masters/records.mjs';
import { registerEntrySetup } from '../entries/entry-setup.mjs';
import { registerHostedMasters, masterWorkspacePath } from '../masters/hosted-masters.mjs';
import { masterAssignments } from '../masters/master-access.mjs';
import { registerPulseMasters } from '../pulse-masters/pulse-master-routes.mjs';
import { createPulseCostCentres } from '../cost-centres/pulse-cost-centres.mjs';
import { registerMasterInsights } from '../master-insights/insights-routes.mjs';
import { createItemDirectory } from '../masters/item-directory.mjs';
import { registerItemDirectoryRoutes } from '../masters/item-directory-routes.mjs';
import { pulseProject } from '../masters/pulse-projects.mjs';
import { DatabaseSync } from 'node:sqlite';
import { fullAccessLogins } from './full-access.mjs';
import { treasuryListed } from '../payment-advice/treasury-people.mjs';
import { siteContextCookies } from '../entries/site-selection.mjs';
import { assetFileOptions } from '../page-delivery/response-delivery.mjs';
import {installDieselMenuAccess,hasDieselPolicy,dieselLanding} from '../application-access/menu-policy.mjs';

const stylesDirectory = fileURLToPath(new URL('./', import.meta.url));
const unavailable = 'Pulse sign-in is temporarily unavailable. Please try again.';
const expired = 'Your sign-in expired. Please sign in again.';
function readCookie(request, name) {
  const value = (request.get('cookie') || '').split(';')
    .map(entry => entry.trim()).find(entry => entry.startsWith(`${name}=`))?.slice(name.length + 1) || '';
  try { return decodeURIComponent(value); } catch { return ''; }
}

export function registerSignIn(app, { env, fetcher, itemSubmissions, entryReviewDirectory, siteMasterDb, sharedMasterDb, pulseMasterClock }) {
  const production = Boolean(env.WEBSITE_SITE_NAME);
  const accessMode = production ? 'pulse' : (env.DIESEL_ACCESS_MODE ?? 'guest');
  app.get('/sign-in.css', (_request, response) => response.sendFile('sign-in.css', { ...assetFileOptions, root: stylesDirectory }));
  if (accessMode === 'guest') {
    app.get('/login', (_request, response) => response.type('html').send(loginPage({ guest: true })));
    app.get('/', (request, response) => response.type('html').send(signInPage({ guest: true, master: request.query.master })));
    app.get('/api/sign-in/start', (_request, response) => response.redirect(303, '/'));
    return;
  }
  if (accessMode !== 'pulse') throw new Error('DIESEL_ACCESS_MODE must be guest or pulse.');

  // The administrators: the logins the app setting lists, and the Pulse usernames the owner gave full access to.
  const allowedLogins = new Set([...(env.DIESEL_ALLOWED_PULSE_LOGINS ?? '').split(','), ...fullAccessLogins]
    .map(login => login.trim().toLowerCase()).filter(Boolean));
  // Every signed-in Pulse user may open Diesel. DIESEL_PULSE_ACCESS=listed limits it to the listed logins and assigned roles again.
  const everyPulseUser = env.DIESEL_PULSE_ACCESS !== 'listed';
  // A Pulse user with a Diesel site role or Entry assignment keeps exactly that; everyone else gets the listed-login access.
  const allowed = profile => typeof profile?.login === 'string' && Boolean(profile.login.trim())
    && (allowedLogins.has(profile.login.trim().toLowerCase())
      || (everyPulseUser && !masterAllowed(profile) && !entryAllowed(profile)));
  const masterAllowed = profile => Boolean(sharedMasterDb && masterAssignments(profile).length);
  const canOpenMasters = profile => allowed(profile) || masterAllowed(profile);
  const entryMode = production ? 'site-stock' : (env.DIESEL_ENTRY_ACCESS_MODE ?? 'personal-review');
  if (!['personal-review', 'assigned-pilot','site-stock'].includes(entryMode)) {
    throw new Error('DIESEL_ENTRY_ACCESS_MODE must be personal-review, assigned-pilot or site-stock.');
  }
  const hostedEntries = production || Boolean(entryReviewDirectory);
  const siteStock = entryMode === 'site-stock' && Boolean(entryReviewDirectory && siteMasterDb);
  const assigned = entryMode === 'assigned-pilot' || siteStock;
  const entryAllowed = profile => Boolean(entryReviewDirectory && assigned
    && entryAssignments(profile,siteStock,siteStock ? approvedLocationDirectory(siteMasterDb) : []).length);
  // The site-stock workspace already admits master users to the shared trial
  // when they have no Entry assignment. Its Dashboard is their home as well.
  const dashboardAllowed = profile => Boolean(entryReviewDirectory && (entryAllowed(profile)
    || (siteStock && canOpenMasters(profile)) || (!assigned && allowed(profile))));
  const denied = 'This Pulse account does not have access to Diesel.';
  const publicUrl = new URL(env.DIESEL_PUBLIC_ORIGIN || 'http://localhost:3000');
  const secure = publicUrl.protocol === 'https:';
  if (!secure && !['localhost', '127.0.0.1'].includes(publicUrl.hostname)) {
    throw new Error('DIESEL_PUBLIC_ORIGIN must use HTTPS.');
  }
  const options = { httpOnly: true, secure, sameSite: 'lax', path: '/' };
  const prefix = secure ? '__Host-' : '';
  const stateCookie = `${prefix}diesel_state`;
  const sessionCookie = `${prefix}diesel_session`;
  const configured = isProof(env.DIESEL_SSO_CLIENT_SECRET);
  // The tab that signed in. The page's guard (theme/assets/tab-guard.js) reads these two, so they are not HttpOnly:
  // the first names the sign-in, the second lets the tab that just signed in take it as its own, once.
  const tabCookie = `${prefix}diesel_tab`, tabOptions = { secure, sameSite: 'lax', path: '/' };
  const markTab = response => { const key = newProof(); response.cookie(tabCookie, key, tabOptions); response.cookie(tabCookie + '_new', key, { ...tabOptions, maxAge: 60_000 }); };
  const clearTab = response => { response.clearCookie(tabCookie, tabOptions); response.clearCookie(tabCookie + '_new', tabOptions); };
  const pulseOrigin = new URL(env.PULSE_ORIGIN || 'https://pulse.cmll.in');
  // Pulse uses login=1 to show sign-in even with a saved session.
  const pulseLogin = new URL('/?login=1', pulseOrigin);
  app.get('/login', (_request, response) => response.redirect(303, pulseLogin.href));
  const pulse = createPulseClient({
    origin: pulseOrigin,
    secret: env.DIESEL_SSO_CLIENT_SECRET,
    fetcher,
  });
  // Vehicles under breakdown in BDMS, read with the shared secret for the Vehicle Fuel Issue.
  setBreakdownReader(async () => (await pulse.request('breakdowns', {}, 8000))?.breakdowns ?? null);
  const later = production && (sharedMasterDb ?? siteMasterDb) ? laterWrites(sharedMasterDb ?? siteMasterDb) : undefined;
  app.locals.flushLater = () => later?.flush();
  const sessions = createSessionValidation({ validate: grant => pulse.request('validate', { grant }), memory: createSessionMemory(sharedMasterDb ?? siteMasterDb, { later }),
    // DIESEL_PAGE_CHECKS=every makes every page wait for Pulse again.
    ...(env.DIESEL_PAGE_CHECKS === 'every' ? { fresh: 0, recent: 0 } : {}) });
  const page = (response, status, data = {}) => response.status(status).type('html').send(signInPage(data));
  const route = handler => async (request, response) => {
    try {
      await handler(request, response);
    } catch {
      page(response, 503, { message: unavailable });
    }
  };

  function startSignIn(response, destination) {
    if (!configured) return page(response, 503, { message: unavailable });
    const state = newProof();
    const verifier = newProof();
    response.cookie(stateCookie, [state,verifier,destination].filter(Boolean).join('.'), { ...options, maxAge: 600_000 });
    response.redirect(303, pulse.authorizationUrl(state, verifier));
  }

  // Idle and new-tab locks require a fresh Diesel login. Only the explicit
  // sign-out button should also close MIS and other Caliber One applications.
  const idle = createIdleWatch({ db: sharedMasterDb ?? siteMasterDb, later, ...(env.DIESEL_IDLE_MINUTES !== undefined ? { limit: Number(env.DIESEL_IDLE_MINUTES) * 60_000 } : {}) });
  // Who the two locks are for (owner, 1 January 2027): Vinod Jaiswal, Himanshu Domkundwar and Suraj Moon, and nobody else.
  const guarded = profile => treasuryListed(profile);
  const background = new Set(['/entries/pending.json']);
  const seenRequests = new WeakMap();
  const endedInPulse = new Set();
  async function endSignIn(grant) {
    idle.end(grant); sessions.forget(grant);
    if (endedInPulse.has(grant)) return true;
    try {
      // Older Pulse versions default to requiring a new login everywhere.
      // The updated issuer scopes an automatic lock to Diesel.
      if (!await pulse.request('revoke', { grant, automatic: true, signOut: true })) return false;
      if (endedInPulse.size >= 4096) endedInPulse.delete(endedInPulse.values().next().value);
      endedInPulse.add(grant);
      return true;
    } catch { return false; }
  }
  function verifySession(request) {
    const grant = readCookie(request, sessionCookie);
    if (!configured) return null;
    if (!isProof(grant)) return sessions.verify(request, grant);
    if (seenRequests.has(request)) return seenRequests.get(request);
    const lock = async () => {
      if (!await endSignIn(grant)) throw new Error('Could not confirm the Diesel lock. Please retry.');
      return null;
    };
    const late = idle.expired(grant);
    const result = idle.ended(grant) ? lock() : Promise.resolve(sessions.verify(request, grant)).then(verified => late && guarded(verified?.profile) ? lock() : verified);
    seenRequests.set(request, result);
    if (!idle.ended(grant)) result.then(verified => {
      if (!verified?.profile?.login) return;
      if (!background.has(String(request.originalUrl ?? request.url ?? '').split('?')[0])) idle.touch(grant);
      // A sign-in from before the tab mark existed gets one on its next page.
      const response = request.res;
      if (response && !response.headersSent && request.method === 'GET' && request.get?.('sec-fetch-dest') === 'document') {
        const marked = isProof(readCookie(request, tabCookie));
        // Without the mark the page's guard does nothing, so anyone else's old mark is taken off.
        if (guarded(verified.profile)) { if (!marked) markTab(response); } else if (marked) clearTab(response);
      }
    }).catch(() => { /* The caller reports it. */ });
    return result;
  }
  // The page tells of use about once a minute while the person types, clicks or scrolls. Pulse is not asked.
  app.post('/api/sign-in/active', (request, response) => {
    const grant = readCookie(request, sessionCookie);
    if (isProof(grant) && idle.known(grant) && !idle.expired(grant)) idle.touch(grant);
    response.sendStatus(204);
  });
  // The page's guard ends the sign-in: a link opened in a new tab, or no use for the idle limit. The site and role last
  // chosen are kept, so the page asked for opens again after signing in.
  app.post('/api/sign-in/end', async (request, response) => {
    if (request.get('origin') !== publicUrl.origin) return response.sendStatus(403);
    const grant = readCookie(request, sessionCookie);
    let who = null; try { who = (await verifySession(request))?.profile ?? null; } catch { /* The sign-in is ended below. */ }
    // A page opened before the locks were limited still asks: only the mark goes, and the person carries on.
    if (who && !guarded(who)) { clearTab(response); return response.sendStatus(204); }
    if (configured && isProof(grant) && !await endSignIn(grant)) return response.sendStatus(503);
    logSignIn(who, 'Signed out by Diesel (no use, or a new tab)');
    response.clearCookie(sessionCookie, options); clearTab(response);
    response.sendStatus(204);
  });
  // What people do is written to the Activity Log: see features/activity-log.
  const activity = sharedMasterDb ? createActivityStore(sharedMasterDb, production ? { every: 15_000 } : {}) : null;
  if (activity) {
    registerRequestLog(app, { db: sharedMasterDb, activity, verifySession, origin: publicUrl.origin });
    app.locals.activity = activity;
    if (itemSubmissions) itemSubmissions = activity.watchMasters(itemSubmissions);
  }
  const logSignIn = (profile, action) => { try { if (activity && profile?.login) activity.add({ person: profile.name || profile.login, login: profile.login, section: 'Sign-in', action }); } catch (error) { console.error('A sign-in was not logged:', error); } };
  const whoIs = async request => { try { return activity ? (await verifySession(request))?.profile : null; } catch { return null; } };
  installDieselMenuAccess(app, {verifySession});

  let pulseMasterCopies, pulseMasterAccess;
  // HR's people, found by employee ID on the Vehicle fuel issue and listed in the Driver Master when they drive.
  const hrEmployees = createHrEmployees({ db: sharedMasterDb, key: env.DIESEL_HR_SYNC_KEY, fetcher, ...(pulseMasterClock ? { now: pulseMasterClock } : {}) });
  app.locals.masterHealth = () => ({ pulseMasters: pulseMasterCopies?.health(), hrEmployees: hrEmployees.state() });
  const costCentres = createPulseCostCentres({
    getAccess: request => pulseMasterAccess?.(request),
    readEquipment: access => pulseMasterCopies.read('equipment', access),
  });
  const itemDirectory = createItemDirectory({db:sharedMasterDb,submissions:itemSubmissions});
  const hostedMasters = sharedMasterDb && registerHostedMasters(app,{db:sharedMasterDb,publicOrigin:publicUrl.origin,startSignIn,itemDirectory,costCentres,
    hasSubmissions:profile=>Boolean(itemSubmissions && allowed(profile)),
    async getProfile(request) { return (await verifySession(request))?.profile ?? null; },
  });

  if (itemSubmissions || sharedMasterDb) registerItemDirectoryRoutes(app,{directory:itemDirectory,startSignIn,
    async getActor(request) {
      const profile = (await verifySession(request))?.profile;
      return canOpenMasters(profile) ? {id:profile.login.trim().toLowerCase(),name:profile.name || profile.login} : null;
    },
  });

  if (itemSubmissions || hostedMasters) {
    // Pulse's own masters, read-only. A listed login sees every site; a site role sees its site.
    pulseMasterCopies = registerPulseMasters(app, {
      hr: hrEmployees,
      db: sharedMasterDb ?? new DatabaseSync(':memory:'), publicOrigin: publicUrl.origin, startSignIn,
      fetchMasters: grant => pulse.masters(grant), now: pulseMasterClock,
      getAccess: pulseMasterAccess = async request => {
        const profile = (await verifySession(request))?.profile;
        if (!canOpenMasters(profile)) return null;
        const actor = hostedMasters?.actor(profile, request);
        const listed = Boolean(itemSubmissions && allowed(profile));
        const sites = listed || !actor ? [] : [actor.site, actor.project?.name, pulseProject(sharedMasterDb, actor.site)?.name];
        return { grant: readCookie(request, sessionCookie), actor: { id: profile.login, name: profile.name || profile.login }, sites,
          masterDataPath: actor ? masterWorkspacePath + '/master-data' : '/master-data' };
      },
    });
  }

  // HR's own employee list, read only, beside the Employee Master that Pulse sends.
  const hrEmployeeMaster = pulseMasterAccess && registerHrEmployeeMaster(app, { hr: hrEmployees, getAccess: pulseMasterAccess, startSignIn });

  // Rate Master approval, set up with the approver lists below; a saved rate goes to it.
  if (itemSubmissions) {
    let insights;
    const submissions = registerItemSubmissions(app, {
      store: itemSubmissions, publicOrigin: publicUrl.origin, itemDirectory, costCentres,
      // With Diesel open to every Pulse user, the listed logins are its administrators: they manage the approver
      // lists and may edit or delete any master record. With access limited to the list, the list only lets people in.
      isAdmin: profile => everyPulseUser && typeof profile?.login === 'string' && allowedLogins.has(profile.login.trim().toLowerCase()), homeOverview: request => insights?.homeOverview(request),
      // Location Master names, for fields that search it.
      locationNames: () => [...new Set(pulseMasterCopies?.stored('site').map(record => record.name).filter(Boolean) ?? [])].sort((first, second) => first.localeCompare(second)),
      async getProfile(request) {
        const result = await verifySession(request);
        return allowed(result?.profile) ? result.profile : null;
      },
    });
    // Counts, the site checklist and data checks over the Pulse masters and a person's visible records.
    insights = registerMasterInsights(app, { startSignIn, readPulse: pulseMasterCopies.readRecent, listRecords: submissions.listRecords, db: sharedMasterDb,
      otherCards: async access => [await hrEmployeeMaster.card(access)],
      async getAccess(request) {
        const access = await pulseMasterAccess(request);
        return access && access.masterDataPath === '/master-data' ? access : null;
      },
    });
  }

  if (hostedEntries && entryMode === 'site-stock' && !siteStock) {
    registerEntrySetup(app,{publicOrigin:publicUrl.origin,startSignIn,
      async getProfile(request) {
        const result = await verifySession(request);
        return canOpenMasters(result?.profile) ? result.profile : null;
      },
    });
  } else if (entryReviewDirectory) {
    const delivery = siteStock && configured && createApprovalDelivery(env, publicUrl.origin, fetcher);
    // Saved indents go to the people an administrator lists, on the Diesel indent Telegram bot.
    const indentApproval = sharedMasterDb ? registerIndentApproval(app, { db: sharedMasterDb, env, fetcher, publicOrigin: publicUrl.origin, startSignIn,
      async getProfile(request) { return (await verifySession(request))?.profile ?? null; },
      isAdmin: profile => typeof profile?.login === 'string' && allowedLogins.has(profile.login.trim().toLowerCase()),
    }) : undefined;
    // Saved purchase orders go to their own list of approvers, on a separate Telegram bot, with an OTP for each approver.
    // Payment advices and GRNs go to their own lists, each on its own bot once its token is set, else on this one.
    let paymentApproval, grnApproval, transferOtp, transferApprovers, paymentGroups;
    const signedIn = { env, fetcher, publicOrigin: publicUrl.origin, startSignIn,
      async getProfile(request) { return (await verifySession(request))?.profile ?? null; },
      isAdmin: profile => typeof profile?.login === 'string' && allowedLogins.has(profile.login.trim().toLowerCase()) };
    const orderApproval = sharedMasterDb ? registerIndentApproval(app, { db: sharedMasterDb, ...signedIn, alsoOnBot: () => [paymentGroups, paymentApproval, grnApproval, transferOtp].filter(Boolean) }, {
      ...orderKind, alsoListed: phone => [!paymentApproval?.ownBot && paymentApproval?.listed(phone) && 'Payment advices', !grnApproval?.ownBot && grnApproval?.listed(phone) && 'GRNs', paymentGroups?.listed(phone) && 'Payment advice notices'].filter(Boolean) }) : undefined;
    paymentApproval = sharedMasterDb ? registerIndentApproval(app, { db: sharedMasterDb, ...signedIn }, paymentKind) : undefined;
    // A GRN waits for an OTP from anyone on the GRN approver list before it goes into stock.
    grnApproval = sharedMasterDb ? registerIndentApproval(app, { db: sharedMasterDb, ...signedIn }, grnKind) : undefined;
    // Inter Unit Transfer requests are approved by the people an administrator lists for the site that gives the diesel.
    transferApprovers = sharedMasterDb ? registerTransferApprovers(app, { db: sharedMasterDb, publicOrigin: publicUrl.origin, startSignIn,
      getProfile: signedIn.getProfile, isAdmin: signedIn.isAdmin, contactChat: phone => orderApproval?.contactChat(phone), botName: () => orderApproval?.status().bot.username ?? '' }) : undefined;
    // Inter Unit Transfer requests are no longer approved by OTP: the listed approvers use Approve & Dispatch in Diesel.
    // Telegram groups told when a payment advice is paid, on the PO bot.
    paymentGroups = sharedMasterDb ? registerPaymentGroups(app, { db: sharedMasterDb, publicOrigin: publicUrl.origin, startSignIn, getProfile: signedIn.getProfile, isAdmin: signedIn.isAdmin,
      telegram: () => orderApproval?.telegram, contactChat: phone => orderApproval?.contactChat(phone) }) : undefined;
    const otpApprovals = { payment: paymentApproval, grn: grnApproval, transfer: transferOtp, paid: paymentGroups };
    const hosted = registerHostedReview(app,{activity,directory:entryReviewDirectory,publicOrigin:publicUrl.origin,assigned,indentApproval,orderApproval,transferApprovers,otpApprovals,
      isAdmin: profile => typeof profile?.login === 'string' && allowedLogins.has(profile.login.trim().toLowerCase()),
      siteMasterDb:siteStock ? siteMasterDb : undefined,startSignIn,
      // A saved rate is used by the purchase order at once; the Rate Master has no approval.
      readDieselRates:itemSubmissions?profile=>itemSubmissions.list({id:profile.login.trim().toLowerCase()},'diesel-rate-master',{search:'',offset:0}):undefined,
      readSupplierDepots:itemSubmissions?profile=>itemSubmissions.list({id:profile.login.trim().toLowerCase()},'supplier-depot-master',{search:'',offset:0}):undefined,
      // The forms offer what people save in the masters, so each saved record is read with the deleted ones that hide a built-in record.
      readSavedMaster:itemSubmissions?(profile,slug)=>itemSubmissions.list({id:profile.login.trim().toLowerCase()},slug,{search:'',offset:0,includeDeleted:true}):undefined,
      readAccounts:itemSubmissions?profile=>itemSubmissions.list({id:profile.login.trim().toLowerCase()},'account-master',{search:'',offset:0}):undefined,
      readTaxRules:itemSubmissions?async profile=>taxMasterRecords(await itemSubmissions.list({id:profile.login.trim().toLowerCase()},'tax-master-tds',{search:'',offset:0}),companyRecords('tax-master-tds')):undefined,
      readEmployees:pulseMasterCopies?async request=>(await pulseMasterCopies.held('employee',{
        grant:readCookie(request,sessionCookie),sites:[],
      })).records:undefined,
      // The Equipment and Driver Masters for the Vehicle fuel issue. A page reads a recent copy; a save reads the copy Diesel holds.
      readFleet:pulseMasterCopies?async (request,recent)=>{
        const copy=async slug=>{
          if (recent) { try { return (await pulseMasterCopies.held(slug,{grant:readCookie(request,sessionCookie),sites:[]})).records; } catch { /* The copy held below. */ } }
          try { return pulseMasterCopies.stored(slug); } catch { return []; }
        };
        const [equipment,drivers]=await Promise.all([copy('equipment'),copy('driver')]);
        // An employee ID that is not in the Driver Master is looked up in the Employee Master held here.
        let employees=[]; try { employees=pulseMasterCopies.stored('employee'); } catch { /* The Driver Master alone is used. */ }
        await hrEmployees.ensure();
        employees=[...employees,...notListed(hrEmployees.people(),drivers,employees)];
        return {equipment,drivers,employees};
      }:undefined,
      approvalOptions:delivery ? { delivery, secret: env.DIESEL_SSO_CLIENT_SECRET } : undefined,
      async getProfile(request) {
        const result = await verifySession(request);
        if (assigned && typeof result?.profile?.login === 'string') {
          return { ...result.profile, dieselMastersAllowed: canOpenMasters(result.profile) };
        }
        return allowed(result?.profile) ? result.profile : null;
      },
    });
    // The nightly backup, and the administrators told on the PO bot when it fails.
    app.locals.backupSources = () => hosted?.databases?.() ?? [];
    app.locals.tellAdministrators = async text => {
      const phones = new Set(sharedMasterDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%approvers'").all().flatMap(({ name }) => sharedMasterDb.prepare('SELECT phone,pulse_login FROM ' + name).all())
        .filter(row => row.phone && allowedLogins.has(String(row.pulse_login ?? '').toLowerCase())).map(row => row.phone));
      const chats = new Set([...phones].map(phone => orderApproval?.contactChat(phone)).filter(Boolean));
      for (const chat of chats) await orderApproval.telegram?.send('sendMessage', { chat_id: chat, text }).catch(() => {});
      return chats.size;
    };
    // Daily, weekly, 15-day and monthly summaries on Telegram, from the live records, for the people an administrator lists.
    if (sharedMasterDb) registerSummaryBot(app, { db: sharedMasterDb, env, fetcher, publicOrigin: publicUrl.origin, startSignIn,
      getProfile: signedIn.getProfile, isAdmin: signedIn.isAdmin, liveStore: () => hosted?.liveStore?.() ?? null });
  }

  app.get('/', route(async (request, response) => {
    const grant = readCookie(request, sessionCookie);
    if (!isProof(grant)) return startSignIn(response);
    const result = await verifySession(request);
    if (hasDieselPolicy(result?.profile) && !request.query.master) {
      const destination = dieselLanding(result.profile);
      return destination ? response.redirect(303, destination) : page(response, 403, {message:'No Diesel menus are enabled for this account. Ask your Pulse administrator to select menus in Users & employees → Diesel.'});
    }
    if (canOpenMasters(result?.profile)) {
      const actor = hostedMasters?.actor(result.profile,request);
      if ((actor || itemSubmissions) && recordMasters.includes(request.query.master)) {
        const path = (actor ? masterWorkspacePath : '') + '/records?master=' + request.query.master;
        return response.redirect(303, path + (!actor || actor.canEditMasters ? '&new=1' : ''));
      }
      // Diesel opens on the Dashboard. Master Data is one click away in the menu.
      if (!request.query.master && dashboardAllowed(result.profile)) return response.redirect(303, '/entries/dashboard');
      // Without Entry, the masters are listed as cards on the Master Data page, so the bare home opens that page.
      if (!request.query.master && (itemSubmissions || actor)) return response.redirect(303, actor ? masterWorkspacePath + '/master-data' : '/master-data');
      return page(response, 200, {
        profile: result.profile, master: request.query.master, masterDataEnabled: Boolean(itemSubmissions || actor),
        masterDataPath:actor ? masterWorkspacePath + '/master-data' : undefined,
      });
    }
    if (entryAllowed(result?.profile)) return response.redirect(303, '/entries/dashboard');
    if (result?.profile?.login) {
      response.clearCookie(sessionCookie, options);
      return page(response, 403, { message: denied });
    }
    response.clearCookie(sessionCookie, options);
    return startSignIn(response);
  }));

  app.get('/api/sign-in/start', route((_request, response) => startSignIn(response)));

  app.get('/api/sign-in/callback', route(async (request, response) => {
    if (!configured) return page(response, 503, { message: unavailable });
    const { code, state } = request.query;
    const [expectedState, verifier, destination] = readCookie(request, stateCookie).split('.');
    if (!isProof(code) || !isProof(verifier) || !sameProof(state, expectedState)) {
      return page(response, 400, { message: 'This sign-in request did not match your browser. Try again.' });
    }
    response.clearCookie(stateCookie, options);
    const result = await pulse.request('exchange', { code, state, verifier });
    if (!isProof(result?.grant)) return page(response, 401, { message: expired });
    const verified = await pulse.request('validate', { grant: result.grant });
    if (!canOpenMasters(verified?.profile) && !entryAllowed(verified?.profile)) {
      response.clearCookie(sessionCookie, options);
      await pulse.request('revoke', { grant: result.grant });
      return page(response, 403, { message: denied });
    }
    response.cookie(sessionCookie, result.grant, options); if (guarded(verified.profile)) markTab(response); else clearTab(response);
    sessions.remember(result.grant, verified); idle.touch(result.grant); logSignIn(verified.profile, 'Signed in');
    // A fresh plain sign-in starts with no remembered site. Explicit workflow
    // destinations keep their existing context so deep links still reopen.
    if(!destination)for(const cookie of siteContextCookies(secure))response.clearCookie(cookie,options);
    if (hasDieselPolicy(verified.profile)) {
      const landing = dieselLanding(verified.profile);
      return landing ? response.redirect(303, landing) : page(response, 403, {message:'No Diesel menus are enabled for this account. Ask your Pulse administrator to select menus in Users & employees → Diesel.'});
    }
    if (destination===masterWorkspacePath && masterAllowed(verified?.profile)) return response.redirect(303, masterWorkspacePath);
    if (hostedEntries && (destination==='/entries/opening-stock' || destination==='opening-stock')) {
      return response.redirect(303,'/entries/opening-stock');
    }
    if (entryAllowed(verified?.profile) && telegramApprovalPath(destination)) return response.redirect(303, destination);
    // A plain sign-in opens the Dashboard for both assigned and shared-workspace users.
    response.redirect(303, dashboardAllowed(verified?.profile) ? '/entries/dashboard' : '/');
  }));

  app.post('/api/sign-out', route(async (request, response) => {
    if (request.get('origin') !== publicUrl.origin) return response.sendStatus(403);
    const grant = readCookie(request, sessionCookie);
    logSignIn(await whoIs(request), 'Signed out');
    sessions.forget(grant);
    // signOut: the person pressed Sign out here, which signs out of Pulse, MIS and HR Pulse too
    // (owner, 28 Nov 2026). The revoke after a refused sign-in above does not carry it.
    if (configured && isProof(grant)) await pulse.request('revoke', { grant, signOut: true });
    response.clearCookie(sessionCookie, options); clearTab(response);
    for(const cookie of siteContextCookies(secure))response.clearCookie(cookie,options);
    response.type('html').send(signedOutPage(pulseOrigin.origin + '/'));
  }));
}
