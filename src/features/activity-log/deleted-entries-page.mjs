// Deleted Entries, for Diesel administrators: every deleted entry with who, when and why, the whole entry to read, and
// Restore, which brings it back as a draft. The last backup shows at the top.
import { esc, page } from '../entries/entry-shell.mjs';
import { byId } from '../entries/catalog.mjs';
import { numberOf, sectionOf } from './activity-report.mjs';

export const deletedPath = '/entries/deleted-entries';
const dmy = value => String(value ?? '').slice(0, 10).split('-').reverse().join('-');
const stamp = value => { const at = new Date(Date.parse(value) + 19800000).toISOString(); return dmy(at) + ' ' + at.slice(11, 16); };
const parsed = value => { if (typeof value === 'string' && /^\s*[[{]/.test(value)) { try { return JSON.parse(value); } catch { /* plain text */ } } return value; };
const head = (title, sub) => `<header class="smd-head"><div><p class="smd-eyebrow">Reports · Control &amp; management</p><h1>${esc(title)}</h1><p class="smd-sub">${sub}</p></div></header>`;

function backupLine(state) {
  if (!state) return '';
  const good = state.good, size = bytes => (bytes / 1048576).toLocaleString('en-IN', { maximumFractionDigits: 1 }) + ' MB';
  return `<section class="smd-panel"><p class="dr-note"><b>Nightly backup:</b> ${good ? 'last copy made on ' + esc(stamp(good.at)) + ' (' + size(good.bytes) + ').' : state.running ? 'the first copy is being made now.' : 'no copy has been made yet.'}${state.last && !state.last.ok ? ' <span class="dr-flag">The last try, on ' + esc(stamp(state.last.at)) + ', did not finish: ' + esc(state.last.note) + '.</span>' : ''} 30 daily and 12 monthly copies are kept on the server.</p></section>`;
}
export function deletedListPage(actor, rows, { backup, said = '' } = {}) {
  return page('Deleted Entries', actor, 'deleted-entries', deletedPath, `<div class="smd dr">${said ? `<p class="dr-chosen" role="status">${esc(said)}</p>` : ''}${backupLine(backup)}
<section class="smd-panel"><div class="smd-panel-head"><h2>${rows.length.toLocaleString('en-IN')} deleted entr${rows.length === 1 ? 'y' : 'ies'}</h2></div><div class="smd-wrap"><table class="smd-table"><thead><tr><th>Deleted on</th><th>Document No.</th><th>Section</th><th>Site</th><th>Entry date</th><th>Deleted by</th><th>Reason</th><th>Status</th><th></th></tr></thead>
<tbody>${rows.map(row => `<tr><td>${esc(stamp(row.at))}</td><td>${esc(row.number || 'Draft')}</td><td>${esc(sectionOf(row.type))}</td><td>${esc(row.site)}</td><td>${esc(dmy(row.day))}</td><td>${esc(row.deletedBy)}${row.login ? ' (' + esc(row.login) + ')' : ''}</td><td>${esc(row.reason)}</td><td>${row.restoredAt ? 'Restored ' + esc(stamp(row.restoredAt)) + ' by ' + esc(row.restoredBy) : 'Deleted'}</td><td><a class="smd-btn" href="${deletedPath}/${row.seq}">View</a></td></tr>`).join('') || '<tr><td colspan="9" class="smd-empty">No entry has been deleted since this page was started on 31-12-2026.</td></tr>'}</tbody></table></div></section></div>`,
  head('Deleted Entries', 'A full copy of every deleted entry, with its history and attachments. Restore brings one back as a draft.'), 'Deleted Entries');
}
export function deletedViewPage(actor, row, { error = '', named = value => value } = {}) {
  const doc = row.doc, fields = new Map((byId[doc.type]?.fields ?? []).map(field => [field.key, field]));
  const show = value => { const v = parsed(value); if (v === undefined || v === null || v === '') return '—';
    if (Array.isArray(v)) return v.map(item => typeof item === 'object' && item ? item.name ?? Object.entries(item).map(([key, part]) => key + ': ' + (typeof part === 'object' ? JSON.stringify(part) : named(part))).join(', ') : named(item)).map(esc).join('<br>') || '—';
    return esc(typeof v === 'object' ? JSON.stringify(v) : named(v)); };
  const line = (label, value) => `<tr><th>${esc(label)}</th><td>${value}</td></tr>`;
  const voucher = doc.result?.voucher?.number ?? row.voucher;
  return page('Deleted Entries', actor, 'deleted-entries', deletedPath, `<div class="smd dr"><p class="record-back"><a href="${deletedPath}">← All Deleted Entries</a></p>${error ? `<p class="dr-chosen dr-flag" role="alert">${esc(error)}</p>` : ''}
<section class="smd-panel"><div class="smd-panel-head"><h2>Deletion</h2></div><div class="smd-wrap"><table class="smd-table"><tbody>${line('Deleted by', esc(row.deletedBy + (row.login ? ' (' + row.login + ')' : '')))}${line('Deleted on', esc(stamp(row.at)))}${line('Reason', esc(row.reason))}${row.restoredAt ? line('Restored', esc(stamp(row.restoredAt) + ' by ' + row.restoredBy)) : ''}</tbody></table></div>
${row.restoredAt || row.keep ? (row.keep ? `<p class="dr-note">${esc(row.keep)}</p>` : '') : `<form method="post" action="${deletedPath}/${row.seq}/restore" class="smd-actions"><input type="hidden" name="actor" value="${esc(actor.actionContext ?? actor.id)}"><button type="submit" class="smd-btn smd-primary">Restore as draft</button></form><p class="dr-note">It comes back as a draft at ${esc(doc.site)} with its number, in the name of the person who made it. Stock and accounts change only when it is saved again.</p>`}</section>
<section class="smd-panel"><div class="smd-panel-head"><h2>The entry as it was</h2></div><div class="smd-wrap"><table class="smd-table"><tbody>${line('Document No.', esc(numberOf(doc)))}${line('Status', esc(doc.status))}${line('Site', esc(doc.site))}${line('Entry date', esc(dmy(doc.day)))}${line('Made by', esc(doc.createdBy ?? '—'))}${voucher ? line('Voucher', esc(voucher)) : ''}
${Object.entries(doc.data ?? {}).map(([key, value]) => line(fields.get(key)?.label ?? key, show(value))).join('')}${row.files.length ? line('Attached files', row.files.map(file => `<a href="${deletedPath}/${row.seq}/file/${esc(file.id)}">${esc(file.name)}</a>`).join('<br>')) : ''}</tbody></table></div></section>
<section class="smd-panel"><div class="smd-panel-head"><h2>History</h2></div><div class="smd-wrap"><table class="smd-table"><thead><tr><th>Date and time</th><th>Person</th><th>Step</th></tr></thead><tbody>${row.history.map(step => `<tr><td>${esc(stamp(step.stamp))}</td><td>${esc(step.name)}</td><td>${esc(step.action)}</td></tr>`).join('')}</tbody></table></div></section></div>`,
  head(sectionOf(doc.type) + ' ' + numberOf(doc), 'Deleted entry, for reading only.'), 'Deleted Entries');
}
