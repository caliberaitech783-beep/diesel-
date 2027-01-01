// Owner, 1 January 2027: people posted at a mine site make indents only from 6:00 AM to 2:00 PM, Indian time, every day.
// The office (CMPL Nagpur, CMPL Chandrapur) and Diesel administrators are not held, and approving is open at any time.
// An indent still not decided 30 minutes after it was sent is put before its maker again and again until it is.
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySites } from './entry-sites.mjs';
import { profileSites } from './entry-shell.mjs';
import { formatIndentNumber } from './indent-details.mjs';

const opens = 6 * 60, closes = 14 * 60, remindAfter = 30 * 60_000;
const sites = new Set(entrySites.map(row => canonicalSite(row.name)));
const loginOf = value => String(value ?? '').trim().toLowerCase();
export const sitePerson = actor => actor?.admin !== true && sites.has(canonicalSite(profileSites(actor?.person).site || ''));
const minuteOfDay = now => { const at = new Date(now.getTime() + 330 * 60_000); return at.getUTCHours() * 60 + at.getUTCMinutes(); };
// Why this person cannot make or change an indent now, or '' when they can.
export function indentClosed(actor, now = new Date()) {
  const minute = minuteOfDay(now);
  return !sitePerson(actor) || (minute >= opens && minute < closes) ? '' : 'Indent is closed now. It can be made from 6:00 AM to 2:00 PM.';
}
export const indentActions = new Set(['Save indent', 'Save draft', 'Submit', 'Edit']);

// The indents this person sent that nobody has decided yet.
export function waitingIndents(docs, actor, approval, now = new Date()) {
  const login = loginOf(actor?.login);
  if (!login || !approval?.askedAt) return [];
  return docs.filter(doc => doc.type === 'E1' && !doc.closed && doc.makerLogin === login).filter(doc => {
    const asked = approval.askedAt(doc.id);
    return asked && now.getTime() - Date.parse(asked) >= remindAfter;
  }).map(doc => ({ id: doc.id, number: formatIndentNumber(doc.number || '') }));
}
export const approverNames = approval => [...new Set((approval?.people?.() ?? []).map(person => String(person.name ?? '').trim()).filter(Boolean))].join(' or ');
