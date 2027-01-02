// Vehicle fuel issue · Diesel Issue Register: Scan & Review of a shift's stock card, and Manual Entry.
// Vehicles and drivers come from the Pulse Equipment and Driver Masters, bowsers and tanks from the Storage Location Master,
// stock from the GRNs and transfers into each storage. Saving goes to Diesel; nothing here is sample data.
import { looksLikeId, personById } from './driver-ids.js';
{
const root = document.querySelector('#fir');
if (root) {
const D = JSON.parse(document.querySelector('#fir-data').textContent);
const $ = id => document.getElementById(id);
const num = v => v === '' || v == null ? NaN : Number(v);
const fmt = (v, d = 2) => isNaN(v) ? '—' : Number(v).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
// Litres as the card and the pump meter give them, with two decimals; a difference of nothing never shows as -0.00.
const lit = v => fmt(isNaN(v) ? v : Math.round(v * 100) / 100 + 0);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plate = v => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const dmy = v => String(v ?? '').split('-').reverse().join('-');
const stamp = (at = new Date()) => { const d = new Date(at); return d.toLocaleDateString('en-GB').replace(/\//g, '-') + ' ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase(); };
const clock = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const actor = root.dataset.actor;
// After a fuel issue is saved, a large green card says so at a glance: litres, vehicle and entry number.
function savedCard(no, vehicle, litres, shift) {
  let card = document.querySelector('#fi-saved');
  if (!card) { card = document.createElement('div'); card.id = 'fi-saved'; card.setAttribute('role', 'status'); document.body.append(card); }
  card.replaceChildren();
  const big = document.createElement('b'); big.textContent = 'Saved · ' + lit(litres) + ' L';
  const line = document.createElement('span'); line.textContent = [vehicle, shift && shift + ' shift'].filter(Boolean).join(' · ');
  const small = document.createElement('small'); small.textContent = no;
  card.append(big, line, small); card.hidden = false; card.classList.remove('show'); void card.offsetWidth; card.classList.add('show');
  clearTimeout(card._t); card._t = setTimeout(() => { card.hidden = true; }, 3500);
  card.onclick = () => { card.hidden = true; };
}
function toast(m, long) { const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(t._t); t._t = setTimeout(() => t.style.display = 'none', long ? 9000 : 4200); }
async function send(url, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
  if (response.status === 401) throw Error('You are signed out. Sign in to Pulse again, then try again.');
  if (response.status === 403) throw Error('This page was opened under another site or role. Refresh the page and try again.');
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(Error(data.error || 'Diesel could not save just now. Try again in a moment.'), data.duplicate ? { duplicate: data.duplicate } : {}, data.otpRequired ? { otpRequired: true } : {});
  return data;
}

// A vehicle under breakdown: the OTP the Indent approvers got on Telegram lets this save go through. The same for one
// entry and for a scanned card. `attempt` sends the save, with the OTP once it is typed.
async function withBreakdownOtp(attempt, what) {
  let message;
  try { return await attempt({}); } catch (error) { if (!error.otpRequired) throw error; message = error.message; }
  for (let tries = 0; tries < 3; tries++) {
    const typed = window.prompt(message + '\n\nOTP:');
    if (!typed) throw Error('Not saved: ' + what + ' is under breakdown and needs the OTP.');
    try { return await attempt({ breakdownOtp: typed.trim() }); }
    catch (again) { if (!again.otpRequired) throw again; message = again.message; }
  }
  throw Error('Not saved: the OTP was not accepted.');
}

/* ----- masters ----- */
const VEH = D.vehicles;
// A vehicle belongs to the location chosen when its Current location in the Equipment Master is that location.
const siteKey = value => String(value ?? '').toUpperCase().replace(/\b(OC|UG|MINE|PROJECT)\b/g, '').replace(/[^A-Z0-9]/g, '');
const atLoc = (v, loc) => Boolean(loc && v.loc && siteKey(v.loc) === siteKey(loc));
// Which vehicle each driver is linked to in the Driver Master.
const driverVehicle = new Map(D.vehicles.flatMap(v => (v.drvs ?? []).map(name => [name, v.no])));
const findVeh = value => { const key = plate(value); return key ? VEH.find(v => plate(v.no) === key || (v.full && plate(v.full) === key) || (v.reg && plate(v.reg) === key)) : undefined; };
// The vehicle's last reading up to a date, and its next one after it. An entry being edited keeps its own place (D.last and
// D.next); otherwise they come from the last week's entries, and from D.older for anything before.
let fills = null, fillsOf = -1;
function around(no, day) {
  const key = plate(no);
  if (D.edit && day === D.edit.day) return { last: D.last?.[key] ?? {}, next: D.next?.[key] ?? {} };
  if (fillsOf !== ENTRIES.length) { fills = new Map(); fillsOf = ENTRIES.length;
    for (const e of [...ENTRIES].sort((a, b) => a.date.localeCompare(b.date) || String(a.at).localeCompare(String(b.at)))) { const k = plate(e.veh); if (!fills.has(k)) fills.set(k, []); fills.get(k).push(e); } }
  const last = { ...(D.older?.[key] ?? {}) }, next = {};
  for (const e of fills.get(key) ?? []) for (const m of ['kmr', 'hmr']) { if (e[m] == null) continue;
    if (!day || e.date <= day) { last[m] = e[m]; last[m + 'At'] = e.date; } else if (next[m] == null) { next[m] = e[m]; next[m + 'At'] = e.date; if (e.ov) next[m + 'Ov'] = true; } }
  return { last, next };
}
const lastOf = (no, day) => around(no, day).last;
// The next reading this one must stay below, or null.
const over = (next, m, value) => next[m] != null && !next[m + 'Ov'] && value >= next[m];
const LOCS = D.locations;
const STORE = LOCS.flatMap(at => (D.storages[at] ?? []).map(s => ({ ...s, at })));
const storesAt = loc => STORE.filter(s => s.at === loc);
const sLabel = s => s.code + ' - ' + (s.reg || s.name || s.kind);
const ENTRIES = D.entries;
const ME = D.me;

/* ----- page switch ----- */
let posted = null;
function setPage(p) {
  root.classList.toggle('manual', p === 'manual');
  document.querySelectorAll('#pages button').forEach(b => { b.classList.toggle('on', b.dataset.p === p); b.setAttribute('aria-selected', String(b.dataset.p === p)); });
  document.title = 'Diesel Issue Register · ' + (p === 'manual' ? 'Manual Entry' : 'Scan & Review');
  if (p === 'manual') { mDocs(); $('m_loc').focus(); } else renderDocs();
}
// Scan & Review is locked for now: only Manual Entry opens.
$('pages')?.addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b.disabled) setPage(b.dataset.p); });

/* =========================================== SCAN & REVIEW =========================================== */
const OVR = ['Meter replaced / reset', 'Code to be added to Equipment Master', 'Confirmed with supervisor', 'Other'];
const SHEET_OVR = ['Card total written wrong', 'Pump meter misread', 'Entries corrected after review', 'Confirmed with supervisor', 'Other'];
let LEFT = { need: 0, err: 0, sheetBad: 0 }, R = [], filter = 'all', uploaded = [], previews = [], fingerprint = '', notDuplicate = false; const ACC = {};

function renderDocs() {
  // The same three as every form: number, created on, created by.
  $('docs').innerHTML = `<div class="${posted ? '' : 'pend'}"><span>Entry No.</span><b>${posted ? esc(posted.no) : 'Auto-generated'}</b><small>${posted ? 'Posted' : 'On post'}</small></div>`
   + `<div class="${posted ? '' : 'pend'}"><span>Created On</span><b>${posted ? esc(posted.at.split(' ')[0]) : '—'}</b><small>${posted ? esc(posted.at.split(' ').slice(1).join(' ')) : '&nbsp;'}</small></div>`
   + `<div class="${posted ? '' : 'pend'}"><span>Created By</span><b>${posted ? esc(posted.by) : '—'}</b><small>&nbsp;</small></div>`;
}
$('h_loc').innerHTML = '<option value="">Select</option>' + LOCS.map(l => `<option>${esc(l)}</option>`).join('');
// A supervisor assigned to one site: its location is filled in and cannot be changed.
const LOCKED = D.held && LOCS.length === 1 ? LOCS[0] : '';
const lockLoc = id => { if (!LOCKED) return; $(id).value = LOCKED; $(id).disabled = true; $(id).title = 'Locked to your assigned site in Pulse'; };
lockLoc('h_loc');
function bowsers(selected) {
  const list = storesAt($('h_loc').value);
  $('h_bowser').innerHTML = '<option value="">Select</option>' + list.map(s => `<option value="${esc(s.code)}"${s.code === selected ? ' selected' : ''}>${esc(sLabel(s))}</option>`).join('');
  bowserHint();
}
function bowserHint() { const s = storesAt($('h_loc').value).find(x => x.code === $('h_bowser').value); $('h_bowserH').textContent = s ? 'In stock ' + lit(s.stock) + ' L' : ''; }
$('h_loc').addEventListener('change', () => { bowsers(''); summary(); });
$('h_bowser').addEventListener('change', () => { bowserHint(); summary(); });
const eqOptions = () => { $('eqList').innerHTML = VEH.filter(v => atLoc(v, $('h_loc').value)).map(v => `<option value="${esc(v.no)}">`).join(''); };
eqOptions(); $('h_loc').addEventListener('change', eqOptions);
// The Driver Master for the scanned lines: the drivers linked to the line's vehicle come first (the latest on top), then
// every other driver. A name not in the master can still be typed, and a blank name is never filled in on its own.
const PEOPLE = D.people ?? [], idsOf = new Map();
for (const [id, name] of PEOPLE) idsOf.set(name, idsOf.has(name) ? idsOf.get(name) + ', ' + id : id);
const drvOption = new Map([...$('drvList').options].map(option => [option.value, option]));
const drvList = drvOption.size ? ' list="drvList" data-smart' : '';
function driverOptions(vehicle) {
  const linked = (findVeh(vehicle)?.drvs ?? []).filter(name => drvOption.has(name));
  for (const [name, option] of drvOption) option.label = [idsOf.get(name), linked.includes(name) ? 'Drives ' + vehicle + (name === linked[0] ? ' · latest' : '') : driverVehicle.get(name) ? 'Drives ' + driverVehicle.get(name) : ''].filter(Boolean).join(' · ');
  $('drvList').replaceChildren(...linked.map(name => drvOption.get(name)), ...[...drvOption].filter(([name]) => !linked.includes(name)).map(([, option]) => option));
}
// An employee ID left in a driver box is replaced by the person's name. The Employee Master is asked when the Driver
// Master on this page does not have the ID; the box is left alone if it was changed meanwhile.
async function nameFromId(box) {
  const typed = box.value.trim(); if (!looksLikeId(typed)) return;
  let person = personById(PEOPLE, typed), asked = false;
  if (!person) try {
    const response = await fetch('/entries/fuel-issue/person.json?id=' + encodeURIComponent(typed), { headers: { Accept: 'application/json' } });
    if (response.ok) { person = (await response.json()).person; asked = true; }
  } catch { /* The save looks the ID up again. */ }
  if (!box.isConnected) { const line = R.find(row => row.op === typed); box = line && document.querySelector('#rows tr[data-i="' + line.id + '"] [data-k=op]'); }
  if (!box || box.value.trim() !== typed) return;
  if (person) { box.value = person.name; box.dispatchEvent(new Event('input', { bubbles: true })); if (box.id === 'm_drv' && $('m_drvH')) $('m_drvH').textContent = person.id + ' · from the ' + (asked ? 'Employee' : 'Driver') + ' Master'; }
  else if (asked && box.id === 'm_drv') { box.dataset.id = typed; driverNote(); }
}
// Before the line redraws itself (capture). An answer from the Employee Master comes after that, to the line's new box.
document.addEventListener('change', event => { if (event.target.matches?.('#rows [data-k=op], #mview [data-k=op], #h_driver')) nameFromId(event.target); }, true);
// Runs before the box opens its list.
document.addEventListener('focus', event => {
  if (!drvOption.size || !event.target.matches?.('#rows [data-k=op], #mview [data-k=op], #h_driver')) return;
  const line = event.target.closest('[data-i]');
  driverOptions(line ? R.find(row => row.id == line.dataset.i)?.eq : '');
}, true);

/* ---------- upload: one card or a batch of cards ---------- */
// Each chosen file is one stock card; a file marked "Same card as above" is another page of the card before it. The
// cards are read two at a time; each is then reviewed and posted on its own (all its lines or none), as one card is.
const MAX_CARDS = 20, MAX_PAGES = 4;
let picked = [], joined = new Set(), batch = [], current = null, cardFiles = [];
const cardsOf = () => { const cards = []; picked.forEach((file, i) => { if (i && joined.has(i) && cards.at(-1).length < MAX_PAGES) cards.at(-1).push(file); else cards.push([file]); }); return cards; };
function renderFiles() {
  const box = $('batchFiles'), cards = cardsOf();
  box.hidden = picked.length < 2;
  box.innerHTML = picked.map((file, i) => `<div class="bf"><span class="bf-name">${esc(file.name)}</span>${i ? `<label class="bf-join"><input type="checkbox" data-join="${i}"${joined.has(i) ? ' checked' : ''}> Same card as above</label>` : ''}</div>`).join('')
    + `<p class="bf-sum">${cards.length} card${cards.length === 1 ? '' : 's'} · ${picked.length} file${picked.length === 1 ? '' : 's'}${cards.length > MAX_CARDS ? ` · only the first ${MAX_CARDS} cards are read` : ''}</p>`;
  $('bRead').textContent = cards.length > 1 ? 'Read ' + Math.min(cards.length, MAX_CARDS) + ' cards' : 'Read Scan';
  $('drop').querySelector('b').textContent = picked.length === 1 ? picked[0].name : picked.length ? picked.length + ' files chosen' : 'Stock card';
}
$('file').addEventListener('change', e => {
  picked = [...e.target.files]; joined = new Set();
  renderFiles();
  $('bRead').disabled = !picked.length; $('upNote').textContent = ''; $('upNote').classList.remove('bad');
});
$('batchFiles').addEventListener('change', e => { const i = Number(e.target.dataset.join); if (!i) return; if (e.target.checked) joined.add(i); else joined.delete(i); renderFiles(); });
const base64 = file => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] ?? ''); r.onerror = () => reject(r.error); r.readAsDataURL(file); });
async function readOne(item) {
  item.status = 'reading'; renderBatch();
  try {
    const data = await send('/entries/fuel-issue/read-card', { pages: await Promise.all(item.files.map(base64)) });
    if (!data.read && data.duplicate) { item.status = 'posted-before'; item.duplicate = data.duplicate; item.reason = 'Already uploaded and posted'; }
    else if (!data.read) { item.status = 'failed'; item.reason = data.reason; }
    else if (batch.some(other => other !== item && other.data?.fingerprint && other.data.fingerprint === data.fingerprint)) { item.status = 'failed'; item.reason = 'The same file is chosen twice in this batch'; }
    else { item.data = data; item.status = data.duplicate ? 'duplicate' : 'ready'; }
  } catch (error) { item.status = 'failed'; item.reason = error.message; }
  renderBatch();
}
$('bRead').onclick = async () => {
  const cards = cardsOf().slice(0, MAX_CARDS);
  if (picked.some(f => f.size > 5 * 1024 * 1024)) { note('Each page must be a PDF, JPG or PNG up to 5 MB. Choose a smaller file.', true); return; }
  if (cards.some(files => files.length > MAX_PAGES)) { note('A card can have up to 4 pages.', true); return; }
  $('bRead').disabled = true;
  if (cards.length === 1) return readSingle(cards[0]);
  batch = cards.map((files, i) => ({ n: i + 1, files, name: files[0].name, status: 'waiting', previews: files.map(f => ({ url: URL.createObjectURL(f), pdf: /pdf$/i.test(f.type) })) }));
  note('Reading ' + batch.length + ' stock cards… you can start reviewing as soon as the first is read.');
  $('upPanel').hidden = true; $('batchBar').hidden = false; renderBatch();
  let next = 0;
  const worker = async () => { while (next < batch.length) await readOne(batch[next++]); };
  await Promise.all([worker(), worker()]);
  note(''); const first = batch.find(item => ['ready', 'duplicate'].includes(item.status));
  if (!current && first) openCard(first);
};
async function readSingle(files) {
  uploaded = files; cardFiles = files; note('Reading the stock card… this can take up to a minute.');
  try {
    const data = await send('/entries/fuel-issue/read-card', { pages: await Promise.all(uploaded.map(base64)) });
    if (!data.read && data.duplicate) { await sameCardNotice(data.duplicate); note('This stock card is already uploaded. Choose another card.', true); $('bRead').disabled = false; return; }
    if (!data.read) { note(data.reason, true); $('bRead').disabled = false; return; }
    fingerprint = data.fingerprint || ''; notDuplicate = false;
    if (data.duplicate) {
      if (!(await sameCardNotice(data.duplicate))) { note('Not loaded: this card reads the same as one already posted.', true); $('bRead').disabled = false; return; }
      notDuplicate = true;
    }
    previews = uploaded.map(f => ({ url: URL.createObjectURL(f), pdf: /pdf$/i.test(f.type) }));
    loadCard(data.card, previews); note('');
    toast('Card read · ' + data.card.rows.length + ' entries. Check every flagged entry against the scan.');
  } catch (error) { note(error.message, true); $('bRead').disabled = false; }
}
const STATUS = { waiting: ['Waiting', ''], reading: ['Reading…', 'busy'], ready: ['Ready to review', 'blue'], duplicate: ['Possible duplicate', 'amber'], reviewing: ['Reviewing', 'blue'],
  reviewed: ['Reviewed · ready to post', 'green'], open: ['To fix or check', 'amber'], posted: ['Posted', 'green'], 'posted-before': ['Already posted', 'red'], failed: ['Could not read', 'red'], skipped: ['Not loaded', 'red'] };
function renderBatch() {
  if (!batch.length) return;
  $('batchList').innerHTML = batch.map(item => { const [label, tone] = STATUS[item.status] ?? [item.status, ''];
    const opens = ['ready', 'duplicate', 'reviewed', 'open', 'reviewing'].includes(item.status);
    return `<div class="bc${item === current ? ' on' : ''}" role="listitem"><span class="bc-n">${item.n}</span><span class="bc-name" title="${esc(item.files.map(f => f.name).join(', '))}">${esc(item.name)}${item.files.length > 1 ? ' +' + (item.files.length - 1) : ''}</span>
      <span class="bc-info">${esc(item.posted ? item.posted.no : item.data ? (item.data.card.header?.date ? item.data.card.header.date.split('-').reverse().join('-') + ' · ' : '') + (item.data.card.header?.shift || '') + ' · ' + item.data.card.rows.length + ' entries' : item.reason ?? '')}</span>
      <span class="bc-st ${tone}">${label}</span>${opens && item !== current ? `<button type="button" class="btn" data-card="${item.n}">Review</button>` : ''}</div>`; }).join('');
  const count = status => batch.filter(item => item.status === status).length;
  $('batchSum').textContent = `${batch.length} cards · ${count('posted')} posted · ${count('reviewed')} ready to post · ${batch.filter(item => ['waiting', 'reading'].includes(item.status)).length} reading`;
  $('bPostAll').disabled = !batch.some(item => item.status === 'reviewed');
}
// What the review screen holds for a card, kept while another card is open.
const snapshot = () => ({ hdr: Object.fromEntries(['loc', 'date', 'shift', 'bowser', 'driver', 'sup', 'mo', 'mc', 'op', 'rc', 'is', 'bal'].map(k => [k, $('h_' + k).value])),
  low: [...document.querySelectorAll('#hdrPanel .field.low select, #hdrPanel .field.low input')].map(el => el.id),
  acc: { ...ACC }, rev: $('revBy').value, rows: R.map(r => ({ ...r, low: new Set(r.low) })), fingerprint, notDuplicate });
function keepCurrent() {
  if (!current || current.status === 'posted') return;
  current.snap = snapshot(); summary();
  current.status = LEFT.need || LEFT.sheetBad || !$('revBy').value.trim() ? 'open' : 'reviewed';
}
function unlockReview() {
  posted = null;
  document.querySelectorAll('#scanPage input,#scanPage select,#scanPage button').forEach(e => { e.disabled = false; });
  $('t2').classList.remove('done'); $('t3').classList.remove('done', 'on'); $('t3s').textContent = 'Stock and meter readings update';
}
async function openCard(item, { quiet = false } = {}) {
  if (item === current) return true;
  keepCurrent(); const reviewer = $('revBy').value;
  if (!item.snap && item.status === 'duplicate' && !quiet) {
    if (!(await sameCardNotice(item.data.duplicate))) { item.status = 'skipped'; item.reason = 'Reads the same as a card already posted'; renderBatch(); return false; }
  }
  current = item; unlockReview();
  if (item.snap) {
    const d = item.snap; showScans(item.previews);
    $('upPanel').hidden = true; $('hdrPanel').hidden = false; $('gridPanel').hidden = false; $('scanFoot').hidden = false;
    $('h_loc').value = d.hdr.loc; bowsers(d.hdr.bowser); eqOptions();
    Object.entries(d.hdr).forEach(([k, v]) => { if (!['loc', 'bowser'].includes(k)) $('h_' + k).value = v; });
    document.querySelectorAll('#hdrPanel .field').forEach(f => f.classList.remove('low')); d.low.forEach(id => $(id)?.closest('.field')?.classList.add('low'));
    R = d.rows.map(r => ({ ...r, low: new Set(r.low) })); for (const k of Object.keys(ACC)) delete ACC[k]; Object.assign(ACC, d.acc);
    $('revBy').value = d.rev; fingerprint = d.fingerprint; notDuplicate = d.notDuplicate; build();
  } else {
    for (const k of Object.keys(ACC)) delete ACC[k];
    fingerprint = item.data.fingerprint || ''; notDuplicate = item.status === 'duplicate';
    loadCard(item.data.card, item.previews); if (reviewer) $('revBy').value = reviewer;
  }
  item.status = 'reviewing'; renderBatch();
  if (!quiet) { $('batchBar').scrollIntoView({ behavior: 'smooth', block: 'start' }); toast('Card ' + item.n + ' · ' + R.length + ' entries. Check every flagged entry against the scan.'); }
  return true;
}
$('batchList').addEventListener('click', e => { const b = e.target.closest('[data-card]'); if (b) openCard(batch.find(item => item.n === Number(b.dataset.card))); });
$('bPostAll').onclick = async () => {
  keepCurrent(); const ready = batch.filter(item => item.status === 'reviewed');
  if (!ready.length) return;
  if (globalThis.confirmSave && !(await globalThis.confirmSave(`Post ${ready.length} reviewed card${ready.length === 1 ? '' : 's'}? Each card posts all its entries together.`))) { renderBatch(); return; }
  $('bPostAll').disabled = true; let done = 0;
  for (const item of ready) {
    current = null; await openCard(item, { quiet: true });
    if (await postCard({ quiet: true })) done++; else { item.status = 'open'; break; }
  }
  renderBatch(); toast(done + ' of ' + ready.length + ' cards posted' + (done < ready.length ? ' · the card on screen needs attention' : ''), done < ready.length);
};
function note(m, bad) { $('upNote').textContent = m || ''; $('upNote').classList.toggle('bad', Boolean(bad)); $('upNote').classList.toggle('scan-busy', /^Reading/.test(m || '')); }
const matchLoc = name => { const k = String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); return k ? LOCS.find(l => { const x = l.toLowerCase().replace(/[^a-z0-9]/g, ''); return x.includes(k) || k.includes(x.replace(/oc|ob/g, '')); }) ?? '' : ''; };
const matchBowser = (loc, written) => { const k = plate(written); if (!k) return ''; const list = storesAt(loc); return (list.find(s => plate(s.code) === k) ?? list.find(s => plate(s.reg).endsWith(k) || plate(s.code).includes(k) || plate(s.name).includes(k)))?.code ?? ''; };
function showScans(imgs) {
  $('scanBody').innerHTML = imgs.map(i => i.pdf ? `<iframe src="${i.url}" title="Scanned stock card"></iframe>` : `<img src="${i.url}" alt="Scanned stock card">`).join('');
  $('scanBody').querySelectorAll('img').forEach(im => im.onclick = () => im.classList.toggle('zoom'));
  $('layout').classList.toggle('noscan', !imgs.length);
}
function loadCard(card, imgs) {
  showScans(imgs);
  const h = card.header, loc = LOCKED || matchLoc(h.location) || ($('h_loc').value);
  $('h_loc').value = loc; bowsers(matchBowser(loc, h.bowser));
  const set = { date: h.date && h.date >= D.earliest && h.date <= D.today ? h.date : D.today, shift: h.shift || 'Morning', driver: h.driver, sup: h.supervisor,
    mo: h.pumpOpening, mc: h.pumpClosing, op: h.openingHsd, rc: h.receivedHsd, is: h.issuedHsd, bal: h.balanceHsd };
  for (const [k, v] of Object.entries(set)) $('h_' + k).value = v ?? '';
  const unclear = { location: 'loc', date: 'date', shift: 'shift', bowser: 'bowser', driver: 'driver', supervisor: 'sup', pumpOpening: 'mo', pumpClosing: 'mc', openingHsd: 'op', receivedHsd: 'rc', issuedHsd: 'is', balanceHsd: 'bal' };
  document.querySelectorAll('#hdrPanel .field').forEach(f => f.classList.remove('low'));
  for (const key of h.unclear ?? []) $('h_' + unclear[key])?.closest('.field').classList.add('low');
  if (!loc) $('h_loc').closest('.field').classList.add('low');
  // The card names another place: it may be another site's card, so the person is told before posting it here.
  if (LOCKED && h.location && matchLoc(h.location) !== LOCKED) { $('h_loc').closest('.field').classList.add('low'); toast('This card says ' + h.location + ', but you are assigned to ' + LOCKED + '. Check that it is a card of ' + LOCKED + ' before posting.', true); }
  if (!$('h_bowser').value) $('h_bowser').closest('.field').classList.add('low');
  const rowKey = { serial: 'sn', equipment: 'eq', operator: 'op', time: 'time', hmr: 'hmr', kmr: 'kmr', qty: 'qty' };
  R = card.rows.map((r, i) => ({ id: i, sn: r.serial || '', g: r.group || 'Dumpers', time: r.time || '', eq: r.equipment || '', hmr: r.hmr ?? '', kmr: r.kmr ?? '', qty: r.qty == null ? '' : String(r.qty), op: r.operator || '',
    low: new Set((r.unclear ?? []).map(k => rowKey[k]).filter(Boolean)), verified: false }));
  $('upPanel').hidden = true; $('hdrPanel').hidden = false; $('gridPanel').hidden = false; $('scanFoot').hidden = false;
  $('t1').classList.add('done'); $('t1').classList.remove('on', 'ready'); $('t2').classList.add('on', 'ready'); $('t2').disabled = false;
  build();
}

/* ---------- row rules ---------- */
function check(r) {
  const p = [], w = [], h = num(r.hmr), m = num(r.kmr), q = num(r.qty), { last: L, next: N } = around(r.eq, $('h_date').value);
  if (!r.eq) p.push('Equipment missing');
  else if (!findVeh(r.eq)) p.push('Not in Equipment Master');
  else if ($('h_loc').value && !atLoc(findVeh(r.eq), $('h_loc').value)) p.push(findVeh(r.eq).loc ? 'At ' + findVeh(r.eq).loc + ', not ' + $('h_loc').value : 'No location in Equipment Master');
  if (isNaN(q) || q <= 0) p.push('Qty missing');
  // Checked against the machine's own fuel tank capacity in the Cost Centre / Vehicle Master; no capacity there, no check.
  else if (findVeh(r.eq)?.cap > 0 && q > findVeh(r.eq).cap) p.push(`Qty above tank capacity (${fmt(findVeh(r.eq).cap, 0)} L)`);
  if (isNaN(h) && isNaN(m)) p.push('No HMR or KMR');
  if (!isNaN(h) && L.hmr != null && h <= L.hmr) p.push(`HMR below last (${fmt(L.hmr, 1)})`);
  if (!isNaN(m) && L.kmr != null && m <= L.kmr) p.push(`KMR below last (${fmt(L.kmr, 1)})`);
  if (!isNaN(h) && over(N, 'hmr', h)) p.push(`HMR above next (${fmt(N.hmr, 1)} on ${dmy(N.hmrAt)})`);
  if (!isNaN(m) && over(N, 'kmr', m)) p.push(`KMR above next (${fmt(N.kmr, 1)} on ${dmy(N.kmrAt)})`);
  if (r.eq && R.filter(x => plate(x.eq) === plate(r.eq)).length > 1) p.push('Entered twice on this sheet');
  // The same breakdown status as Manual Entry: over 24 hours needs the OTP, a newer one is only named.
  const veh = r.eq ? findVeh(r.eq) : null; r.down = veh?.down ? 'Breakdown · OTP needed' : ''; r.downNote = veh?.downNew ? 'Breakdown under 24 hrs · no OTP' : '';
  if (r.down) w.push(r.down);
  if (r.low.size) w.push('Hard to read');
  // The same filling may already be entered by hand. One still waiting with the same litres is posted from this card.
  { const same = r.eq ? ENTRIES.filter(e => !e.scanned && plate(e.veh) === plate(r.eq) && e.date === $('h_date').value && e.shift === $('h_shift').value) : [], twin = same.find(e => e.pending && D.mayPost !== false && Math.abs(e.qty - q) <= 0.01 && e.store === $('h_bowser').value);
    r.twin = twin ? 'Matches the waiting entry ' + twin.no : '';
    if (!twin && same.length) w.push('Already entered this shift: ' + same.map(e => lit(e.qty) + ' L (' + e.no + ')').join(', ')); }
  if (!r.time) w.push('Time missing');
  r.run = !isNaN(m) && L.kmr != null && m > L.kmr ? { v: m - L.kmr, u: 'km' } : (!isNaN(h) && L.hmr != null && h > L.hmr ? { v: h - L.hmr, u: 'hr' } : null);
  r.avg = r.run && q > 0 ? (r.run.u === 'km' ? { v: r.run.v / q, u: 'km/L' } : { v: q / r.run.v, u: 'L/hr' }) : null;
  r.problems = p; r.warns = w;
  r.canOverride = p.length && !p.some(x => x === 'Equipment missing' || x === 'Qty missing' || x === 'No HMR or KMR' || x === 'Entered twice on this sheet');
  if (p.length && r.override && r.canOverride) r.state = 'done';
  else { r.override = p.length ? (r.canOverride ? r.override : '') : ''; r.state = p.length ? 'err' : (w.length && !r.verified ? 'warn' : (r.verified ? 'done' : 'ok')); }
}
// The reasons offered when an entry or a sheet check is accepted. "Other" opens a box to write the remark in; a remark
// written on this card is then offered for its other entries too, so it is typed once.
const otherRemark = 'other…';
const written = list => [...new Set([...R.map(r => r.override), ...Object.values(ACC)].filter(reason => reason && (reason === 'Other' || (!OVR.includes(reason) && !SHEET_OVR.includes(reason)))))].filter(reason => !list.includes(reason));
function reasonOptions(first, list, chosen) {
  const option = reason => `<option value="${esc(reason)}"${reason === chosen ? ' selected' : ''}>${esc(reason)}</option>`, mine = written(list), fixed = list.filter(reason => reason !== 'Other');
  return `<option value="">${first}</option>${fixed.map(option).join('')}${mine.length ? `<optgroup label="Written on this card">${mine.map(option).join('')}</optgroup>` : ''}<option value="${otherRemark}">Other – write remark…</option>`;
}
// Resolves with the remark, or null when it is cancelled.
function writeRemark(title, why, before = '') {
  return new Promise(resolve => {
    const box = document.createElement('dialog'); box.className = 'fi-remark'; box.setAttribute('aria-labelledby', 'fi-remark-h');
    box.innerHTML = `<form method="dialog"><h2 id="fi-remark-h">${esc(title)}</h2>${why ? `<p>${esc(why)}</p>` : ''}<label for="fi-remark-t">Remark <span class="req">*</span></label>
      <textarea id="fi-remark-t" rows="3" maxlength="200" placeholder="Why is this correct?"></textarea><small id="fi-remark-n" aria-live="polite"></small>
      <div class="fi-remark-act"><button type="button" class="btn" data-no>Cancel</button><button type="submit" class="btn primary">Save remark</button></div></form>`;
    root.append(box);
    const input = box.querySelector('textarea'), note = box.querySelector('#fi-remark-n'); input.value = before;
    const count = () => { note.classList.remove('bad'); note.textContent = input.value.length + ' / 200'; };
    let answer = null;
    const save = () => { const text = input.value.replace(/\s+/g, ' ').trim(); if (!text) { note.classList.add('bad'); note.textContent = 'Write the remark, or press Cancel.'; input.focus(); return; } answer = text; box.close(); };
    input.addEventListener('input', count);
    input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); save(); } });
    box.querySelector('form').addEventListener('submit', event => { event.preventDefault(); save(); });
    box.querySelector('[data-no]').addEventListener('click', () => box.close());
    box.addEventListener('close', () => { box.remove(); resolve(answer); });
    count(); box.showModal(); input.focus();
  });
}
function rowHtml(r, i) {
  const c = k => r.low.has(k) ? ' low' : '';
  const st = { err: '<span class="st err">Fix</span>', warn: '<span class="st warn">Check</span>', ok: '<span class="st ok">OK</span>', done: '<span class="st done">Reviewed</span>' }[r.state];
  const why = r.override ? 'Accepted: ' + r.override + ' (' + r.problems.join(', ') + ')' : [...r.problems, ...(r.verified ? [] : r.warns.filter(x => x !== r.down)), ...(r.downNote ? [r.downNote] : []), ...(r.twin ? [r.twin] : [])].join(' · ');
  return `<tr data-i="${r.id}" class="${r.state === 'err' ? 'r-err' : ''}">
   <td class="idx">${i}</td>
   <td class="csn${c('sn')}"><input data-k="sn" value="${esc(r.sn ?? '')}" placeholder="—" aria-label="Card serial number"></td>
   <td class="${c('time')}"><input data-k="time" value="${esc(r.time)}" placeholder="hh:mm" aria-label="Time"></td>
   <td class="${c('eq')}"><input data-k="eq"${r.down ? ' class="veh-down"' : ''} value="${esc(r.eq)}" list="eqList" placeholder="Door no." aria-label="Equipment"></td>
   <td class="${c('hmr')}"><input data-k="hmr" type="number" step="any" min="0" value="${esc(r.hmr)}" aria-label="HMR"></td>
   <td class="${c('kmr')}"><input data-k="kmr" type="number" step="any" min="0" value="${esc(r.kmr)}" aria-label="KMR"></td>
   <td class="${c('qty')}"><input data-k="qty" type="number" step="any" min="0" value="${esc(r.qty)}" aria-label="Quantity"></td>
   <td class="${c('op')}"><input data-k="op" value="${esc(r.op)}" placeholder="Name" aria-label="Operator or driver"${drvList}></td>
   <td class="t n">${r.run ? fmt(r.run.v, 1) + ' ' + r.run.u : '—'}</td>
   <td class="t n">${r.avg ? fmt(r.avg.v, 2) + ' ' + r.avg.u : '—'}</td>
   <td class="t">${st}${r.down ? `<span class="st err bd">${r.down}</span>` : ''}<span class="why">${esc(why)}</span></td>
   <td class="t">${r.problems.length ? (r.canOverride ? `<select class="ovr" data-o title="Accept with reason">${reasonOptions('Accept…', OVR, r.override)}</select>` : '<span class="why">Fill or delete</span>')
     : (r.state === 'warn' || r.state === 'done' ? `<button type="button" class="vbtn ${r.verified ? 'on' : ''}" data-v>${r.verified ? '✓ Done' : 'Confirm'}</button>` : '')}</td>
   <td class="del"><button type="button" data-x aria-label="Delete">×</button></td></tr>`;
}
function build() {
  // A card or draft sets the location by itself, so the vehicles offered are those of that location.
  eqOptions(); R.forEach(check);
  let html = '', n = 0; const groups = [...new Set(R.map(r => r.g))];
  groups.forEach(g => { const list = R.filter(r => r.g === g); const s = list.reduce((a, r) => a + (num(r.qty) || 0), 0);
    html += `<tr class="grp"><td colspan="13">${esc(g)}<span>${list.length} entries · ${lit(s)} L</span></td></tr>`;
    list.forEach(r => html += rowHtml(r, ++n)); });
  $('rows').innerHTML = html;
  applyFilter(); summary(); if (typeof renderManual === 'function') renderManual();
}
// Taking out the row being typed in fires its change once more; that second call has nothing left to redraw.
let redrawing = false;
function refreshRow(r) { if (redrawing) return; check(r); const tr = document.querySelector(`tr[data-i="${r.id}"]`); const i = tr.cells[0].textContent;
  const tmp = document.createElement('tbody'); tmp.innerHTML = rowHtml(r, i); redrawing = true; try { tr.replaceWith(tmp.firstElementChild); } finally { redrawing = false; } }
$('rows').addEventListener('input', e => { const k = e.target.dataset.k; if (!k) return; const r = R.find(x => x.id == e.target.closest('tr').dataset.i);
  r[k] = e.target.value.trim(); r.low.delete(k); r.verified = false; e.target.closest('td').classList.remove('low'); });
$('rows').addEventListener('change', e => { if (!e.target.dataset.k) return; const tr = e.target.closest('tr'), r = R.find(x => x.id == tr.dataset.i);
  if (e.target.dataset.k === 'eq') build(); else { refreshRow(r); summary(); applyFilter(); } });
$('rows').addEventListener('change', async e => { if (!e.target.matches('[data-o]')) return; const r = R.find(x => x.id == e.target.closest('tr').dataset.i);
  let reason = e.target.value; const custom = reason === otherRemark;
  if (custom) reason = await writeRemark('Remark for ' + (r.eq || 'this entry'), r.problems.join(' · '), OVR.includes(r.override) ? '' : r.override) ?? r.override ?? '';
  // The card may have been closed or the entry deleted while the box was open.
  if (!R.includes(r)) return;
  r.override = reason; if (custom) R.forEach(row => { if (row.problems?.length) refreshRow(row); }); else refreshRow(r);
  summary(); applyFilter(); if (custom) document.querySelector(`#rows tr[data-i="${r.id}"] [data-o]`)?.focus(); });
$('rows').addEventListener('click', e => { const tr = e.target.closest('tr[data-i]'); if (!tr) return; const r = R.find(x => x.id == tr.dataset.i);
  if (e.target.closest('[data-v]')) { r.verified = !r.verified; refreshRow(r); summary(); applyFilter(); }
  if (e.target.closest('[data-x]')) { R = R.filter(x => x !== r); build(); toast(`Entry ${r.eq || '(blank)'} removed`); } });
$('bAdd').onclick = () => { const g = $('addGrp').value;
  R.push({ id: Date.now(), sn: '', g, time: '', eq: '', hmr: '', kmr: '', qty: '', op: '', low: new Set(), verified: false }); build(); };
$('filters').onclick = e => { const b = e.target.closest('button'); if (!b) return; filter = b.dataset.f; document.querySelectorAll('#filters button').forEach(x => x.classList.toggle('on', x === b)); applyFilter(); };
function applyFilter() { document.querySelectorAll('#rows tr[data-i]').forEach(tr => { const r = R.find(x => x.id == tr.dataset.i);
  const need = r.state === 'err' || r.state === 'warn'; tr.classList.toggle('hide', filter === 'need' ? !need : filter === 'ok' ? need : false); });
  document.querySelectorAll('#rows tr.grp').forEach(g => { let n = g.nextElementSibling, any = false; while (n && !n.classList.contains('grp')) { if (n.dataset.i && !n.classList.contains('hide')) any = true; n = n.nextElementSibling; } g.classList.toggle('hide', !any); }); }

/* ---------- sheet checks ---------- */
$('checks').addEventListener('change', async e => { const k = e.target.dataset.acc; if (!k) return;
  let reason = e.target.value; const custom = reason === otherRemark, card = R;
  if (custom) { const check = e.target.closest('.chk'); reason = await writeRemark('Remark for ' + check.querySelector('span').textContent, check.querySelector('small').textContent, SHEET_OVR.includes(ACC[k]) ? '' : ACC[k]) ?? ACC[k] ?? ''; }
  if (custom && R !== card) return;
  if (reason) ACC[k] = reason; else delete ACC[k];
  if (custom) { R.forEach(row => { if (row.problems?.length) refreshRow(row); }); applyFilter(); } summary(); });
['mo', 'mc', 'op', 'rc', 'is', 'bal', 'driver', 'sup', 'date', 'shift'].forEach(k => $('h_' + k).addEventListener('input', () => { $('h_' + k).closest('.field').classList.remove('low'); summary(); }));
function summary() {
  const v = k => num($('h_' + k).value), tot = R.reduce((a, r) => a + (num(r.qty) || 0), 0);
  $('totQty').textContent = lit(tot);
  const meter = v('mc') - v('mo'), C = [];
  let ci = 0; const mk = (t, val, ok, msg) => { const k = 'c' + (ci++); if (ok) delete ACC[k]; const a = !ok && ACC[k];
    C.push(`<div class="chk ${ok ? 'ok' : a ? 'acc' : 'bad'}"><span>${t}</span><b>${val}</b><small>${ok ? '✓ Matches' : msg}</small>${ok ? '' : `<select data-acc="${k}" aria-label="Accept difference">${reasonOptions('Accept difference…', SHEET_OVR, a)}</select>`}</div>`); };
  mk('Opening + Received', fmt(v('op') + (v('rc') || 0)), Math.abs(v('op') + (v('rc') || 0) - (v('bal') + v('is'))) < 0.01, `≠ Balance + Issued (${fmt(v('bal') + v('is'))})`);
  mk('Pump meter (Closing − Opening)', lit(meter) + ' L', Math.abs(meter - v('is')) < 0.5, `≠ Issued as written (${lit(v('is'))} L)`);
  mk('Total of entries', lit(tot) + ' L', Math.abs(tot - v('is')) < 0.5, `≠ Issued as written (${lit(v('is'))} L) · diff ${lit(tot - v('is'))}`);
  mk('Entries total vs pump meter', lit(tot - meter) + ' L', Math.abs(tot - meter) < 0.5, 'Difference — find missing or wrong entry');
  $('checks').innerHTML = C.join('');
  const need = R.filter(r => r.state === 'err' || r.state === 'warn').length, err = R.filter(r => r.state === 'err').length, sheetBad = $('checks').querySelectorAll('.chk.bad').length;
  $('cAll').textContent = R.length; $('cNeed').textContent = need; $('cOk').textContent = R.length - need;
  $('footSum').innerHTML = `<span>Entries <b>${R.length}</b></span><span>Issued <b>${lit(tot)} L</b></span><span>To fix <b class="${err ? 'red' : ''}">${err}</b></span><span>To check <b class="${need - err ? 'amber' : ''}">${need - err}</b></span><span>Sheet checks <b class="${sheetBad ? 'red' : 'green'}">${sheetBad ? sheetBad + ' not matching' : 'OK'}</b></span>`;
  $('t2s').textContent = need || sheetBad ? `${need} entries · ${sheetBad} sheet checks pending` : 'All entries reviewed';
  $('bPost').disabled = !!posted || !R.length; LEFT = { need, err, sheetBad };
  renderDocs();
}

/* ---------- post ---------- */
$('bPost').onclick = () => postCard();
async function postCard({ quiet = false } = {}) {
  if (!R.length) { toast('Read a stock card first'); return false; }
  if (LEFT.need || LEFT.sheetBad) {
    const parts = []; if (LEFT.err) parts.push(`${LEFT.err} red “Fix” entr${LEFT.err > 1 ? 'ies' : 'y'} (correct it, choose a reason in “Accept…”, or delete with ×)`);
    if (LEFT.need - LEFT.err) parts.push(`${LEFT.need - LEFT.err} amber “Check” entr${LEFT.need - LEFT.err > 1 ? 'ies' : 'y'} (click Confirm)`);
    if (LEFT.sheetBad) parts.push(`${LEFT.sheetBad} sheet check${LEFT.sheetBad > 1 ? 's' : ''} (choose “Accept difference…”)`);
    toast('Before posting, resolve: ' + parts.join(' · '), true);
    if (LEFT.need) { document.querySelector('#filters button[data-f=need]').click();
      const first = document.querySelector('#rows tr.r-err:not(.hide), #rows tr[data-i]:not(.hide)');
      if (first) { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); first.style.outline = '2px solid var(--blue)'; setTimeout(() => first.style.outline = '', 2500); } }
    else $('checks').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false; }
  const missing = [['h_loc', 'Select the location'], ['h_date', 'Enter the date'], ['h_bowser', 'Select the bowser (storage)'], ['h_sup', 'Enter the supervisor']].find(([id]) => !$(id).value.trim());
  if (missing) { $(missing[0]).focus(); $(missing[0]).closest('.field').classList.add('low'); toast(missing[1] + ' in Sheet Details.'); return false; }
  const by = $('revBy').value.trim(); if (!by) { $('revBy').focus(); $('revBy').style.borderColor = 'var(--red)'; toast('Enter your name in Reviewed by'); return false; }
  const n = v => v === '' || v == null || isNaN(Number(v)) ? undefined : Number(v);
  const sheet = { bowser: $('h_bowser').value, bowserDriver: $('h_driver').value.trim(), supervisor: $('h_sup').value.trim(), pumpOpening: n($('h_mo').value), pumpClosing: n($('h_mc').value),
    openingHsd: n($('h_op').value), receivedHsd: n($('h_rc').value), issuedHsd: n($('h_is').value), balanceHsd: n($('h_bal').value), accepted: { ...ACC } };
  const rows = R.map(r => Object.fromEntries(Object.entries({ location: $('h_loc').value, shift: $('h_shift').value, vehicle: r.eq, driver: r.op || undefined, kmr: n(r.kmr), hmr: n(r.hmr),
    storage: $('h_bowser').value, litres: n(r.qty), cardSerial: r.sn || undefined, flags: [...(r.problems ?? []), ...(r.warns ?? [])].join(' · ') || undefined, time: r.time || undefined, group: r.g, override: r.override || undefined, reviewedBy: by }).filter(([, v]) => v !== undefined)));
  if (!quiet && globalThis.confirmSave && !(await globalThis.confirmSave(`Post ${rows.length} entries from this card?`))) return false;
  $('bPost').disabled = true; toast('Posting ' + rows.length + ' entries…');
  try {
    let done;
    // The scan pages go with the card, so the posted card can be viewed and exported with its scan.
    const files = current ? current.files : cardFiles, scans = [];
    for (const f of files.slice(0, 4)) { try { scans.push({ name: f.name, mime: f.type, data: await base64(f) }); } catch { /* the page is left out */ } }
    const post = () => withBreakdownOtp(otp => send('/entries/fuel-issue/register', { actor, day: $('h_date').value, sheet: { ...sheet, cardHash: fingerprint || undefined }, rows, notDuplicate, scans, ...otp }), R.filter(r => r.down).map(r => r.eq).join(', ') || 'a vehicle on this card');
    try { done = await post(); }
    catch (error) {
      if (!error.duplicate) throw error;
      if (quiet || !(await sameCardNotice(error.duplicate))) { $('bPost').disabled = false; toast('Not posted: this card is already posted.', true); return false; }
      notDuplicate = true;
      done = await post();
    }
    posted = { no: done.first === done.last ? done.first : done.first + ' – ' + done.last, at: stamp(done.at), by };
    for (const e of done.entries) ENTRIES.unshift(e);
    const s = STORE.find(x => x.at === $('h_loc').value && x.code === $('h_bowser').value); if (s) { s.stock = +(s.stock - done.litres).toFixed(2); takeFifo(s, done.litres); }
    document.querySelectorAll('#scanPage input,#scanPage select,#scanPage button').forEach(e => { if (!e.closest('#filters') && !e.closest('#batchBar') && e.id !== 'bReset') e.disabled = true; });
    $('t2').classList.add('done'); $('t2').classList.remove('on', 'ready'); $('t3').classList.add('done', 'on'); $('t3s').textContent = 'Posted · ' + posted.at;
    try { localStorage.removeItem(DKEY); } catch { /* nothing kept */ }
    summary(); toast(`Posted ${done.count} entries · ${lit(done.litres)} L issued from bowser ${$('h_bowser').value}`);
    if (done.held) toast(`Sent ${done.count} entries for posting · ${lit(done.litres)} L. The office posts them from Pending for Posting.`, true);
    else if (done.matched) toast(`Posted ${done.count} entries. ${done.matched} of them were already waiting and were not added twice.`, true);
    if (done.ref) { $('t3s').innerHTML = esc((done.held ? 'Sent for posting · ' : 'Posted · ') + posted.at) + ` · <a href="/entries/fuel-issue/card/${esc(done.ref)}" target="_blank" rel="noopener">View card</a> · <a href="/entries/fuel-issue/card/${esc(done.ref)}.pdf">PDF</a>`; }
    if (current) {
      current.status = 'posted'; current.posted = posted; current.snap = null; renderBatch();
      const next = batch.find(item => ['ready', 'duplicate', 'open', 'reviewed'].includes(item.status));
      if (next && !quiet) toast(`Card ${current.n} posted · ${done.count} entries. Next: card ${next.n} — click Review.`);
    }
    return true;
  } catch (error) { $('bPost').disabled = false; toast(error.message, true); return false; }
}
/* ---------- manual view: the card's lines one by one in the Manual Entry layout, edited in place ---------- */
var manualView = false;
function renderManual() {
  const box = $('mview'); if (!manualView) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = R.map((r, i) => { const v = findVeh(r.eq), L = lastOf(r.eq, $('h_date').value), tone = { err: 'err', warn: 'warn', ok: 'ok', done: 'done' }[r.state] ?? 'ok';
    return `<article class="mv-card ${tone}" data-i="${r.id}"><header><b>${i + 1}</b><span>Card S.No. ${esc(r.sn || '—')}</span><span class="st ${tone === 'done' ? 'done' : tone}">${{ err: 'Fix', warn: 'Check', ok: 'OK', done: 'Reviewed' }[tone]}</span>${r.down ? `<span class="st err">${r.down}</span>` : ''}
      <small>${esc([...(r.problems ?? []), ...(r.verified ? [] : (r.warns ?? []).filter(x => x !== r.down)), ...(r.downNote ? [r.downNote] : []), ...(r.twin ? [r.twin] : [])].join(' · '))}</small></header>
      <div class="mv-grid"><label>Vehicle No.<input data-k="eq"${r.down ? ' class="veh-down"' : ''} value="${esc(r.eq)}" list="eqList"></label><label>Time<input data-k="time" value="${esc(r.time)}" placeholder="hh:mm"></label>
      <label>Operator / Driver<input data-k="op" value="${esc(r.op)}"${drvList}></label><label>HMR (Closing)<input data-k="hmr" type="number" step="any" min="0" value="${esc(r.hmr)}"></label>
      <label>KMR (Closing)<input data-k="kmr" type="number" step="any" min="0" value="${esc(r.kmr)}"></label><label>Diesel Quantity (L)<input data-k="qty" type="number" step="any" min="0" value="${esc(r.qty)}"></label></div>
      <p class="mv-info">${v ? esc([v.type, v.name, v.loc ? 'at ' + v.loc : '', v.cap ? 'tank ' + fmt(v.cap, 0) + ' L' : ''].filter(Boolean).join(' · ')) : 'Not found in the Equipment Master'}${L.hmr != null || L.kmr != null ? ' · last ' + [L.hmr != null ? 'HMR ' + fmt(L.hmr, 1) : '', L.kmr != null ? 'KMR ' + fmt(L.kmr, 1) : ''].filter(Boolean).join(', ') : ''}${r.run ? ' · run ' + fmt(r.run.v, 1) + ' ' + r.run.u : ''}${r.avg ? ' · ' + fmt(r.avg.v, 2) + ' ' + r.avg.u : ''}</p></article>`; }).join('');
}
$('mview').addEventListener('change', e => { const k = e.target.dataset.k; if (!k) return; const r = R.find(x => x.id == e.target.closest('[data-i]').dataset.i);
  r[k] = e.target.value.trim(); r.low.delete(k); r.verified = false; build(); });
$('bView').onclick = () => { manualView = !manualView; $('bView').setAttribute('aria-pressed', String(manualView)); $('bView').textContent = manualView ? 'Table view' : 'Manual view';
  document.querySelector('#gridPanel .table-wrap').hidden = manualView; build(); };
$('bScan').onclick = () => { const l = $('layout'); l.classList.toggle('hidescan'); $('bScan').textContent = l.classList.contains('hidescan') ? 'Show scan' : 'Hide scan'; };
$('revBy').addEventListener('input', () => $('revBy').style.borderColor = '');
const DKEY = 'dieselIssueDraft:' + (D.scope || actor);
$('bDraft').onclick = () => {
  if (!R.length) { toast('Nothing to save yet'); return; }
  const hdr = {}; ['loc', 'date', 'shift', 'bowser', 'driver', 'sup', 'mo', 'mc', 'op', 'rc', 'is', 'bal'].forEach(k => hdr[k] = $('h_' + k).value);
  const d = { hdr, acc: ACC, rev: $('revBy').value, rows: R.map(r => ({ ...r, low: [...r.low], problems: undefined, warns: undefined, run: undefined, avg: undefined })), at: stamp() };
  try { localStorage.setItem(DKEY, JSON.stringify(d)); toast('Draft saved on this computer · ' + d.at + '. The scan image is not kept; keep the card to check against.'); } catch { toast('Could not save the draft in this browser.'); }
};
function resumeDraft() {
  let d; try { d = JSON.parse(localStorage.getItem(DKEY)); } catch { /* none */ }
  if (!d) { toast('No saved draft found'); return; }
  loadCard({ header: {}, rows: [] }, []);
  $('h_loc').value = d.hdr.loc; bowsers(d.hdr.bowser);
  Object.entries(d.hdr).forEach(([k, v]) => { if (!['loc', 'bowser'].includes(k)) $('h_' + k).value = v; });
  document.querySelectorAll('#hdrPanel .field').forEach(f => f.classList.remove('low'));
  R = d.rows.map(r => ({ ...r, low: new Set(r.low) })); Object.assign(ACC, d.acc); $('revBy').value = d.rev || ''; build();
  toast('Draft from ' + d.at + ' resumed');
}
try { if (localStorage.getItem(DKEY)) { const b = document.createElement('button'); b.className = 'btn'; b.type = 'button'; b.textContent = 'Resume saved draft'; b.id = 'resumeBtn'; b.onclick = resumeDraft; $('bRead').after(b); } } catch { /* storage unavailable */ }
$('bReset').onclick = () => { if (confirm('Discard this sheet and start again?')) location.reload(); };
renderDocs();

/* =========================================== MANUAL ENTRY =========================================== */
let mStore = null, mShift = '', mLastNo = null;
// A saved entry opened with Edit: the form is filled with it, and nothing changes until it is saved.
const EDIT = D.edit ?? null;
// The remark chosen for this entry: one from the list, or what was written for Other. It lets a reading that is missing or
// out of order be saved; the vehicle itself is let through only by a remark that is not about its meter.
const whyOther = () => $('m_why').value === 'Other', reasonOf = () => whyOther() ? $('m_rm').value.trim() : $('m_why').value;
const aboutMeter = ['No meter on this vehicle', 'Meter not working', 'Meter replaced / reset'];
function setWhy(value) { const s = $('m_why'); if (s.value === value) return; s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); }
let excused = [];
const V = () => findVeh($('m_veh').value);
const RD = () => ({ kmr: num($('m_kmr').value), hmr: num($('m_hmr').value) });
function inShift(e) { return e.loc === $('m_loc').value && e.date === $('m_date').value && e.shift === mShift; }
function mDocs() {
  if (EDIT) { const [date, ...time] = stamp(EDIT.at).split(' ');
    $('docs').innerHTML = `<div><span>Entry No.</span><b>${esc(EDIT.no)}</b><small>Editing · not changed until saved</small></div><div><span>Created On</span><b>${esc(date)}</b><small>${esc(time.join(' '))}</small></div><div><span>Created By</span><b>${esc(EDIT.by || '—')}</b><small>&nbsp;</small></div>`; return; }
  // The same three as every form; Created By stays blank until the entry is saved.
  $('docs').innerHTML = `<div class="${mLastNo ? '' : 'pend'}"><span>Entry No.</span><b>${mLastNo ? esc(mLastNo.no) : 'Auto-generated'}</b><small>${mLastNo ? 'Saved' : 'On save'}</small></div>`
   + `<div class="${mLastNo ? '' : 'pend'}"><span>Created On</span><b>${mLastNo ? esc(mLastNo.at.split(' ')[0]) : '—'}</b><small>${mLastNo ? esc(mLastNo.at.split(' ').slice(1).join(' ')) : '&nbsp;'}</small></div>`
   + `<div class="${mLastNo ? '' : 'pend'}"><span>Created By</span><b>${mLastNo ? esc(ME.name) : '—'}</b><small>${mLastNo ? esc([ME.code, D.role].filter(Boolean).join(' · ')) : '&nbsp;'}</small></div>`
   // The Consumption voucher Pulse posted with the saved issue, as on the saved record.
   + (mLastNo?.voucher ? `<div><span>Consumption Voucher No.</span><b><a href="/entries/record/${esc(mLastNo.voucher.id)}" target="_blank" rel="noopener">${esc(mLastNo.voucher.no)}</a></b><small>Consumption · Inventory Cr</small></div>` : '');
}
$('m_loc').innerHTML = '<option value="">Select</option>' + LOCS.map(l => `<option>${esc(l)}</option>`).join('');
lockLoc('m_loc');
/* Type-ahead lists: as letters or numbers are typed, the list under the box shows only the matching entries.
   Every typed word must appear in the door no., registration, type or name, ignoring spaces and dashes; entries
   that start with the typed text come first. Arrow keys move, Enter or a click picks, Esc closes. */
function typeahead(input, items, id) {
  const list = document.createElement('div'); list.className = 'ta-list'; list.id = id; list.setAttribute('role', 'listbox'); list.hidden = true;
  input.after(list); input.parentElement.classList.add('ta');
  let shown = [], at = -1;
  const key = text => String(text ?? '').toLowerCase().replace(/[\s\-./]+/g, '');
  const close = () => { list.hidden = true; at = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const mark = () => [...list.children].forEach((node, i) => { node.classList.toggle('on', i === at); if (i === at) { node.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', node.id); } });
  function open() {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean).map(key), typed = key(input.value);
    const all = items();
    if (!all.length) { close(); return; }
    const found = all.filter(item => words.every(word => item.find.includes(word)) || Boolean(globalThis.dieselSmart?.match(item.find + ' ' + item.value, input.value)));
    found.sort((a, b) => Number(!(typed && key(b.value).startsWith(typed))) - Number(!(typed && key(a.value).startsWith(typed))) || Number(Boolean(a.off)) - Number(Boolean(b.off)));
    shown = found.slice(0, 60);
    list.innerHTML = shown.length ? shown.map((item, i) => `<div class="ta-item${item.off ? ' off' : ''}${item.warn ? ' warn' : ''}" id="${id}-${i}" role="option"${item.off ? ' aria-disabled="true"' : ''}><b>${esc(item.value)}</b>${item.note ? `<small>${esc(item.note)}</small>` : ''}${item.off ? `<em>${esc(item.off)}</em>` : ''}${item.warn ? `<em class="ta-warn">${esc(item.warn)}</em>` : ''}</div>`).join('')
      + (found.length > shown.length ? `<div class="ta-more">${found.length - shown.length} more · keep typing to narrow</div>` : '')
      : `<div class="ta-more">No match for “${esc(input.value.trim())}”</div>`;
    at = shown.findIndex(item => !item.off && input.value.trim()); list.hidden = false; input.setAttribute('aria-expanded', 'true'); mark();
  }
  function pick(i) {
    const item = shown[i]; if (!item || item.off) return false;
    input.value = item.value; close(); input.dispatchEvent(new Event('input', { bubbles: true })); return true;
  }
  input.addEventListener('focus', open); input.addEventListener('click', () => { if (list.hidden) open(); });
  input.addEventListener('input', event => { if (event.isTrusted) open(); });
  input.addEventListener('blur', () => setTimeout(close, 120));
  list.addEventListener('mousedown', event => { event.preventDefault(); const node = event.target.closest('.ta-item'); if (node) pick([...list.children].indexOf(node)); });
  // Runs before Enter moves to the next box, so Enter first fills the highlighted entry and then moves on.
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); if (list.hidden) { open(); return; }
      const step = event.key === 'ArrowDown' ? 1 : -1; let next = at;
      for (let n = 0; n < shown.length; n++) { next = (next + step + shown.length) % shown.length; if (!shown[next].off) break; }
      at = next; mark();
    } else if (event.key === 'Escape') { if (!list.hidden) { event.preventDefault(); close(); } }
    else if (event.key === 'Enter') { if (!list.hidden && at >= 0) pick(at); else close(); }
    else if (event.key === 'Tab') { if (!list.hidden && at >= 0 && input.value.trim()) pick(at); close(); }
  }, true);
}
// A vehicle under breakdown in BDMS for more than 24 hours shows in red; it can be picked, and saving it needs an OTP from
// the Indent approvers. A newer breakdown is only named.
typeahead($('m_veh'), () => VEH.filter(v => atLoc(v, $('m_loc').value)).map(v => ({ value: v.no, note: [v.type, v.reg, v.downNew ? 'Breakdown under 24 hrs · no OTP' : ''].filter(Boolean).join(' · '), warn: v.down ? 'Breakdown · OTP needed' : '',
  find: [v.no, v.reg, v.type].join(' ').toLowerCase().replace(/[\s\-./]+/g, '') })), 'm_vehTa');
// The drivers the Driver Master links to the chosen vehicle, the latest first. A vehicle with none: the name is typed.
// An employee ID can be typed instead: everyone in the Driver Master is then searched by ID, the exact one first.
const squash = text => String(text ?? '').toLowerCase().replace(/[\s\-./]+/g, '');
typeahead($('m_drv'), () => {
  const typed = $('m_drv').value.trim(), linked = (V()?.drvs ?? []).map((name, i) => ({ value: name, note: i === 0 ? 'Latest' : '', find: squash(name) }));
  if (!/\d/.test(typed)) return linked;
  const exact = personById(PEOPLE, typed), rest = PEOPLE.filter(([id]) => id !== exact?.id && squash(id).includes(squash(typed)));
  return [...(exact ? [[exact.id, exact.name]] : []), ...rest].map(([id, name]) => ({ value: name, note: id, find: squash(id) + squash(typed) }));
}, 'm_drvTa');

function setShift(s) { mShift = s; document.querySelectorAll('#m_shift button').forEach(b => { b.classList.toggle('on', b.dataset.s === s); b.setAttribute('aria-checked', b.dataset.s === s); }); clr($('m_shift')); renderList(); stockInfo(); }
setShift(new Date().getHours() < 14 ? 'Morning' : 'Evening');
$('m_shift').onclick = e => { const b = e.target.closest('button'); if (b) setShift(b.dataset.s); $('m_shift').focus(); };
$('m_shift').addEventListener('keydown', e => { const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) { e.preventDefault(); setShift(mShift === 'Morning' ? 'Evening' : 'Morning'); }
  else if (k === 'm') { e.preventDefault(); setShift('Morning'); }
  else if (k === 'e') { e.preventDefault(); setShift('Evening'); }
  else if (k === 'enter') nextOnEnter(e); });

/* ----- vehicle & reading ----- */
// The last readings before the chosen date, under the two reading boxes.
function readingHints() {
  const v = V(), L = v ? lastOf(v.no, $('m_date').value) : {}; clr($('m_kmr')); clr($('m_hmr'));
  $('m_kmrH').innerHTML = L.kmr != null ? `Last <b>${fmt(L.kmr, 1)}</b> · ${esc(dmy(L.kmrAt))}` : '&nbsp;';
  $('m_hmrH').innerHTML = L.hmr != null ? `Last <b>${fmt(L.hmr, 1)}</b> · ${esc(dmy(L.hmrAt))}` : '&nbsp;';
}
function onVehicle() {
  const v = V(); clr($('m_veh')); twice();
  if (v?.down) toast(v.no + ' is under breakdown in BDMS for more than 24 hours. Saving it sends an OTP on Telegram to the Indent approvers.', true);
  $('m_veh').classList.toggle('veh-down', Boolean(v?.down));
  if (v && v.drv && (!$('m_drv').value || $('m_drv').dataset.auto)) { $('m_drv').value = v.drv; $('m_drv').dataset.auto = '1'; }
  else if ($('m_drv').dataset.auto && !v?.drv) { $('m_drv').value = ''; delete $('m_drv').dataset.auto; }
  // No driver linked to the vehicle in the Driver Master: the name is typed by hand.
  $('m_drv').placeholder = v && !(v.drvs ?? []).length ? 'Type the employee ID or name' : 'Fills from vehicle, or type the ID';
  driverNote();
  $('m_vehH').innerHTML = v ? `<b>${esc(v.type || v.name || 'Equipment Master')}</b>${v.loc ? ' · ' + esc(v.loc) : ''}` : '&nbsp;';
  readingHints();
  calc();
}
['m_kmr', 'm_hmr'].forEach(k => $(k).addEventListener('input', () => { clr($('m_kmr')); clr($('m_hmr')); calc(); }));
// Another vehicle: the remark chosen for the last one does not carry over.
$('m_veh').addEventListener('input', () => { setWhy(''); onVehicle(); });
$('m_why').addEventListener('change', () => { ['m_veh', 'm_kmr', 'm_hmr', 'm_rm'].forEach(k => clr($(k))); $('m_whyH').innerHTML = '&nbsp;'; $('m_rm').placeholder = whyOther() ? 'Write the remark' : 'Optional'; if (whyOther() && document.activeElement?.closest?.('.field')?.contains($('m_why'))) $('m_rm').focus(); });
$('m_rm').addEventListener('input', () => clr($('m_rm')));
$('m_drv').addEventListener('input', () => { delete $('m_drv').dataset.auto; delete $('m_drv').dataset.id; clr($('m_drv')); driverNote(); });
$('m_drv').addEventListener('change', () => nameFromId($('m_drv')));
// A driver the Driver Master links to another vehicle is allowed, with a warning.
function driverNote() {
  const v = V(), name = $('m_drv').value.trim(), other = name && driverVehicle.get(name), note = $('m_drvH');
  if (!note) return;
  const person = personById(PEOPLE, name), missing = $('m_drv').dataset.id;
  if (person) note.textContent = person.id + ' · ' + person.name;
  else if (missing) note.innerHTML = '<span class="warn">⚠ No one has employee ID ' + esc(missing) + ' in the Driver or Employee Master. Check it, or type the name.</span>';
  else if (v && !(v.drvs ?? []).length && !name) note.textContent = 'No driver linked to ' + v.no + ' in the Driver Master';
  else if (v && other && other !== v.no && !(v.drvs ?? []).includes(name)) note.innerHTML = '<span class="warn">⚠ ' + esc(name) + ' drives ' + esc(other) + ' in the Driver Master</span>';
  else note.textContent = '';
}
// Another location: a vehicle of the earlier one is cleared, since only this location's vehicles are offered.
$('m_loc').addEventListener('change', () => { const v = V(); if (v && !atLoc(v, $('m_loc').value)) { $('m_veh').value = ''; onVehicle(); } });
function setInfo(id, txt) { const b = $(id); b.innerHTML = txt || '—'; b.classList.toggle('dim', !txt); b.title = b.textContent; }
function calc() {
  const v = V(), q = num($('m_qty').value); let last = '', run = '', avg = '';
  if (v) { const r = RD(), L = lastOf(v.no, $('m_date').value), parts = [], av = [];
    last = [L.kmr != null ? fmt(L.kmr, 1) + ' km' : '', L.hmr != null ? fmt(L.hmr, 1) + ' hr' : ''].filter(Boolean).join(' · ');
    if (!isNaN(r.kmr) && L.kmr != null && r.kmr > L.kmr) { const d = r.kmr - L.kmr; parts.push(fmt(d, 1) + ' km'); if (q > 0) av.push(fmt(d / q, 2) + ' km/L'); }
    if (!isNaN(r.hmr) && L.hmr != null && r.hmr > L.hmr) { const d = r.hmr - L.hmr; parts.push(fmt(d, 1) + ' hr'); if (q > 0) av.push(fmt(q / d, 2) + ' L/hr'); }
    run = parts.join(' · '); avg = av.join(' · '); }
  setInfo('m_last', last); setInfo('m_run', run); setInfo('m_avg', avg); stockInfo();
}
// The rate of an issue: the GRN lots in the bowser, oldest first, as saving takes them.
function fifo(lots, litres) {
  let left = litres, qty = 0, value = 0;
  for (const lot of lots ?? []) { const take = Math.min(lot.qty, Math.max(left, 0)); if (take > 0) { qty += take; value += take * lot.rate; left -= take; } }
  return { qty, value: Math.round(value * 100) / 100, rate: qty ? Math.round(value / qty * 100) / 100 : 0, short: Math.max(0, left) };
}
function takeFifo(s, litres) { let left = litres; for (const lot of s.lots ?? []) { const take = Math.min(lot.qty, Math.max(left, 0)); lot.qty = +(lot.qty - take).toFixed(4); left -= take; } s.lots = (s.lots ?? []).filter(lot => lot.qty > 0); }
function price() {
  const s = mStore, q = num($('m_qty').value);
  if (!s || !(q > 0)) { $('m_rate').value = ''; $('m_amt').value = ''; $('m_rateH').innerHTML = s && s.lots?.[0] ? `Next lot <b>${fmt(s.lots[0].rate)}</b>` : '&nbsp;'; return; }
  const p = fifo(s.lots, q);
  $('m_rate').value = p.qty ? fmt(p.rate) : ''; $('m_amt').value = p.qty ? fmt(p.value) : '';
  $('m_rateH').innerHTML = p.qty ? '' : 'No GRN stock';
}
function stockInfo() { const s = mStore, q = num($('m_qty').value) || 0; price();
  if (!s) { ['m_stk', 'm_aft', 'm_shi'].forEach(k => setInfo(k, '')); return; }
  const sh = ENTRIES.filter(e => inShift(e) && e.store === s.code).reduce((a, e) => a + e.qty, 0), af = s.stock - q;
  setInfo('m_stk', fmt(s.stock, 1) + ' L'); setInfo('m_aft', fmt(af, 1) + ' L'); $('m_aft').classList.toggle('neg', af < 0); setInfo('m_shi', lit(sh) + ' L'); }
$('m_qty').addEventListener('input', () => { clr($('m_qty')); calc(); });

/* ----- storage location: type bowser door no. (B12) → picks "B12 - MH34BZ4428" ----- */
let cbIdx = -1, cbList = [];
function stoMatches(t) { t = t.trim().toUpperCase(); const base = $('m_loc').value ? storesAt($('m_loc').value) : STORE.filter(s => s.listed);
  if (!t) return base;
  const a = base.filter(s => s.code.toUpperCase().startsWith(t)), b = base.filter(s => !a.includes(s) && sLabel(s).toUpperCase().includes(t)); return [...a, ...b]; }
function cbRender() { const L = $('m_stoL'); L.hidden = false; $('m_sto').setAttribute('aria-expanded', 'true');
  if (!cbList.length) { L.innerHTML = '<div class="cbe">No bowser / tank found' + ($('m_loc').value ? ' at ' + esc($('m_loc').value) : '') + '</div>'; return; }
  L.innerHTML = cbList.map((s, i) => `<div class="cbi ${i === cbIdx ? 'on' : ''}" data-i="${i}"><b>${esc(s.code)}</b><span>${esc(s.reg || s.name || s.kind)}</span><small>${esc(s.kind)} · ${esc(s.at)}</small><em class="${s.cap && s.stock / s.cap < .15 ? 'low' : ''}">${fmt(s.stock, 0)} L</em></div>`).join('');
  L.querySelector('.cbi.on')?.scrollIntoView({ block: 'nearest' }); }
// Others issue from the same bowsers while this form is open, so its stock is read again when the storage list opens, when
// the page is looked at again and after each save. If Diesel cannot be reached the last figures stay; saving checks again.
let stockAsked = 0;
async function refreshStock() {
  const asked = ++stockAsked;
  try {
    const response = await fetch('/entries/fuel-issue/stock.json' + (EDIT ? '?edit=' + encodeURIComponent(EDIT.id) : ''), { headers: { Accept: 'application/json' } });
    if (!response.ok) return;
    const { storages } = await response.json();
    if (asked !== stockAsked || saving) return;
    for (const s of STORE) { const now = storages[s.at]?.find(row => row.code === s.code); if (now) { s.stock = now.stock; s.lots = now.lots; } }
    if (!$('m_stoL').hidden) cbRender();
    stockInfo(); bowserHint();
  } catch { /* the figures already shown stay */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshStock(); });
function cbOpen() { cbList = stoMatches(mStore ? '' : $('m_sto').value); cbIdx = cbList.length ? Math.max(0, cbList.indexOf(mStore)) : -1; cbRender(); }
function cbClose() { $('m_stoL').hidden = true; $('m_sto').setAttribute('aria-expanded', 'false'); }
function pickSto(s) { mStore = s || null; $('m_sto').value = s ? sLabel(s) : ''; cbClose(); clr($('m_sto'));
  if (s && $('m_loc').value !== s.at) { $('m_loc').value = s.at; clr($('m_loc')); renderList(); }
  showSto(); }
function showSto() { const s = mStore;
  $('m_curloc').textContent = s ? [s.kind, s.at].filter(Boolean).join(' · ') : '—';
  $('m_stoH').innerHTML = s ? `<b>${esc(s.kind)}</b>${s.cap ? ' · capacity ' + fmt(s.cap, 0) + ' L' : ''}` : '&nbsp;';
  stockInfo(); }
$('m_sto').addEventListener('input', () => { if (mStore) { mStore = null; showSto(); } clr($('m_sto')); cbList = stoMatches($('m_sto').value); cbIdx = cbList.length ? 0 : -1; cbRender(); });
$('m_sto').addEventListener('focus', () => { $('m_sto').select(); cbOpen(); refreshStock(); });
$('m_sto').addEventListener('blur', () => setTimeout(() => { cbClose();
  if (!mStore && $('m_sto').value.trim()) { const t = $('m_sto').value.trim().toUpperCase(), m = stoMatches(t);
    const ex = m.find(s => s.code.toUpperCase() === t || sLabel(s).toUpperCase() === t) || (m.length === 1 ? m[0] : null); if (ex) pickSto(ex); } }, 120));
$('m_sto').addEventListener('keydown', e => { const open = !$('m_stoL').hidden;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open) { cbOpen(); return; } if (!cbList.length) return;
    cbIdx = (cbIdx + (e.key === 'ArrowDown' ? 1 : -1) + cbList.length) % cbList.length; cbRender(); }
  else if (e.key === 'Enter') { e.preventDefault();
    if (open && cbIdx >= 0 && cbList[cbIdx]) pickSto(cbList[cbIdx]);
    if (mStore) $('m_qty').focus(); else bad($('m_sto'), 'Type bowser door no. e.g. B12'); }
  else if (e.key === 'Escape') cbClose();
  else if (e.key === 'Tab' && open && !mStore && cbIdx >= 0 && $('m_sto').value.trim()) pickSto(cbList[cbIdx]); });
$('m_stoL').addEventListener('mousedown', e => { const it = e.target.closest('.cbi'); if (!it) return; e.preventDefault(); pickSto(cbList[+it.dataset.i]); $('m_qty').focus(); });
$('m_loc').addEventListener('change', () => { clr($('m_loc'));
  const list = storesAt($('m_loc').value);
  if (mStore && mStore.at !== $('m_loc').value) pickSto(null);
  if (!mStore && list.length === 1) pickSto(list[0]);
  renderList(); });

/* ----- validation & save ----- */
function clr(el) { const f = el.closest('.field'); if (f && f.classList.contains('bad')) { f.classList.remove('bad'); const h = f.querySelector('.help'); if (h && h.dataset.orig != null) { h.innerHTML = h.dataset.orig; delete h.dataset.orig; } } }
function bad(el, msg) { const f = el.closest('.field'); f.classList.add('bad'); const h = f.querySelector('.help'); if (h.dataset.orig == null) h.dataset.orig = h.innerHTML; h.textContent = msg; }
function validate() { const er = [], open = [], v = V(), q = num($('m_qty').value);
  if (!$('m_loc').value) er.push([$('m_loc'), 'Select location']);
  if (!$('m_date').value) er.push([$('m_date'), 'Select date']);
  else if ($('m_date').value > D.today || $('m_date').value < D.earliest) er.push([$('m_date'), 'Date from ' + dmy(D.earliest) + ' to ' + dmy(D.today)]);
  if (!mShift) er.push([$('m_shift'), 'Select shift']);
  if (!$('m_doc').value) er.push([$('m_doc'), 'Select document type']);
  if (!$('m_veh').value.trim()) er.push([$('m_veh'), 'Enter vehicle']); else if (!v) open.push([$('m_veh'), 'Not in Equipment Master']);
  else if ($('m_loc').value && !atLoc(v, $('m_loc').value)) open.push([$('m_veh'), v.loc ? 'At ' + v.loc + ', not ' + $('m_loc').value : 'No Current location in Equipment Master']);
  { const r = RD(), { last: L, next: N } = v ? around(v.no, $('m_date').value) : { last: {}, next: {} };
    if (isNaN(r.kmr) && isNaN(r.hmr)) open.push([$('m_kmr'), 'Enter KMR or HMR']);
    ['kmr', 'hmr'].forEach(k => { if (!isNaN(r[k]) && r[k] < 0) er.push([$('m_' + k), 'Cannot be negative']); else if (!isNaN(r[k]) && L[k] != null && r[k] <= L[k]) open.push([$('m_' + k), `Must be above last (${fmt(L[k], 1)})`]);
      else if (!isNaN(r[k]) && over(N, k, r[k])) open.push([$('m_' + k), `Must be below next (${fmt(N[k], 1)} on ${dmy(N[k + 'At'])})`]); }); }
  // What a remark can excuse is asked for here; with one chosen it is saved with the entry instead.
  const why = reasonOf(), passes = ([el]) => Boolean(why) && !(el.id === 'm_veh' && aboutMeter.includes(why));
  if (whyOther() && !why) er.push([$('m_rm'), 'Write the remark']);
  const left = open.filter(item => !passes(item)); er.push(...left); excused = open.filter(passes).map(([el, text]) => (el.id === 'm_kmr' && !/KMR/.test(text) ? 'KMR: ' : el.id === 'm_hmr' ? 'HMR: ' : '') + text);
  if (left.length) $('m_whyH').innerHTML = '<span class="warn">' + (left.some(([el]) => el.id === 'm_veh') ? 'Correct it or choose a remark' : 'Or choose a remark here') + '</span>';
  if (!mStore) er.push([$('m_sto'), 'Select bowser / tank']);
  else if ($('m_loc').value && mStore.at !== $('m_loc').value) er.push([$('m_sto'), `Not at ${$('m_loc').value}`]);
  if (!$('m_twiceF').hidden && !$('m_twice').value) er.push([$('m_twice'), 'Choose the reason for a second filling']);
  { const cmr = num($('m_cmr').value); if ($('m_cmr').value.trim() && (isNaN(cmr) || cmr < 0)) er.push([$('m_cmr'), 'Enter a reading of zero or more, or leave it empty']); }
  if (isNaN(q) || q <= 0) er.push([$('m_qty'), 'Enter diesel quantity']);
  // A supervisor's entry waits for the office, which needs the stock when it posts it.
  else if (D.mayPost !== false && mStore && q > mStore.stock) er.push([$('m_qty'), `Only ${fmt(mStore.stock, 1)} L in ${mStore.code}`]);
  return er; }
let saving = false;
async function mSave(andNew) {
  if (saving) return;
  const er = validate();
  if (er.length) { er.forEach(([el, m]) => bad(el, m)); toast(er.map(x => x[1]).join(' · ')); er[0][0].focus(); return; }
  const v = V() ?? { no: $('m_veh').value.trim() }, r = RD(), q = num($('m_qty').value), sto = mStore;
  // An edited entry keeps what this form does not show: its stock card, serial number, time and review notes.
  const { kmr, hmr, remarks, closingMeter, secondFillReason, override, ...kept } = EDIT?.data ?? {};
  const data = { ...kept, source: EDIT?.data.source ?? 'Manual Entry', documentType: $('m_doc').value, location: $('m_loc').value, shift: mShift, vehicle: v.no, driver: $('m_drv').value.trim(), storage: sto.code, litres: q, time: EDIT ? EDIT.data.time : clock() };
  if (!isNaN(r.kmr)) data.kmr = r.kmr; if (!isNaN(r.hmr)) data.hmr = r.hmr; 
  // A remark that excused something is the entry's reason; one chosen with nothing wrong is only its remark.
  { const why = reasonOf(), text = whyOther() ? '' : $('m_rm').value.trim();
    if (why && excused.length) { data.override = why; if (data.source === 'Manual Entry') data.flags = excused.join(' · '); } else if (data.source === 'Manual Entry') delete data.flags;
    const remark = [why && !excused.length ? why : '', text].filter(Boolean).join(' · '); if (remark) data.remarks = remark; }
  { const cmr = num($('m_cmr').value); if (!isNaN(cmr)) data.closingMeter = cmr; }
  if (!$('m_twiceF').hidden && $('m_twice').value) data.secondFillReason = $('m_twice').value;
  if (globalThis.confirmSave && !(await globalThis.confirmSave(`${EDIT?.pending && D.mayPost ? 'Post' : D.mayPost === false ? 'Send for posting' : 'Save'} ${lit(q)} L to ${v.no}?`))) return;
  saving = true; ['mSave', 'mSaveNew'].forEach(id => $(id).disabled = true);
  try {
    const id = EDIT?.id ?? uuid(), body = { actor, type: 'E11', action: 'Submit', rev: EDIT?.rev ?? 0, day: $('m_date').value, data, ...(EDIT ? { reopen: true } : {}) };
    const done = await withBreakdownOtp(otp => send('/entries/record/' + id, { ...body, ...otp }), v.no);
    if (EDIT) { location.assign(EDIT.pending && D.mayPost !== false ? '/entries/fuel-issue/pending' : done.url); return; }
    const e = done.entry;
    if (!e.pending) { sto.stock = +(sto.stock - q).toFixed(2); takeFifo(sto, q); }
    if (e.pending) $('fpCount').textContent = Number($('fpCount').textContent) + 1;
    ENTRIES.unshift(e); mLastNo = { no: e.no, at: stamp(e.at), voucher: e.voucher }; renderList(e.no); mDocs();
    // Saved quietly: the entry appears at the top of Entries This Shift, with no pop-up.
    if (andNew) { mClear(true); mLastNo = null; mDocs(); $('m_veh').focus(); } else showSto();
  } catch (error) {
    // Filled earlier this shift from another device: show the reason box with the server's message.
    toast(error.message, true);
  }
  finally { saving = false; ['mSave', 'mSaveNew'].forEach(id => $(id).disabled = false); refreshStock(); }
}
function mClear(keepHead) { ['m_veh', 'm_drv', 'm_kmr', 'm_hmr', 'm_qty', 'm_cmr', 'm_rm', 'm_rate', 'm_amt'].forEach(k => $(k).value = ''); delete $('m_drv').dataset.auto;
  document.querySelectorAll('#manPage .field.bad').forEach(f => clr(f.querySelector('input,select,.seg'))); $('m_twice').value = ''; setWhy('');
  if (!keepHead) { pickSto(null); mLastNo = null; mDocs(); } else showSto();
  onVehicle(); }
// A vehicle already filled in this shift: the reason box appears, naming the earlier filling.
function twice() {
  const v = V(), prior = v && ENTRIES.filter(inShift).find(e => plate(e.veh) === plate(v.no)), box = $('m_twiceF');
  // No reason is asked for a second filling in the shift; the earlier filling is kept on the entry for review.
  box.hidden = true;
  if (prior) $('m_twiceH').textContent = `${v.no} was already filled ${lit(prior.qty)} L this shift${prior.time ? ' at ' + prior.time : ''} (${prior.no})${prior.store ? ' from ' + prior.store : ''}. Choose why it is filled again.`;
  else $('m_twice').value = '';
}
function renderList(newNo) { twice(); const L = ENTRIES.filter(inShift);
  $('m_listSub').textContent = $('m_loc').value ? `${$('m_loc').value} · ${dmy($('m_date').value)} · ${mShift}` : '';
  $('mRows').innerHTML = L.length ? L.map(e => `<tr class="${e.no === newNo ? 'newrow' : ''}"><td class="t"><b class="no">${esc(e.no)}</b>${e.pending ? '<br><span class="st warn">Pending</span>' : ''}</td><td class="t">${esc(e.time || (e.at ? stamp(e.at).split(' ').slice(1).join(' ') : ''))}</td><td class="t">${esc(e.veh)}</td><td class="t">${esc(e.drv || '—')}</td>
     <td class="t n">${[e.kmr != null ? fmt(e.kmr, 1) + ' km' : '', e.hmr != null ? fmt(e.hmr, 1) + ' hr' : ''].filter(Boolean).join(' · ')}</td><td class="t n">${esc(e.run || '—')}</td><td class="t n">${esc(e.avg || '—')}</td><td class="t n"><b>${lit(e.qty)}</b></td><td class="t n">${e.rate == null ? '—' : fmt(e.rate)}</td><td class="t n">${e.amount == null ? '—' : fmt(e.amount)}</td><td class="t">${esc(e.rm || '—')}</td><td class="t">${esc(e.store)}</td></tr>`).join('')
    : '<tr class="empty"><td colspan="12">No entries saved for this shift yet</td></tr>';
  $('m_foot').innerHTML = `This shift: <b>${L.length}</b> entries · <b>${lit(L.reduce((a, e) => a + e.qty, 0))} L</b> issued · <b>₹ ${fmt(L.reduce((a, e) => a + (e.amount || 0), 0))}</b>`; }
$('m_date').addEventListener('change', () => { clr($('m_date')); renderList(); readingHints(); calc(); });
// Another date on the card: every row is checked against the readings around that date.
$('h_date').addEventListener('change', () => { if (R.length && !posted) build(); });
$('m_twice').addEventListener('change', () => clr($('m_twice')));
// The document type stays chosen from one entry to the next, like the location and the shift.
$('m_doc').addEventListener('change', () => { clr($('m_doc')); if ($('m_doc').value && document.activeElement?.closest?.('.smart-pick')) $('m_veh').focus(); });
$('mSave').onclick = () => mSave(false); $('mSaveNew').onclick = () => mSave(true); $('mClear').onclick = () => mClear(false);
/* Enter moves to next field; Enter on Remark saves & new */
function nextOnEnter(e) { if (e.key !== 'Enter') return; e.preventDefault();
  const seq = ['m_loc', 'm_date', 'm_shift', 'm_doc', 'm_veh', 'm_drv', 'm_kmr', 'm_hmr', 'm_sto', 'm_qty', 'm_cmr', 'm_rm'];
  if (e.target.id === 'm_veh' && $('m_drv').dataset.auto) { $('m_kmr').focus(); return; }
  if (e.target.id === 'm_qty' && $('m_qty').value === '') return;
  const i = seq.indexOf(e.target.id); if (e.target.id === 'm_rm') mSave(true); else if (i >= 0 && seq[i + 1]) $(seq[i + 1]).focus(); }
['m_loc', 'm_date', 'm_veh', 'm_drv', 'm_kmr', 'm_hmr', 'm_qty', 'm_rm'].forEach(k => $(k).addEventListener('keydown', nextOnEnter));
document.addEventListener('keydown', e => { if (root.classList.contains('manual') && e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); mSave(true); } });
if (!VEH.length) toast('Diesel has no copy of the Equipment Master from Pulse yet. Open Master Data, then Equipment Master, once, then reopen this page.', true);
showSto(); calc(); renderList();
// The page opens on Manual Entry; Scan & Review is the other tab.
setPage(!EDIT && D.mayPost !== false && location.hash === '#scan' ? 'scan' : 'manual');
if (EDIT) {
  const d = EDIT.data, set = (id, value) => { $(id).value = value ?? ''; };
  root.classList.add('editing');
  $('m_loc').value = d.location ?? ''; $('m_date').value = EDIT.day; if (d.shift) setShift(d.shift);
  set('m_veh', d.vehicle); set('m_drv', d.driver); set('m_kmr', d.kmr); set('m_hmr', d.hmr); set('m_qty', d.litres); set('m_cmr', d.closingMeter); set('m_rm', d.remarks);
  pickSto(storesAt(d.location).find(s => s.code === d.storage) ?? null); onVehicle();
  if (d.override) { if (![...$('m_why').options].some(option => option.value === d.override)) $('m_why').append(new Option(d.override, d.override)); setWhy(d.override); }
  set('m_drv', d.driver); driverNote(); calc(); renderList(); mDocs();
  $('mSave').textContent = EDIT.pending && D.mayPost ? 'Save & Post' : 'Save changes'; $('mSave').classList.add('primary');
  $('mClear').textContent = 'Cancel'; $('mClear').onclick = () => location.assign('/entries/record/' + EDIT.id);
}
}
}

/* ---------- the same card twice ----------
   The same file is refused outright. A card that reads the same as a posted one (another photo of it) is held until
   the person says it is a different card. Resolves true only for "It is a different card". */
function sameCardNotice(dup) {
  return new Promise(resolve => {
    const file = dup.how === 'file', day = String(dup.day || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');
    const when = dup.at ? new Date(dup.at).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/\//g, '-') : '';
    const numbers = dup.first === dup.last ? dup.first : dup.first + ' – ' + dup.last;
    const box = document.createElement('dialog'); box.className = 'dup-card';
    box.innerHTML = `<div class="dup-icon" aria-hidden="true">!</div><h2>${file ? 'This stock card is already uploaded' : 'This looks like a card already posted'}</h2>
      <p>${file ? 'The same file was uploaded and posted before, so it is not read or posted again.' : `${dup.matched} of ${dup.total} entries on this card — same vehicle and litres — are already posted from one card.`}</p>
      <dl><div><dt>Posted as</dt><dd><a href="/entries/record/${esc(dup.firstId)}" target="_blank" rel="noopener">${esc(numbers)}</a></dd></div>
        <div><dt>Card date</dt><dd>${esc(day)}${dup.shift ? ' · ' + esc(dup.shift) : ''}${dup.bowser ? ' · Bowser ' + esc(dup.bowser) : ''}</dd></div>
        <div><dt>Entries</dt><dd>${dup.entries} · ${lit(dup.litres)} L</dd></div>
        <div><dt>Posted</dt><dd>${esc(when)}${dup.by ? ' by ' + esc(dup.by) : ''}</dd></div></dl>
      <div class="dup-actions">${file ? '<button type="button" class="btn primary" data-dup="no">OK</button>'
        : '<button type="button" class="btn" data-dup="yes">It is a different card — continue</button><button type="button" class="btn primary" data-dup="no">Do not load it</button>'}</div>`;
    document.body.append(box);
    const close = answer => { box.close(); box.remove(); resolve(answer); };
    box.addEventListener('click', event => { const pick = event.target.closest('[data-dup]'); if (pick) close(pick.dataset.dup === 'yes'); });
    box.addEventListener('cancel', event => { event.preventDefault(); close(false); });
    box.showModal(); box.querySelector('[data-dup="no"]').focus();
  });
}
