// The Clear sample entries page (Diesel administrators only): what will be removed, what stays, the backup, and the
// typed confirmation.
import { esc } from './entry-shell.mjs';
import { confirmWord } from './clear-sample-entries.mjs';

const n = value => Number(value).toLocaleString('en-IN');
const dmyTime = iso => { const d = new Date(iso); const p = v => String(v).padStart(2, '0'); const ist = new Date(d.getTime() + 330 * 60000);
  return p(ist.getUTCDate()) + '-' + p(ist.getUTCMonth() + 1) + '-' + ist.getUTCFullYear() + ' ' + p(ist.getUTCHours()) + ':' + p(ist.getUTCMinutes()) + ' IST'; };

export function clearSampleEntriesPage(summary, { done, error } = {}) {
  const list = rows => rows.length ? `<ul class="clear-kinds">${rows.map(([name, count]) => `<li><span>${esc(name)}</span><b>${n(count)}</b></li>`).join('')}</ul>` : '<p>No entries.</p>';
  const result = done ? `<section class="clear-done" role="status"><h2>Sample entries cleared</h2>
    <p>${n(done.removed.entries)} entries, ${n(done.removed.files)} uploaded files and ${n(done.removed.series)} number series were removed on ${esc(dmyTime(done.at))}. The next number of every entry starts again at 00001.</p>
    <p>Backup of everything before the clear: <code>${esc(done.backup)}</code></p>${list(done.removed.kinds)}</section>` : '';
  const refused = error ? `<p class="clear-error" role="alert">${esc(error)}</p>` : '';
  return `<div class="clear-sample">${result}${refused}
  <section class="clear-panel"><h2>Clear sample entries</h2>
   <p>Before Diesel goes live, this removes <b>every entry saved so far</b> on every site, with its history, stock moves, uploaded files and document numbers.</p>
   <div class="clear-cols"><div><h3>Will be removed · ${n(summary.entries)} entries</h3>${list(summary.kinds)}<p>${n(summary.files)} uploaded files · ${n(summary.series)} number series restart at 00001</p></div>
    <div><h3>Stays as it is</h3><ul class="clear-keep"><li>Every master: Item, Account, Bank, Company, Cost Centre, Storage Location, Rate, Tax, GST, Depot, Driver, Location and the rest</li>
     <li>Inventory opening stock</li><li>Approvers, payment groups, summary recipients and users</li></ul></div></div>
   <p>A full backup copy of the entries database is saved first. If it cannot be saved, nothing is removed.</p>
   ${summary.entries ? `<form method="post" class="clear-form"><label><span>Type <b>${confirmWord}</b> to confirm</span><input name="confirm" autocomplete="off" required pattern="${confirmWord}" placeholder="${confirmWord}"></label>
    <button class="danger">Clear sample entries</button></form>` : '<p><b>There are no entries to clear.</b></p>'}
  </section></div>`;
}
