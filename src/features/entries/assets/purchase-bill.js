// Supplier bill match · Purchase Bill & Pass. Parties come from the Account Master, pending bills from posted GRNs,
// TDS natures from the Tax Master (TDS). Save Bill, Edit Bill and Pass Bill are saved in Diesel.
{
const root = document.querySelector('#pb');
if (root) {
const D = JSON.parse(document.querySelector('#pb-data').textContent);
const $ = id => document.getElementById(id);
const num = v => { v = String(v ?? '').replace(/,/g, '').trim(); return v === '' ? NaN : +v; };
const fmt = (v, d = 2) => isNaN(v) ? '—' : (+v).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
const dmy = s => s ? String(s).slice(0, 10).split('-').reverse().join('-') : '—';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const stamp = at => { if (!at) return ''; const d = new Date(at); return d.toLocaleDateString('en-GB').replace(/\//g, '-') + ' ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase(); };
const actor = root.dataset.actor;
function toast(m, long) { const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(t._t); t._t = setTimeout(() => t.style.display = 'none', long ? 9000 : 4200); }
function clr(el) { const f = el.closest('.field'); if (f && f.classList.contains('bad')) { f.classList.remove('bad'); const h = f.querySelector('.help'); if (h && h.dataset.orig != null) { h.innerHTML = h.dataset.orig; delete h.dataset.orig; } } }
function bad(el, msg) { const f = el.closest('.field'); if (!f) return; f.classList.add('bad'); const h = f.querySelector('.help'); if (h.dataset.orig == null) h.dataset.orig = h.innerHTML; h.textContent = msg; }
async function send(body) {
  const response = await fetch('/entries/record/' + doc.id, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ actor, ...body }) });
  if (response.status === 401) throw Error('You are signed out. Sign in to Pulse again, then try again.');
  if (response.status === 403) throw Error('This page was opened under another site or role. Refresh the page and try again.');
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || 'Diesel could not save just now. Try again in a moment.');
  return data;
}

/* ----- state from the server ----- */
const doc = D.doc, PARTIES = D.parties, PENDING = D.pending, TDSN = D.tds, ME = D.me;
const status = doc.status === 'Posted' ? 'passed' : doc.status === 'Saved' ? 'saved' : 'draft';
const P = () => PARTIES.find(p => p.name.toLowerCase() === $('b_party').value.trim().toLowerCase());
let src = doc.bill ?? null, rndOv = doc.data.roundOff !== undefined && doc.data.roundOff !== '' ? Number(doc.data.roundOff) : null, file = null;

/* ----- setup ----- */
$('b_loc').innerHTML = '<option value="">Select</option>' + D.locations.map(l => `<option>${esc(l)}</option>`).join('');
$('partyList').innerHTML = PARTIES.map(p => `<option value="${esc(p.name)}">`).join('');
$('p_tds').innerHTML = '<option value="">Select</option>' + TDSN.map(t => `<option value="${esc(t.label)}">${esc(t.label)}</option>`).join('');
const tdsOf = name => TDSN.find(t => t.label === name || t.names?.includes(name));

function docsBar() {
  const p = doc.result?.pass;
  $('docs').innerHTML = `<div class="${doc.number ? '' : 'pend'}"><span>Bill Entry No.</span><b>${esc(doc.number || 'Pending')}</b><small>${doc.number ? 'Saved' : 'Auto · on save'}</small></div>`
   + `<div class="${p ? '' : 'pend'}"><span>Pass No.</span><b>${esc(p?.number || 'Pending')}</b><small>${p ? esc(stamp(p.at)) : '&nbsp;'}</small></div>`
   + `<div><span>Created On</span><b>${doc.created && doc.rev ? esc(stamp(doc.created).split(' ')[0]) : '—'}</b><small>${doc.created && doc.rev ? esc(stamp(doc.created).split(' ').slice(1).join(' ')) : '&nbsp;'}</small></div>`
   + `<div><span>Created By</span><b>${esc(doc.createdBy || ME.name)}</b><small>${esc([ME.code, 'Accounts Executive'].filter(Boolean).join(' · '))}</small></div>`;
  const st = $('stat'); st.className = 'status ' + (status === 'passed' ? 'passed' : status === 'saved' ? 'saved' : '');
  st.textContent = status === 'passed' ? 'Passed' : status === 'saved' ? 'Bill Saved · Pass Pending' : 'Draft';
  const pend = D.pendingPass; $('pendN').textContent = pend.length; $('pendN').style.display = pend.length ? '' : 'none';
  $('fnote').innerHTML = `Today: <b>${D.passedToday}</b> passed · <b>${pend.length}</b> pending pass`;
}

/* ----- party ----- */
function pendFor() { const p = P(); return PENDING.filter(b => p && b.party.toLowerCase() === p.name.toLowerCase() && (!$('b_loc').value || b.loc === $('b_loc').value)); }
function partyUI() {
  const p = P();
  $('b_partyH').innerHTML = p ? `<b>${esc(p.city || 'Account Master')}</b>` + (status === 'draft' ? ` · ${pendFor().length} pending bill(s)` : '') : '&nbsp;';
  $('b_pgst').textContent = p?.gstin || '—'; $('b_ppan').textContent = p?.pan || '—';
  if (p && status === 'draft' && !$('p_tds').value && p.tdsNature) { const t = tdsOf(p.tdsNature); if (t) { $('p_tds').value = t.label; $('s_tdsP').value = t.rate; } }
  gstCheck();
}
function gstCheck() {
  const p = P(), v = $('b_gst').value.trim().toUpperCase();
  if ($('b_gst').closest('.field').classList.contains('bad')) return;
  $('b_gstH').innerHTML = p && v.length === 3 ? (!p.gstin ? 'No GSTIN in the Account Master' : p.gstin.endsWith(v) ? '<b class="gok">Matches party GSTIN</b>' : '<b class="gbad">Does not match party GSTIN</b>') : '&nbsp;';
}
$('b_party').addEventListener('input', () => { clr($('b_party')); const p = P();
  if (src && (!p || src.party.toLowerCase() !== p.name.toLowerCase())) pickBill(null); partyUI();
  if (p) { const L = pendFor(); if (L.length === 1 && !src) pickBill(L[0]); } });
$('b_gst').addEventListener('input', () => { clr($('b_gst')); gstCheck(); });

/* ----- bill no. combobox ----- */
let cbIdx = -1, cbList = [];
function cbRender() { const L = $('b_billL'); L.hidden = false; $('b_bill').setAttribute('aria-expanded', 'true');
  if (!P()) { L.innerHTML = '<div class="cbe">Select party first</div>'; return; }
  if (!cbList.length) { L.innerHTML = '<div class="cbe">No pending GRN bill for this party' + ($('b_loc').value ? ' at ' + esc($('b_loc').value) : '') + '</div>'; return; }
  L.innerHTML = cbList.map((b, i) => `<div class="cbi ${i === cbIdx ? 'on' : ''}" data-i="${i}"><b>${esc(b.bill)}</b><small>${dmy(b.bdate)} · GRN ${esc(b.grn.no)} · ${dmy(b.grn.dt)}</small><em>${fmt(b.lines.reduce((a, l) => a + l.chq, 0), 0)} ${esc(b.lines[0]?.unit ?? '')}</em></div>`).join(''); }
function cbOpen() { const t = src ? '' : $('b_bill').value.trim().toUpperCase(); cbList = pendFor().filter(b => !t || b.bill.toUpperCase().includes(t)); cbIdx = cbList.length ? 0 : -1; cbRender(); }
const cbClose = () => { $('b_billL').hidden = true; $('b_bill').setAttribute('aria-expanded', 'false'); };
$('b_bill').addEventListener('focus', () => { $('b_bill').select(); cbOpen(); });
$('b_bill').addEventListener('input', () => { if (src) pickBill(null, true); clr($('b_bill')); cbOpen(); });
$('b_bill').addEventListener('blur', () => setTimeout(() => { cbClose(); if (!src && $('b_bill').value.trim()) { const m = pendFor().filter(b => b.bill.toUpperCase() === $('b_bill').value.trim().toUpperCase()); if (m.length) pickBill(m[0]); } }, 120));
$('b_bill').addEventListener('keydown', e => { const open = !$('b_billL').hidden;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open) return cbOpen(); if (!cbList.length) return; cbIdx = (cbIdx + (e.key === 'ArrowDown' ? 1 : -1) + cbList.length) % cbList.length; cbRender(); }
  else if (e.key === 'Enter') { e.preventDefault(); if (open && cbList[cbIdx]) pickBill(cbList[cbIdx]); if (src) $('b_nat').focus(); }
  else if (e.key === 'Escape') cbClose(); });
$('b_billL').addEventListener('mousedown', e => { const it = e.target.closest('.cbi'); if (!it || !it.dataset.i) return; e.preventDefault(); pickBill(cbList[+it.dataset.i]); $('b_nat').focus(); });

function billUI() { const b = src;
  $('b_po').textContent = b?.po || '—'; $('b_bdate').textContent = b ? dmy(b.bdate) : '—'; $('b_tt').textContent = b?.tt || '—'; $('b_cur').textContent = b ? `${b.cur} · ${b.cv}` : '—';
  $('b_billH').innerHTML = b ? `GRN <b>${esc(b.grn.no)}</b>` : '&nbsp;'; }
function pickBill(b, keepText) { src = b || null; cbClose(); clr($('b_bill'));
  if (!keepText) $('b_bill').value = b ? b.bill : '';
  if (b && !$('b_loc').value) $('b_loc').value = b.loc;
  rndOv = null; $('f_bed').value = b ? b.bed : ''; $('f_vat').value = b ? b.vat : '';
  billUI(); renderMat(); calc(); }

/* ----- material grid ----- */
function renderMat() { const g = src?.grn, lines = src?.lines ?? [];
  $('g_no').textContent = g ? g.no : '—'; $('g_dt').textContent = g ? dmy(g.dt) : '—'; $('g_ch').textContent = g ? g.ch : '—'; $('g_veh').textContent = g ? g.veh : '—';
  if (!lines.length) { $('matRows').innerHTML = '<tr class="mat-empty"><td colspan="9">Select party and bill no. to fetch materials</td></tr>'; $('matSub').textContent = ''; return; }
  $('matRows').innerHTML = lines.map((l, i) => { const sh = l.chq - l.rec;
    return `<tr><td>${i + 1}</td><td>${esc(l.po)}</td><td><b class="matn">${esc(l.mat)}</b>${sh > 0 ? `<span class="chip short">Short ${fmt(sh, 0)}</span>` : ''}</td><td>${esc(l.hsn)}</td><td>${esc(l.unit)}</td><td class="n">${fmt(l.chq, 0)}</td><td class="n">${fmt(l.rec, 0)}</td><td class="n">${fmt(l.rate, 5)}</td><td class="n"><b>${fmt(r2(l.chq * l.rate))}</b></td></tr>`; }).join('');
  $('matSub').textContent = `${lines.length} material(s)`; }

/* ----- footer: round off is automatic; double-click to edit ----- */
function billCalc() { const lines = src?.lines ?? [], base = r2(lines.reduce((a, l) => a + l.chq * l.rate, 0)), qty = lines.reduce((a, l) => a + l.chq, 0);
  const bedR = num($('f_bed').value) || 0, vatR = num($('f_vat').value) || 0;
  const bed = r2(qty * bedR), vat = Math.round((base + bed) * vatR / 100), sub = r2(base + bed + vat), auto = r2(Math.round(sub) - sub), rnd = rndOv != null ? rndOv : auto;
  return { base, qty, bed, vat, rnd, auto, pb: r2(sub + rnd) }; }
function editRound() { if (status !== 'draft' || !src?.lines.length) return; const b = $('f_rnd');
  b.innerHTML = `<input id="f_rndI" type="number" step="any" value="${billCalc().rnd}" aria-label="Round off">`; const i = $('f_rndI'); i.focus(); i.select();
  const done = ok => { if (!$('f_rndI')) return; if (ok) { const v = num(i.value); rndOv = isNaN(v) ? null : r2(v); if (rndOv === billCalc().auto) rndOv = null; } calc(); };
  i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') done(false); });
  i.addEventListener('blur', () => done(true)); }
$('f_rnd').addEventListener('dblclick', editRound);
$('f_rnd').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === $('f_rnd')) { e.preventDefault(); editRound(); } });

/* ----- pass (always on challan qty) ----- */
function passCalc() { const B = billCalc(), tP = num($('s_tdsP').value) || 0, sP = num($('s_surP').value) || 0, cP = num($('s_cesP').value) || 0;
  const tds = Math.round(B.base * tP / 100), sur = Math.round(tds * sP / 100), ces = Math.round((tds + sur) * cP / 100);
  return { pass: B.pb, base: B.base, tds, sur, ces, net: r2(B.pb - tds - sur - ces) }; }
function calc() { const B = billCalc(), lines = src?.lines ?? [], has = lines.length;
  $('matQty').textContent = has ? fmt(B.qty, 0) : '—'; $('matRec').textContent = has ? fmt(lines.reduce((a, l) => a + l.rec, 0), 0) : '—'; $('matAmt').textContent = has ? fmt(B.base) : '—';
  $('f_base').textContent = fmt(B.base); $('f_bedV').textContent = fmt(B.bed); $('f_vatV').textContent = fmt(B.vat); $('f_pb').textContent = fmt(B.pb);
  const r = $('f_rnd'); r.textContent = fmt(B.rnd); r.classList.toggle('man', rndOv != null); r.title = rndOv != null ? `Edited · auto ${fmt(B.auto)} · double-click to change` : 'Double-click to edit';
  const S = passCalc();
  $('s_pass').textContent = fmt(S.pass); $('s_tdsOn').textContent = fmt(S.base); $('s_tds').textContent = fmt(S.tds); $('s_sur').textContent = fmt(S.sur); $('s_ces').textContent = fmt(S.ces); $('s_net').textContent = fmt(S.net); }
['f_bed', 'f_vat', 's_tdsP', 's_surP', 's_cesP'].forEach(k => $(k).addEventListener('input', calc));
$('p_tds').addEventListener('change', () => { const t = tdsOf($('p_tds').value); if (t) $('s_tdsP').value = t.rate; clr($('p_tds')); calc(); });
$('p_file').addEventListener('change', () => { const f = $('p_file').files[0];
  if (f && f.size > 5 * 1024 * 1024) { $('p_file').value = ''; file = null; bad($('p_drop'), 'Attach a PDF, JPG or PNG up to 5 MB'); fileUI(); return; }
  file = f || null; fileUI(); clr($('p_drop')); });
$('p_drop').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('p_file').click(); } });
function fileUI() { const saved = doc.result?.pass?.invoice?.[0];
  $('p_drop').classList.toggle('has', !!(file || saved));
  $('p_fileN').innerHTML = file ? esc(file.name) : saved ? `<a href="/entries/file/${esc(saved.id)}">${esc(saved.name)}</a>` : 'Attach invoice'; }

/* ----- lock state ----- */
function lockState() {
  document.querySelectorAll('.bl').forEach(el => el.disabled = status !== 'draft');
  document.querySelectorAll('.pl').forEach(el => el.disabled = status === 'passed');
  $('p_drop').style.pointerEvents = status === 'passed' ? 'none' : '';
  $('editBill').hidden = status !== 'saved';
  $('bSaveBill').disabled = status !== 'draft'; $('bSavePass').disabled = status !== 'draft'; $('bPass').disabled = status !== 'saved';
  docsBar(); }

/* ----- validation ----- */
function vBill() { const er = [], p = P(), g = $('b_gst').value.trim().toUpperCase();
  if (!$('b_loc').value) er.push([$('b_loc'), 'Select location']);
  if (!$('b_rec').value) er.push([$('b_rec'), 'Select date']);
  else if ($('b_rec').value > D.today || $('b_rec').value < D.earliest) er.push([$('b_rec'), 'Date from ' + dmy(D.earliest) + ' to ' + dmy(D.today)]);
  if (!p) er.push([$('b_party'), $('b_party').value.trim() ? 'Not in the Account Master' : 'Enter party name']);
  if (!src) er.push([$('b_bill'), 'Pick a pending bill']);
  if (!$('b_nat').value) er.push([$('b_nat'), 'Select nature of supply']);
  if (!/^[0-9A-Z]{3}$/.test(g)) er.push([$('b_gst'), 'Enter last 3 characters']);
  else if (p?.gstin && !p.gstin.endsWith(g)) er.push([$('b_gst'), 'Does not match party GSTIN']);
  if (src && billCalc().pb <= 0) er.push([$('f_vat'), 'P.B. amount must be above 0']);
  return er; }
function vPass() { const er = [];
  if (!$('p_date').value) er.push([$('p_date'), 'Select pass date']);
  if (!$('p_tds').value) er.push([$('p_tds'), 'Select TDS nature']);
  if (!file && !doc.result?.pass?.invoice?.length) er.push([$('p_drop'), 'Attach invoice']);
  return er; }
function show(er) { er.forEach(([el, m]) => bad(el, m)); toast(er.map(x => x[1]).join(' · ')); er[0][0].focus?.(); }

/* ----- save, edit, pass ----- */
const billData = () => { const data = { form: D.form, location: $('b_loc').value, grn: src.id, party: P().name, nature: $('b_nat').value, gstLast3: $('b_gst').value.trim().toUpperCase() };
  if ($('b_rm').value.trim()) data.remarks = $('b_rm').value.trim();
  if ($('f_bed').value !== '') data.bed = num($('f_bed').value); if ($('f_vat').value !== '') data.vat = num($('f_vat').value);
  if (rndOv != null) data.roundOff = String(rndOv);
  return data; };
const base64 = f => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] ?? ''); r.onerror = () => reject(r.error); r.readAsDataURL(f); });
const buttons = () => ['bSaveBill', 'bSavePass', 'bPass', 'mYes', 'editBill'].map($);
let busy = false;
async function act(steps) {
  if (busy) return; busy = true; const was = buttons().map(b => b.disabled); buttons().forEach(b => b.disabled = true);
  try { const url = await steps(); location.assign(url); }
  catch (error) { toast(error.message, true); buttons().forEach((b, i) => b.disabled = was[i]); busy = false; }
}
const saveBill = () => send({ type: 'E8', action: 'Save bill', rev: doc.rev, day: $('b_rec').value, data: billData() });
async function passBill(rev) {
  const invoice = file ? [{ name: file.name, base64: await base64(file) }] : doc.result?.pass?.invoice?.map(f => ({ id: f.id })) ?? [];
  return send({ action: 'Pass bill', rev, pass: { date: $('p_date').value, tdsNature: $('p_tds').value, tdsPercent: $('s_tdsP').value, surPercent: $('s_surP').value, cessPercent: $('s_cesP').value }, invoice });
}
$('bSaveBill').onclick = () => { const er = vBill(); if (er.length) return show(er); act(async () => (await saveBill()).url); };
$('editBill').onclick = () => act(async () => (await send({ action: 'Edit bill', rev: doc.rev })).url);
function askPass(then) { const er = vPass(); if (er.length) return show(er);
  const S = passCalc();
  $('mBody').innerHTML = `<div class="mrow"><span>Pass Amount</span><b>${fmt(S.pass)}</b></div><div class="mrow"><span>TDS</span><b>${fmt(S.tds + S.sur + S.ces)}</b></div><div class="mrow" style="border:0"><span><b>Net Balance</b></span><b>${fmt(S.net)}</b></div>`;
  $('modal').classList.add('on'); $('mYes').focus(); pending = then; }
let pending = null;
$('bPass').onclick = () => askPass(() => act(async () => (await passBill(doc.rev)).url));
$('mYes').onclick = () => { $('modal').classList.remove('on'); pending?.(); };
$('mNo').onclick = () => $('modal').classList.remove('on');
$('modal').addEventListener('keydown', e => { if (e.key === 'Escape') $('modal').classList.remove('on'); });
/* Save & Pass: checks bill and pass together; nothing is saved until both are complete */
$('bSavePass').onclick = () => { const er = [...vBill(), ...vPass()]; if (er.length) return show(er);
  askPass(() => act(async () => { await saveBill(); return (await passBill(doc.rev + 1)).url; })); };

/* ----- pending pass list ----- */
$('bPend').onclick = e => { e.stopPropagation(); const L = D.pendingPass, box = $('pendL');
  box.innerHTML = '<div class="ph">Bills saved · pass pending</div>' + (L.length ? L.map(d => `<a class="cbi" href="/entries/record/${esc(d.id)}"><b>${esc(d.number)}</b><small>${esc(d.party)} · Bill ${esc(d.bill)}</small><em>${fmt(d.pb)}</em></a>`).join('') : '<div class="cbe">Nothing pending</div>');
  box.classList.toggle('on'); };
document.addEventListener('click', e => { if (!e.target.closest('.pend-wrap')) $('pendL').classList.remove('on'); });

/* ----- post strip ----- */
function renderPost() { const p = $('post'), S = doc.result?.pass; if (status !== 'passed' || !S) { p.classList.remove('on'); return; }
  p.innerHTML = `<div><span>Voucher No.</span><b>${esc(S.voucher)}</b></div><div><span>Pass No.</span><b>${esc(S.number)}</b></div><div><span>Pass Amount</span><b>${fmt(S.pass)}</b></div><div><span>TDS</span><b>${fmt(S.tds + S.sur + S.cess)}</b></div><div><span>Net Balance</span><b>${fmt(S.net)}</b></div><div><span>Invoice</span><b>${esc(S.invoice?.[0]?.name ?? '')}</b></div>`; p.classList.add('on'); }

/* ----- load ----- */
const d = doc.data, saved = doc.result?.pass;
$('b_loc').value = d.location || ''; $('b_rec').value = doc.rev ? doc.day : D.today; $('b_party').value = d.party || ''; $('b_bill').value = src ? src.bill : '';
$('b_nat').value = d.nature || ''; $('b_gst').value = d.gstLast3 || ''; $('b_rm').value = d.remarks || '';
$('f_bed').value = d.bed ?? (src ? src.bed : ''); $('f_vat').value = d.vat ?? (src ? src.vat : '');
$('p_date').value = saved?.date ?? D.today; $('p_date').min = doc.rev ? doc.day : D.earliest;
if (saved) { $('p_tds').value = saved.tdsNature; $('s_tdsP').value = saved.tdsPercent ?? ''; $('s_surP').value = saved.surPercent || ''; $('s_cesP').value = saved.cessPercent || ''; }
else { const p = P(), t = p?.tdsNature && tdsOf(p.tdsNature); if (t) { $('p_tds').value = t.label; $('s_tdsP').value = t.rate; } }
const SEQ = ['b_loc', 'b_rec', 'b_party', 'b_bill', 'b_nat', 'b_gst', 'b_rm', 'p_date', 'p_tds', 'p_drop'];
SEQ.forEach((k, i) => !['b_bill', 'p_drop'].includes(k) && $(k).addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault();
  if (k === 'b_party' && src) { $('b_nat').focus(); return; }
  let n = SEQ[i + 1]; if (status !== 'draft' && n.startsWith('b_')) n = 'p_date'; $(n).focus(); }));
['b_loc', 'b_rec', 'b_party', 'b_bill', 'b_nat', 'b_rm', 'f_bed', 'f_vat', 'p_date', 'p_tds'].forEach(k => $(k).addEventListener('input', () => clr($(k))));
$('b_loc').addEventListener('change', () => { clr($('b_loc')); if (src && src.loc !== $('b_loc').value) pickBill(null); partyUI(); });
document.addEventListener('keydown', e => { if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); if (status === 'draft') $('bSaveBill').click(); else if (status === 'saved') $('bPass').click(); } });
lockState(); partyUI(); billUI(); fileUI(); renderMat(); renderPost(); calc();
if (D.notice) toast(D.notice, true);
if (status === 'draft') $(doc.rev ? 'b_nat' : 'b_loc').focus(); else if (status === 'saved') $('p_date').focus();
}
}
