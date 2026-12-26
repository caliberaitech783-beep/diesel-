import express from 'express';
import { stringify } from 'csv-stringify/sync';
import { pulseMaster, pulseMastersPath } from './pulse-master-catalog.mjs';
import { pulseMasterPage } from './pulse-master-page.mjs';
import { filterParam, driversForSite, forSite, matching, quickFilters, readAddedRecords, readPulseMasters } from './pulse-master-rules.mjs';
import { createPulseMasterStore } from './pulse-master-store.mjs';
import { pulseMasterExport } from './pulse-master-export.mjs';
import { filterAndSort } from '../master-insights/insights.mjs';

const pageSize = 50;
const staleAfter = 30_000;
const recentEnough = 15 * 60_000;
const heldFor = 5 * 60_000;
const unavailable = 'Pulse could not be reached just now. Showing the last fetched copy.';
// When a copy was fetched, as India shows the time: "at 10:28 AM on 15-12-2026".
export const fetchedAt = iso => { if (!iso) return 'earlier'; const date = new Date(iso);
  return 'at ' + new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(date).toUpperCase()
    + ' on ' + new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).format(date).replace(/\//g, '-'); };
const driversPartial = 'Pulse could not read the ERP driver list just now, so only directory drivers are shown. Retrying automatically.';
// Spreadsheet programs run cells that begin with these characters as formulas.
const cell = value => /^[=+\-@\t\r]/.test(value) ? "'" + value : value;

// Offices that hold diesel but are not Pulse sites. They start in the Location Master and can be removed there.
const startingLocations = [
  { name: 'CMPL Madhya Pradesh', region: '', regionCode: '', state: 'MP', gstNo: '23AAFCC6938B2ZX' },
  { name: 'CMPL Nagpur', region: '', regionCode: '', state: 'MH', gstNo: '27AAFCC6938B2ZP' },
  { name: 'CMPL Chandrapur', region: '', regionCode: '', state: 'MH', gstNo: '27AAFCC6938B1ZQ' },
];

export function registerPulseMasters(app, { db, getAccess, fetchMasters, startSignIn, publicOrigin, hr, now = Date.now }) {
  const store = createPulseMasterStore(db);
  store.seed('cmpl-locations', 'site', startingLocations, new Date(now()).toISOString());
  // Offices added before the GST No. column existed get their numbers once; a number typed later is kept.
  store.fillOnce('cmpl-gst', 'site', 'gstNo', startingLocations);
  // The Driver Master is Pulse's list, the drivers added in Diesel, and then the drivers only HR has.
  const read = slug => {
    const copy = store.read(slug);
    return slug === 'driver' && hr ? { ...copy, records: [...copy.records, ...hr.drivers(copy.records)] } : copy;
  };
  // Why the last fetch failed, for the log and the health check: the step and the reason, never a record.
  let failure = '';
  let refreshing;
  let retryAt = 0;
  // Keep Pulse's ERP availability notice while automatically retrying the feed.
  let withoutErpDrivers = false;

  // One fetch at a time, shared by everyone who opens a Pulse master while the copy is stale.
  function refresh(grant) {
    if (now() < retryAt) return false;
    refreshing ??= (async () => {
      let step;
      try {
        step = 'Pulse';
        const reply = await fetchMasters(grant);
        step = 'reading the reply';
        const copy = readPulseMasters(reply);
        step = 'saving the copy';
        store.replace(copy, new Date(now()).toISOString());
        withoutErpDrivers = reply.erpDrivers === false;
        retryAt = 0; failure = '';
        return true;
      } catch (error) {
        failure = step + ': ' + (error.name === 'TimeoutError' ? 'no answer in time' : error.message);
        console.error('The Pulse masters could not be fetched —', failure);
        retryAt = now() + staleAfter;
        return false;
      } finally {
        refreshing = undefined;
      }
    })();
    return refreshing;
  }

  const route = handler => async (request, response, next) => {
    try {
      const access = await getAccess(request);
      if (!access) {
        if (request.method === 'GET' && request.accepts('html')) return startSignIn(response);
        return response.status(401).json({ error: 'Sign in to Diesel.' });
      }
      const master = pulseMaster(request.method === 'GET' ? request.query.master : request.body?.master);
      if (!master) return response.status(400).send('Choose a listed Pulse master.');
      response.set('Cache-Control', 'no-store');
      await handler(request, response, access, master);
    } catch (error) {
      next(error);
    }
  };
  const visible = (master, access) => {
    const { records, syncedAt } = read(master.slug);
    return { records: master.slug === 'driver' ? driversForSite(master, records, store.read('employee').records, access.sites)
      : forSite(master, records, access.sites), syncedAt };
  };
  async function ensureFresh(master, access) {
    if (master.slug === 'driver') await hr?.ensure();
    const { syncedAt } = store.read(master.slug);
    return Boolean(syncedAt && now() - Date.parse(syncedAt) < staleAfter) || await refresh(access.grant);
  }

  // The records a page shows, and a download gives: the search, the quick filters (site, category, status) and the sort.
  function narrow(master, records, query, search) {
    const keys = master.columns.map(([key]) => key);
    const by = keys.includes(query.by) ? query.by : '';
    const sort = keys.includes(query.sort) ? query.sort : '';
    const dir = query.dir === 'desc' ? 'desc' : 'asc';
    // Quick filters: one site, category or status, each chosen from the values the records hold.
    const filters = quickFilters(master).map(([key, plural]) => {
      const values = [...new Set(records.map(record => String(record[key] ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      const chosen = typeof query[filterParam(key)] === 'string' && values.includes(query[filterParam(key)]) ? query[filterParam(key)] : '';
      return { key, plural, label: master.columns.find(([column]) => column === key)?.[1] ?? key, values, chosen };
    });
    const narrowed = records.filter(record => filters.every(filter => !filter.chosen || String(record[filter.key] ?? '').trim() === filter.chosen));
    const searched = by ? filterAndSort(narrowed, keys, (record, key) => record[key], { search, by }) : matching(master, narrowed, search);
    const found = sort ? filterAndSort(searched, keys, (record, key) => record[key], { sort, descending: dir === 'desc' }) : searched;
    return { by, sort, dir, filters, found };
  }

  app.get(pulseMastersPath, route(async (request, response, access, master) => {
    const search = typeof request.query.q === 'string' ? request.query.q.slice(0, 256) : '';
    const offset = Number(request.query.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) return response.status(400).send('Choose a valid page.');
    const refreshed = await ensureFresh(master, access);
    const { records, syncedAt } = visible(master, access);
    const { by, sort, dir, filters, found } = narrow(master, records, request.query, search);
    response.type('html').send(pulseMasterPage({
      actor: access.actor, master, rows: found.slice(offset, offset + pageSize), total: found.length, all: records.length, filters, offset, pageSize, search, by, sort, dir,
      syncedAt, site: master.siteColumn ? access.sites?.[0] : undefined, masterDataPath: access.masterDataPath,
      notice: !refreshed ? unavailable : master.slug === 'driver' && withoutErpDrivers ? driversPartial : '',
      message: typeof request.query.done === 'string' ? request.query.done.slice(0, 200) : '',
    }));
  }));

  // Adding by hand, importing a file and removing an added record. Pulse's own records are never changed here.
  const sameOrigin = (request, response, next) => !publicOrigin || (request.get('origin') === publicOrigin && request.get('sec-fetch-site') !== 'cross-site')
    ? next() : response.sendStatus(403);
  const page = (master, done) => pulseMastersPath + '?' + new URLSearchParams({ master: master.slug, done });
  const summary = ({ added, skipped }) => added + ' record' + (added === 1 ? '' : 's') + ' added' + (skipped ? ', ' + skipped + ' already listed and skipped' : '') + '.';
  const form = express.urlencoded({ extended: false, limit: '32kb' });
  app.post(pulseMastersPath + '/add', sameOrigin, form, route((request, response, access, master) => {
    let records;
    try { records = readAddedRecords(master, [request.body]); }
    catch (error) { return response.redirect(303, page(master, error.message)); }
    response.redirect(303, page(master, summary(store.add(master.slug, records, access.actor.name, new Date(now()).toISOString()))));
  }));
  app.post(pulseMastersPath + '/import', sameOrigin, express.json({ limit: '4mb' }), route((request, response, access, master) => {
    let records;
    try { records = readAddedRecords(master, request.body.records); }
    catch (error) { return response.status(422).json({ error: error.message }); }
    response.json({ message: summary(store.add(master.slug, records, access.actor.name, new Date(now()).toISOString())) });
  }));
  app.post(pulseMastersPath + '/remove', sameOrigin, form, route((request, response, _access, master) => {
    const id = Number(request.body.id);
    response.redirect(303, page(master, Number.isSafeInteger(id) && store.remove(master.slug, id) ? 'Record removed.' : 'That record was already removed.'));
  }));

  // A download gives what the page shows. When Pulse cannot be reached it gives the last fetched copy and says when
  // that copy is from; only with no copy at all is there nothing to download.
  app.get(pulseMastersPath + '/records', route(async (request, response, access, master) => {
    const fresh = await ensureFresh(master, access);
    const { records, syncedAt } = visible(master, access);
    if (!syncedAt && !records.length) return response.status(503).json({ error: 'No copy of the ' + master.name + ' has been fetched from Pulse yet, so there is nothing to download. Try again when Pulse is back.' });
    const search = typeof request.query.q === 'string' ? request.query.q.slice(0, 256) : '';
    const { found } = narrow(master, records, request.query, search);
    response.json({ ...pulseMasterExport(master, found), ...(fresh ? {} : { note: 'Pulse could not be reached · downloaded the copy fetched ' + fetchedAt(syncedAt) + '.' }) });
  }));

  app.get(pulseMastersPath + '/download', route(async (_request, response, access, master) => {
    const fresh = await ensureFresh(master, access);
    const { records, syncedAt } = visible(master, access);
    if (!syncedAt && !records.length) return response.status(503).send('No copy of the ' + master.name + ' has been fetched from Pulse yet, so there is nothing to download. Try again when Pulse is back.');
    const rows = records.map(record => master.columns.map(([key]) => cell(record[key])));
    response.attachment(master.name + (fresh ? ' (Pulse).csv' : ' (Pulse, last fetched copy).csv')).type('text/csv')
      .send('﻿' + stringify([master.columns.map(([, label]) => label), ...rows]));
  }));
  // Other Master Data views read the same copy and keep it fresh the same way.
  return { async read(slug, access) {
    const master = pulseMaster(slug);
    const fresh = await ensureFresh(master, access);
    return { ...visible(master, access), fresh };
  },
  // For the overview pages: a copy fetched within the last quarter of an hour answers at once and is refreshed
  // behind the page, so they do not wait on Pulse every time. An older copy, or none, is fetched before answering.
  async readRecent(slug, access) {
    if (slug === 'driver') void hr?.ensure();
    const master = pulseMaster(slug), { syncedAt } = store.read(master.slug);
    const age = syncedAt ? now() - Date.parse(syncedAt) : Infinity;
    if (age < staleAfter) return { ...visible(master, access), fresh: true };
    if (age < recentEnough) {
      const failing = now() < retryAt;
      if (!failing) void refresh(access.grant);
      return { ...visible(master, access), fresh: !failing };
    }
    const fresh = await refresh(access.grant);
    return { ...visible(master, access), fresh };
  },
  // For the entry forms and saved records: the copy Diesel holds answers at once, whatever its age, and is read again
  // behind the page once it is five minutes old. Only a Diesel with no copy at all waits for Pulse.
  async held(slug, access) {
    if (slug === 'driver') void hr?.ensure();
    const master = pulseMaster(slug), { syncedAt } = store.read(master.slug);
    if (!syncedAt) await refresh(access.grant);
    else if (now() - Date.parse(syncedAt) >= heldFor) void refresh(access.grant);
    return visible(master, access);
  },
  // The copy as last stored, with the records added in Diesel, without asking Pulse again.
  stored: slug => read(slug).records,
  health: () => ({ fetchedAt: store.read('driver').syncedAt, ...(failure ? { failed: failure } : {}) }) };
}
