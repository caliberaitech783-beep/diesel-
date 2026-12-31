// What people do outside the entries, written to the Activity Log as each page or save finishes: reports opened, files
// downloaded, prints, and changes to the approver and recipient lists. A page that was refused is not logged.
import express from 'express';
import { reportById } from '../diesel-reports/report-catalog.mjs';

const own = { '/entries/stock-statement': 'Stock Statement', '/entries/account-ledger': 'Account Ledger', '/entries/stock-movement-dump': 'Stock Movement Dump',
  '/entries/payment-advice-report': 'Payment Advice Report', '/entries/deleted-entries': 'Deleted Entries', '/entries/report/activity-log': 'Activity Log' };
const lists = { '/indent-approvers': ['Indent approvers'], '/po-approvers': ['PO approvers'], '/payment-approvers': ['Payment approvers'], '/grn-approvers': ['GRN approvers'], '/rate-approvers': ['Rate approvers'],
  '/iut-approvers': ['IUT approvers'], '/summary-recipients': ['Summary recipients'], '/payment-groups': ['Payment groups'] };
export const activityPath = '/api/sign-in/activity';
const filtersOf = query => Object.entries(query ?? {}).filter(([key, value]) => key !== 'show' && value !== '').map(([key, value]) => key + ': ' + [].concat(value).join(', ')).join(' · ');

export function describeRequest(request) {
  const url = new URL(request.originalUrl, 'https://diesel.invalid'), path = url.pathname.replace(/\/+$/, '');
  if (request.method === 'GET') {
    const report = own[path] ?? (path.startsWith('/entries/report/') ? reportById(path.split('/')[3])?.name : undefined);
    if (report) return { section: report, action: 'Report opened', query: true };
    const file = /^\/entries\/(?:export\.(xlsx|csv|pdf)|record\/([^/]+)\/([a-z-]+)\.pdf)$/.exec(path);
    if (file) return { section: file[1] ? 'Records list' : 'Entry', action: 'Downloaded', record: file[2], text: file[1] ? file[1].toUpperCase() : file[3].replace(/-/g, ' ') + ' PDF', query: Boolean(file[1]) };
    return null;
  }
  if (request.method !== 'POST') return null;
  const list = Object.keys(lists).find(start => path === start || path.startsWith(start + '/'));
  if (list && !path.endsWith('/test')) return { section: lists[list][0], list: true };
  const pulse = /^\/pulse-masters\/(add|import|remove)$/.exec(path);
  return pulse ? { section: 'Master Data', action: { add: 'Created', import: 'Imported', remove: 'Deleted' }[pulse[1]], pulse: true } : null;
}

export function registerRequestLog(app, { db, activity, verifySession, origin }) {
  // The people on every approver and recipient list, as they stand; numbers show their last four digits only.
  const tables = () => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE '%approvers' OR name IN ('summary_recipients','summary_settings','payment_telegram_groups','treasury_notice_people'))").all().map(row => row.name);
  const listed = () => new Map(tables().flatMap(table => db.prepare('SELECT * FROM ' + table).all().map(row => {
    const phone = String(row.phone ?? ''), name = row.name ?? row.title ?? row.pulse_login ?? row.login ?? row.key ?? '';
    const words = [name, row.pulse_login ?? row.login, phone && 'mobile ending ' + phone.slice(-4), row.site ?? row.scope ?? row.location, row.kinds, row.value].filter(Boolean).join(', ');
    return [table + ' ' + words, words];
  })));
  const say = async (request, line) => {
    const profile = (await verifySession(request))?.profile;
    if (profile?.login) activity.add({ person: profile.name || profile.login, login: profile.login, site: request.dieselActor?.site, ...line });
  };
  const quietly = promise => promise.catch(error => console.error('The Activity Log missed a line:', error?.message ?? error));
  app.use((request, response, next) => {
    let what = null, before;
    try { what = describeRequest(request); if (what?.list) before = listed(); } catch { /* the page still opens */ }
    if (!what) return next();
    response.on('finish', () => {
      if (response.statusCode >= 400 || (request.method === 'GET' && response.statusCode !== 200)) return;
      quietly((async () => {
        if (what.list) {
          const after = listed();
          for (const [key, words] of after) if (!before.has(key)) await say(request, { section: what.section, action: 'Added', detail: words });
          for (const [key, words] of before) if (!after.has(key)) await say(request, { section: what.section, action: 'Removed', detail: words });
          return;
        }
        const number = what.record ? app.locals.entryNumber?.(what.record) ?? '' : '';
        await say(request, { section: what.section, action: what.action, number, detail: [what.text, what.query && filtersOf(request.query), what.pulse && String(request.body?.master ?? request.query?.master ?? '')].filter(Boolean).join(' · ') });
      })());
    });
    next();
  });
  // Excel files made in the browser, and prints: the page tells of them.
  app.post(activityPath, express.json({ limit: '4kb' }), (request, response) => {
    if (request.get('origin') !== origin) return response.sendStatus(403);
    const { what, title, page } = request.body ?? {};
    if (!['Downloaded', 'Printed'].includes(what)) return response.sendStatus(400);
    const query = Object.fromEntries(new URL(String(page ?? '/'), 'https://diesel.invalid').searchParams);
    quietly(say(request, { section: String(title ?? 'Page').slice(0, 80), action: what, detail: filtersOf(query) }));
    response.sendStatus(204);
  });
}
