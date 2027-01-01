import express from 'express';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import manifest from '../package.json' with { type: 'json' };
import { openItemSubmissions } from './features/masters/item-submissions.mjs';
import { registerItemFileAssets } from './features/masters/item-file-assets.mjs';
import { registerSignIn } from './features/sign-in/routes.mjs';
import { openHostedMasterDatabase } from './features/masters/hosted-master-storage.mjs';
import { masterFile, repairReport, scheduleMasterRepair } from './features/masters/master-file-repair.mjs';
import { approvedLocationDirectory } from './features/masters/records.mjs';
import { registerResponseCompression, staticAssets } from './features/page-delivery/response-delivery.mjs';
import { entryAssets } from './features/entries/entry-assets.mjs';
import { registerUpdateNotice } from './features/update-notice/update-notice.mjs';
import { registerAppInstall } from './features/app-install/app-install.mjs';
import { startNightlyBackup } from './features/activity-log/nightly-backup.mjs';
import { registerOneTab } from './features/caliber-one/one-tab.mjs';

export function createApp({ env = process.env, fetcher = fetch, itemSubmissions, entryReviewDirectory,
  siteMasterDb = undefined, sharedMasterDb, pulseMasterClock } = {}) {
  const masterSource = env.DIESEL_SITE_MASTER_DB ? siteMasterDb : siteMasterDb ?? sharedMasterDb;
  const app = express();
  app.disable('x-powered-by');
  registerResponseCompression(app);
  app.use((_request, response, next) => {
    response.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self'; frame-src 'self' blob:; img-src 'self' blob:; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://pulse.cmll.in",
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  });
  app.get('/healthz', (request, response) => {
    if (!app.locals.fuelIssueCleanup) try { app.locals.openLiveEntries?.(request.socket.server); } catch (error) { console.error('The live entries could not be opened by the health check:', error); }
    response.json({ status: 'ok', commit: manifest.releaseCommit ?? null,
      ...(itemSubmissions || sharedMasterDb ? { itemMaster: 'ready', masters: 'ready' } : {}),
      ...(sharedMasterDb ? { sharedMasters: 'ready' } : {}),
      ...(env.WEBSITE_SITE_NAME || entryReviewDirectory ? {
        openingStock: (env.WEBSITE_SITE_NAME || env.DIESEL_ENTRY_ACCESS_MODE==='site-stock')
          && entryReviewDirectory && masterSource && approvedLocationDirectory(masterSource).length ? 'ready' : 'setup',
        // Names the missing step without exposing any record.
        entrySetup: !entryReviewDirectory || !masterSource ? 'approved master data cannot be read'
          : approvedLocationDirectory(masterSource).length ? 'ready'
            : 'no approved Location Master record in ' + (env.DIESEL_SITE_MASTER_DB ? 'the separate site master file' : 'shared Master Data'),
        ...(app.locals.masterHealth?.() ?? {}),
        ...(app.locals.masterFile ? { masterFile: app.locals.masterFile } : {}),
        ...(app.locals.entriesRefiled !== undefined ? { entriesRefiled: app.locals.entriesRefiled } : {}),
        ...(app.locals.fuelIssueCleanup ? { fuelIssueCleanup: app.locals.fuelIssueCleanup } : {}),
        ...(app.locals.entriesRestored ? { entriesRestored: app.locals.entriesRestored } : {}),
        ...(app.locals.entriesPosted ? { entriesPosted: app.locals.entriesPosted } : {}),
        ...(app.locals.siteCleanup ? { siteCleanup: app.locals.siteCleanup } : {}),
        ...(app.locals.backupState ? { backup: (({good,last,running})=>({ lastGood: good?.at ?? null, bytes: good?.bytes ?? 0, ...(good ? { note: good.note } : {}), failed: Boolean(last && !last.ok), ...(last && !last.ok ? { why: last.note } : {}), running }))(app.locals.backupState()) } : {}),
        ...(app.locals.entryLocationRun ? { entryLocationRun: app.locals.entryLocationRun } : {}),
      } : {}) });
  });
  app.use('/masters/assets', staticAssets(fileURLToPath(new URL('./features/masters/assets/', import.meta.url))));
  app.use('/master-data/assets', staticAssets(fileURLToPath(new URL('./features/master-data/assets/', import.meta.url))));
  app.use('/theme/assets', staticAssets(fileURLToPath(new URL('./features/theme/assets/', import.meta.url))));
  app.use('/entries/assets', entryAssets());
  registerUpdateNotice(app);
  registerAppInstall(app);
  registerOneTab(app);
  registerItemFileAssets(app);
  registerSignIn(app, { env, fetcher, itemSubmissions, entryReviewDirectory, siteMasterDb:masterSource, sharedMasterDb, pulseMasterClock });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000);
  let itemSubmissions, sharedMasterDb;
  const masterPath = '/home/data/diesel-master-data/masters.sqlite';
  if (process.env.WEBSITE_SITE_NAME && process.env.WEBSITES_ENABLE_APP_SERVICE_STORAGE?.toLowerCase() !== 'false') {
    try {
      itemSubmissions = await openItemSubmissions('/home/data/diesel-item-submissions');
    } catch (error) {
      console.error('Could not open Diesel Item Master storage:', error.code);
    }
    // While a release swaps in, the instance it replaces may still hold the file for a few seconds: try again before
    // starting without the shared Master Data.
    for (let attempt = 1; attempt <= 20 && !sharedMasterDb; attempt++) {
      try {
        sharedMasterDb = openHostedMasterDatabase(masterFile(masterPath));
      } catch (error) {
        console.error('Could not open shared Diesel Master Data storage (attempt ' + attempt + ' of 20):', error.code ?? error.message);
        if (attempt < 20) await new Promise(resolve => setTimeout(resolve, 1500));
      }
    }
  }
  const entryReviewDirectory = itemSubmissions || sharedMasterDb ? '/home/data/diesel-entry-review' : undefined;
  let siteMasterDb;
  if (entryReviewDirectory && process.env.DIESEL_SITE_MASTER_DB) {
    let source;
    try {
      const path = process.env.DIESEL_SITE_MASTER_DB;
      source = new DatabaseSync(path,{readOnly:true});
      source.prepare('SELECT m.approved_revision, m.approved_site_key, m.status, h.snapshot FROM master_records m JOIN master_history h ON h.record_id=m.id LIMIT 1').get();
      siteMasterDb = source;
    } catch(error) {
      source?.close();
      console.error('Diesel site stock setup incomplete:',error.code??error.message);
    }
  }
  const app=createApp({ itemSubmissions, sharedMasterDb, entryReviewDirectory, siteMasterDb });
  if (sharedMasterDb) {
    app.locals.masterFile=repairReport(masterPath);
    if (!app.locals.masterFile) scheduleMasterRepair(masterPath,{report:outcome=>{ app.locals.masterFile=outcome; }});
  }
  if (sharedMasterDb && entryReviewDirectory) {
    const items='/home/data/diesel-item-submissions';
    const nightly=startNightlyBackup({db:sharedMasterDb,directory:'/home/data/diesel-backups',alert:text=>app.locals.tellAdministrators?.(text)??Promise.resolve(),
      sources:async()=>({databases:[{name:'masters',db:sharedMasterDb},...app.locals.backupSources()],folders:itemSubmissions?[{name:'master-records',path:items}]:[]})});
    app.locals.backupState=nightly.state;
    // The changes the masters already keep join the Activity Log once, a minute after the start.
    if (itemSubmissions) setTimeout(()=>{ app.locals.activity?.importMasters(items).then(count=>count&&console.log('Activity Log: '+count+' earlier master changes brought in.')).catch(error=>console.error('Earlier master changes could not be brought in:',error)); },60_000).unref();
    for (const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>{ app.locals.activity?.flush(); app.locals.flushLater?.(); process.exit(0); });
  }
  const server=app
    .listen(port, '0.0.0.0', () => console.log(`Diesel listening on port ${port}`));
  server.once('close',()=>{ siteMasterDb?.close(); sharedMasterDb?.close(); });
}
