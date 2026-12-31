// The Activity Log report: every step of every entry with what it changed, deletions, and the lines of activity-store.mjs,
// on the report page all reports share. For Diesel administrators only.
import { byId } from '../entries/catalog.mjs';
import { formatIndentNumber } from '../entries/indent-details.mjs';

const most = 20000;
const parsed = value => { if (typeof value === 'string' && /^\s*[[{]/.test(value)) { try { return JSON.parse(value); } catch { /* plain text */ } } return value; };
const labels = new Map();
const labelOf = (type, key) => { if (!labels.has(type)) labels.set(type, new Map((byId[type]?.fields ?? []).map(field => [field.key, field]))); return labels.get(type).get(key); };
const plain = key => String(key).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, letter => letter.toUpperCase());

// "Rate 115 → 118; Storage 2 · Qty 40 → 60": what one save changed. named: turns a linked entry's id into its number.
export function entryChanges(was, now, named = value => value) {
  if (!was) return '';
  const out = [], show = value => value === undefined || value === null || value === '' ? 'blank' : String(typeof value === 'object' ? value.name ?? JSON.stringify(value) : named(value)).slice(0, 100);
  if (was.day !== now.day) out.push('Date ' + show(was.day) + ' → ' + show(now.day));
  if (was.site !== now.site) out.push('Site ' + show(was.site) + ' → ' + show(now.site));
  for (const key of new Set([...Object.keys(was.data ?? {}), ...Object.keys(now.data ?? {})])) {
    const a = parsed(was.data?.[key]), b = parsed(now.data?.[key]);
    if (JSON.stringify(a ?? '') === JSON.stringify(b ?? '')) continue;
    const field = labelOf(now.type, key), label = field?.label ?? plain(key);
    if (Array.isArray(a ?? b) || Array.isArray(b)) {
      const x = Array.isArray(a) ? a : [], y = Array.isArray(b) ? b : [];
      for (let at = 0; at < Math.max(x.length, y.length); at++) {
        if (JSON.stringify(x[at]) === JSON.stringify(y[at])) continue;
        if (x[at] === undefined || y[at] === undefined || typeof x[at] !== 'object' || typeof y[at] !== 'object') { out.push(label + ' ' + (at + 1) + ' ' + (x[at] === undefined ? 'added ' + show(y[at]) : y[at] === undefined ? 'removed ' + show(x[at]) : show(x[at]) + ' → ' + show(y[at]))); continue; }
        for (const col of new Set([...Object.keys(x[at] ?? {}), ...Object.keys(y[at] ?? {})])) if (JSON.stringify(x[at]?.[col] ?? '') !== JSON.stringify(y[at]?.[col] ?? ''))
          out.push(label + ' ' + (at + 1) + ' · ' + (field?.columns?.find(column => column.key === col)?.label ?? plain(col)) + ' ' + show(x[at]?.[col]) + ' → ' + show(y[at]?.[col]));
      }
    } else out.push(label + ' ' + show(a) + ' → ' + show(b));
  }
  return out.join('; ');
}
export const actionKind = (action, rev) => /delet/i.test(action) ? 'Deleted' : /restor/i.test(action) ? 'Restored' : /reject|declin|return to|sent back/i.test(action) ? 'Declined' : /approv/i.test(action) && !/sent for approval/i.test(action) ? 'Approved'
  : rev === 1 ? 'Created' : /supersed|replaced|merged/i.test(action) ? 'Superseded' : /^posted|post receipt|dispatch/i.test(action) ? 'Posted' : /edit|correct|save|submit|update|changed/i.test(action) ? 'Edited' : 'Changed';

const column = (key, label, more = {}) => ({ key, label, ...more });
export const activityReport = { id: 'activity-log', name: 'Activity Log', area: 'control', range: 'day', adminOnly: true,
  about: 'Who did what and when: entries, approvals, deletions, masters, approver lists, sign-ins, and reports opened, printed or downloaded.',
  filters: ['person', 'site', 'section', 'action', 'number'], totals: [],
  columns: [column('date', 'Date', { type: 'date' }), column('time', 'Time'), column('person', 'Person'), column('login', 'Login'), column('site', 'Site'), column('section', 'Section'), column('number', 'Document No.', { type: 'doc', id: 'doc' }), column('action', 'Action'), column('detail', 'What was done', { wrap: true })],
  cards: rows => [['Lines', rows.length], ['People', new Set(rows.map(row => row.person)).size], ['Edited', rows.filter(row => row.action === 'Edited').length], ['Deleted', rows.filter(row => row.action === 'Deleted').length]],
  note: 'Nothing here can be changed or removed. Sign-ins, reports, prints and downloads are recorded from 31-12-2026; the login of an entry step is recorded from the same day. The newest ' + most.toLocaleString('en-IN') + ' lines of the dates chosen are listed.',
  build(source, f) {
    const start = new Date(Date.parse(f.from + 'T00:00:00+05:30')).toISOString(), end = new Date(Date.parse(f.to + 'T00:00:00+05:30') + 864e5).toISOString();
    return [...source.store.activityRows(start, end, most), ...(source.activity?.rows(start, end, most) ?? [])].sort((a, b) => b.at.localeCompare(a.at)).slice(0, most).map(row => {
      const local = new Date(Date.parse(row.at) + 19800000).toISOString();
      return { ...row, date: local.slice(0, 10), time: local.slice(11, 19) };
    });
  } };
export const sectionOf = type => byId[type]?.name ?? 'Entry';
export const numberOf = doc => doc?.number ? formatIndentNumber(doc.number) : 'Draft';
