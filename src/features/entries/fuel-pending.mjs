// Pending for Posting: vehicle fuel issues a supervisor made, waiting for the office to check, correct and post them. A
// waiting entry keeps its readings, but asks for and takes stock only when it is posted, when its voucher is made too.
import { formatIndentNumber } from './indent-details.mjs';
import { pendingPosting, findVehicle } from './fuel-issue-masters.mjs';
import { transferStock, lotsAt, available } from './transfer-stock.mjs';
import { fuelFills } from '../diesel-reports/fuel-fills.mjs';
import { reportSource } from '../diesel-reports/report-sources.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const dmy = value => String(value ?? '').split('-').reverse().join('-');
const fmt = (value, digits = 1) => Number(value).toLocaleString('en-IN', { maximumFractionDigits: digits });
export const pendingPath = '/entries/fuel-issue/pending';

// The waiting entries of these sites, oldest first, each with what the office should look at before posting it.
export function pendingRows(docs, { sites, vehicles = [], today }) {
  const waiting = docs.filter(doc => ['E11', 'E25'].includes(doc.type) && doc.status === pendingPosting && sites.includes(doc.site));
  if (!waiting.length) return [];
  const fills = new Map(fuelFills(reportSource({ docs, sites, vehicles, today, storages: [] })).map(fill => [fill.id, fill]));
  // Posted oldest first, each takes what the ones before it leave in the storage.
  const stock = transferStock(docs), left = new Map(), short = new Map();
  for (const doc of [...waiting].sort((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.created).localeCompare(String(b.created)))) {
    const at = doc.data.location ?? doc.site, key = at + '|' + doc.data.storage, has = left.get(key) ?? available(lotsAt(stock, at, doc.data.storage)), litres = Number(doc.data.litres) || 0;
    if (litres > has) short.set(doc.id, 'Not enough stock in ' + doc.data.storage + ' (' + fmt(has, 2) + ' L left)'); else left.set(key, has - litres);
  }
  return waiting.map(doc => {
    const d = doc.data, r = doc.result ?? {}, fill = fills.get(doc.id) ?? {}, cap = findVehicle(vehicles, d.vehicle)?.cap, had = r.lastKmr !== undefined || r.lastHmr !== undefined, checks = [];
    if (short.has(doc.id)) checks.push(short.get(doc.id));
    // A chargeable issue has no meter: the office checks the transporter and the market rate.
    if (doc.type === 'E25') checks.push('Chargeable · ' + d.party + ' @ ₹' + fmt(d.rate, 2));
    else if (d.kmr === undefined && d.hmr === undefined) checks.push('No reading');
    else if (had && ((d.kmr !== undefined && r.lastKmr !== undefined && fill.km === null) || (d.hmr !== undefined && r.lastHmr !== undefined && fill.hr === null))) checks.push('Check reading');
    if (cap > 0 && d.litres > cap) checks.push('Above tank capacity (' + fmt(cap, 0) + ' L)');
    if (r.secondFill) checks.push('Filled earlier this shift (' + fmt(r.secondFill.earlierLitres) + ' L, ' + r.secondFill.earlier + ')');
    if (d.override) checks.push('Accepted: ' + d.override);
    let card = ''; try { card = JSON.parse(d.register ?? '{}').ref ?? ''; } catch { /* no card */ }
    return { id: doc.id, rev: doc.rev, number: formatIndentNumber(doc.number), day: doc.day, shift: d.shift ?? '', time: d.time ?? '', site: d.location ?? doc.site, vehicle: d.vehicle ?? '', driver: d.driver ?? '', kmr: d.kmr, hmr: d.hmr,
      run: [r.runKm !== undefined ? fmt(r.runKm) + ' km' : '', r.runHr !== undefined ? fmt(r.runHr) + ' hr' : ''].filter(Boolean).join(' · ') || (had || doc.type === 'E25' ? '—' : 'First reading'),
      average: [r.kmPerLitre !== undefined ? fmt(r.kmPerLitre, 2) + ' km/L' : '', r.litresPerHour !== undefined ? fmt(r.litresPerHour, 2) + ' L/hr' : ''].filter(Boolean).join(' · ') || '—',
      storage: d.storage ?? '', litres: Number(d.litres) || 0, by: doc.createdBy ?? '', remarks: d.remarks ?? '', card, checks };
  }).sort((a, b) => a.day.localeCompare(b.day) || a.site.localeCompare(b.site) || b.shift.localeCompare(a.shift) || a.time.localeCompare(b.time));
}

// The tabs of the Diesel Issue Register, as links, for the pages beside its form.
// The form opens in the Bowser operator role: someone working in another role is changed to it first, as New entry does.
export const registerTabs = (waiting, opensForm) => { const form = (label, hash = '') => opensForm ? `<a href="/entries/new/E11${hash}">${label}</a>` : `<form method="post" action="/entries/start/E11"><button>${label}</button></form>`;
  return `<nav class="fp-tabs" aria-label="Diesel Issue Register">${opensForm ? form('📷 Scan &amp; Review', '#scan') + form('✎ Manual Entry') : form('✎ Manual Entry / Scan')}<a href="${pendingPath}" aria-current="page">⏳ Pending for Posting <b>${waiting}</b></a><a href="/entries/fuel-issue/cards">▤ Posted cards &amp; vehicle search</a></nav>`; };

export function pendingPage(actor, rows, { mayPost, mayEdit, opensForm = true }) {
  const choices = key => [...new Set(rows.map(row => row[key]))].filter(Boolean).sort();
  const select = (key, label, all, show = value => value) => `<label><span>${label}</span><select data-fp-filter="${key}"><option value="">${all}</option>${choices(key).map(value => `<option value="${esc(value)}">${esc(show(value))}</option>`).join('')}</select></label>`;
  const line = row => `<tr data-id="${esc(row.id)}" data-rev="${row.rev}" data-site="${esc(row.site)}" data-day="${esc(row.day)}" data-shift="${esc(row.shift)}" data-storage="${esc(row.storage)}" data-by="${esc(row.by)}" data-litres="${row.litres}"${row.checks.length ? ' data-check' : ''}>
    ${mayPost ? `<td><input type="checkbox" data-fp-pick aria-label="Select ${esc(row.number)}"></td>` : ''}<td>${dmy(row.day)}</td><td>${esc(row.shift)}</td><td>${esc(row.time)}</td><td><a href="/entries/record/${esc(row.id)}">${esc(row.number)}</a>${row.card ? `<br><a class="fp-small" href="/entries/fuel-issue/card/${esc(row.card)}">View scanned card</a>` : ''}</td><td><b>${esc(row.vehicle)}</b></td><td>${esc(row.driver || '—')}</td>
    <td class="n">${[row.kmr !== undefined ? fmt(row.kmr) + ' km' : '', row.hmr !== undefined ? fmt(row.hmr) + ' hr' : ''].filter(Boolean).join('<br>') || '—'}</td><td class="n">${esc(row.run)}</td><td class="n">${esc(row.average)}</td><td>${esc(row.storage)}</td><td class="n"><b>${fmt(row.litres, 2)}</b></td><td>${esc(row.site)}</td><td>${esc(row.by || '—')}</td>
    <td>${row.checks.length ? `<span class="fp-warn">${row.checks.map(esc).join('<br>')}</span>` : '<span class="fp-ok">OK</span>'}${row.remarks ? `<br><span class="fp-small">${esc(row.remarks)}</span>` : ''}</td>${mayEdit ? '<td><button type="button" class="fc-btn" data-fp-edit>Edit</button></td>' : ''}</tr>`;
  const litres = rows.reduce((sum, row) => sum + row.litres, 0);
  return `<div class="fuel-card" id="fp" data-may-post="${mayPost}">${registerTabs(rows.length, opensForm)}
  <div class="fc-head"><div><p class="fc-sub">${mayPost ? 'Entries made by supervisors. Check each one, correct it with Edit where needed, then post it. The voucher is made on posting.' : 'Your entries wait here until the office checks and posts them.'}</p></div></div>
  <section class="fc-panel">${rows.length ? `<div class="fp-bar">${select('site', 'Site', 'All sites')}${select('day', 'Date', 'All dates', dmy)}${select('shift', 'Shift', 'Both shifts')}${select('storage', 'Bowser / tank', 'All')}${select('by', 'Made by', 'Everyone')}<label><span>Search</span><input type="search" data-fp-search placeholder="Vehicle, driver, entry no."></label></div>
    <div class="fp-act"><span data-fp-sum aria-live="polite">${rows.length} waiting · ${fmt(litres, 2)} L</span>${mayPost ? '<button type="button" class="fc-btn" data-fp-ok>Select all OK</button><button type="button" class="fc-btn primary" data-fp-post disabled>Post selected</button>' : ''}</div><p class="fp-message" data-fp-message role="status"></p>
    <div class="fc-table"><table><thead><tr>${mayPost ? '<th><input type="checkbox" data-fp-all aria-label="Select every entry shown"></th>' : ''}<th>Date</th><th>Shift</th><th>Time</th><th>Entry No.</th><th>Vehicle</th><th>Driver</th><th class="n">Reading</th><th class="n">Running</th><th class="n">Average</th><th>Bowser</th><th class="n">Litres</th><th>Site</th><th>Made by</th><th>Check</th>${mayEdit ? '<th></th>' : ''}</tr></thead><tbody>${rows.map(line).join('')}</tbody></table></div>`
    : '<p class="fc-none">Nothing is waiting to be posted.</p>'}</section></div><script type="module" src="/entries/assets/fuel-pending.js"></script>`;
}
