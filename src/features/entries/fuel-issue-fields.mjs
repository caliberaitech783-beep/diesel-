// The Vehicle fuel issue (E11) on the Diesel Issue Register form: Scan & Review of a shift's stock card, and Manual Entry.
// The page draws the form; assets/fuel-issue-register.js does the arithmetic, the checks and the saving.
import { formatIndentNumber } from './indent-details.mjs';
import { earliestEntryDay } from './entry-rules.mjs';
import { fixedDocumentType } from './document-types.mjs';

// The remarks Manual Entry offers (owner, 02-01-2027). One of them lets an entry be saved without a reading, or with one
// that does not follow the last; it is kept on the entry as 'Accepted with reason', as Scan & Review does.
export const manualReasons = ['No meter on this vehicle', 'Meter not working', 'Meter replaced / reset', 'Code to be added to Equipment Master', 'Confirmed with supervisor'];
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const fmt = (value, digits = 2) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const dmy = value => /^\d{4}-\d{2}-\d{2}/.test(value ?? '') ? value.slice(0, 10).split('-').reverse().join('-') : '—';
const when = stamp => stamp ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
  .format(new Date(stamp)).replace(/\//g, '-').replace(',', '').toUpperCase() : '';
const req = '<span class="req">*</span>';
const groups = ['Dumpers', 'Tippers', 'Drill Machine', 'Grader', 'Dozer', 'Excavator'];

export function fuelIssueHeading(doc) {
  const saved = doc?.rev > 0, number = saved ? formatIndentNumber(doc.number) : '';
  const tiles = saved
    ? `<div><span>Entry No.</span><b>${esc(number)}</b><small>${esc(doc.data.source ?? '')}</small></div><div><span>Created On</span><b>${esc(when(doc.created).split(' ')[0])}</b><small>${esc(when(doc.created).split(' ').slice(1).join(' '))}</small></div><div><span>Created By</span><b>${esc(doc.createdBy ?? '—')}</b><small>&nbsp;</small></div>`
    : '';
  return `<div class="fir fir-top"><header class="page-head"><div class="title-wrap"><div class="mark">DIR</div>
    <div><div class="eyebrow">Diesel Department · Vehicle Fuel Entry</div><h1>Diesel Issue Register</h1></div></div>
    <div class="docs" id="docs">${tiles}</div></header></div>`;
}

// The form for a new entry. Everything the page needs from the masters travels in one JSON block.
export function fuelIssuePage(actor, data) {
  const today = data.today, open = earliestEntryDay(today) || today;
  // An entry being edited may keep its own date.
  const earliest = data.edit && data.edit.day < open ? data.edit.day : open;
  const me = actor.employee ? { name: actor.employee.name, code: actor.employee.empId } : { name: actor.requestedBy ?? actor.name ?? actor.id, code: '' };
  const page = { ...data, earliest, me, role: 'Bowser operator', scope: actor.offlineScope ?? '' };
  // Two ways in: Scan & Review of a shift's stock card, and Manual Entry. The page opens on Manual Entry.
  return `<div class="fir manual" id="fir" data-actor="${esc(actor.actionContext ?? actor.id)}">
<script type="application/json" id="fir-data">${json(page)}</script>
<div class="pages" id="pages" role="tablist"${data.mayPost===false?' hidden':''} aria-label="Entry method"><button type="button" role="tab" data-p="scan" aria-selected="false" title="Scan or photograph the shift's stock card">📷 Scan &amp; Review</button><button type="button" role="tab" class="on" data-p="manual">✎ Manual Entry</button><a class="pages-link" href="/entries/fuel-issue/pending">⏳ Pending for Posting <b id="fpCount">${Number(data.waiting) || 0}</b></a><a class="pages-link" href="/entries/fuel-issue/cards">▤ Posted cards &amp; vehicle search</a></div>

<div id="scanPage">
<nav class="track" aria-label="Steps">
  <button class="step on ready" type="button" disabled id="t1"><span class="dot">1</span><span><b>Upload Stock Card</b><small>Scan or photo of the shift sheet</small></span></button>
  <button class="step" type="button" disabled id="t2"><span class="dot">2</span><span><b>Review</b><small id="t2s">Check every flagged entry</small></span></button>
  <button class="step" type="button" disabled id="t3"><span class="dot">3</span><span><b>Post</b><small id="t3s">Stock and meter readings update</small></span></button>
</nav>

<div class="panel" id="upPanel">
  <div class="panel-head"><h2>Upload Stock Cards</h2><span class="sub">One card or many at once · up to 20 cards, 4 pages a card</span></div>
  <div class="panel-body">
    <label class="drop upzone" id="drop"><span class="upicon" aria-hidden="true">⎙</span><span class="uptext"><b>Stock card</b><small>PDF, JPG or PNG · up to 5 MB a page · choose many cards together; each file is one card</small></span><span class="pick">📎 Choose scans</span><input type="file" id="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" multiple></label>
    <ol class="upsteps"><li><b>Read Scan</b> fills Sheet Details and every issue line from the card.</li><li><b>Review</b> each line marked Fix or Check against the scan on the right.</li><li><b>Post</b> saves every line together and takes the litres out of the bowser.</li></ol>
    <div class="batch-files" id="batchFiles" hidden></div>
    <p class="upnote" id="upNote" role="status"></p>
  </div>
  <div class="panel-foot"><span class="grow"></span><button class="btn primary" type="button" id="bRead" disabled>Read Scan</button></div>
</div>

<div class="panel batch-bar" id="batchBar" hidden>
  <div class="panel-head"><h2>Stock cards in this batch</h2><span class="sub" id="batchSum"></span><span class="grow"></span><button class="btn primary" type="button" id="bPostAll" disabled>Post all reviewed</button></div>
  <div class="batch-list" id="batchList" role="list"></div>
</div>
<div class="layout noscan" id="layout">
 <div>
  <div class="panel" id="hdrPanel" hidden>
    <div class="panel-head"><h2>Sheet Details</h2><span class="sub">Read from the top of the card · check against the scan</span></div>
    <div class="panel-body">
      <div class="mgrid g4">
        <div class="field"><label for="h_loc">Location${req}</label><select id="h_loc"></select></div>
        <div class="field"><label for="h_date">Date${req}</label><input type="date" id="h_date" min="${esc(earliest)}" max="${esc(today)}"></div>
        <div class="field"><label for="h_shift">Shift${req}</label><select id="h_shift"><option>Morning</option><option>Evening</option><option>Night</option></select></div>
        <div class="field"><label for="h_bowser">Bowser No. (Storage)${req}</label><select id="h_bowser"></select><span class="hint" id="h_bowserH"></span></div>
        <div class="field"><label for="h_driver">Bowser Driver</label><input id="h_driver" maxlength="200"${data.drivers?.length ? ' list="drvList" data-smart' : ''}></div>
        <div class="field"><label for="h_sup">Supervisor (Issuing Authority)${req}</label><input id="h_sup" maxlength="200"></div>
        <div class="field"><label for="h_mo">Pump Meter Opening${req}</label><input type="number" id="h_mo" step="any" min="0"></div>
        <div class="field"><label for="h_mc">Pump Meter Closing${req}</label><input type="number" id="h_mc" step="any" min="0"></div>
        <div class="field"><label for="h_op">Opening HSD (L)${req}</label><input type="number" id="h_op" step="any" min="0"></div>
        <div class="field"><label for="h_rc">Received HSD (L)</label><input type="number" id="h_rc" step="any" min="0"></div>
        <div class="field"><label for="h_is">Issued HSD (L) · as written</label><input type="number" id="h_is" step="any" min="0"></div>
        <div class="field"><label for="h_bal">Balance HSD (L) · as written</label><input type="number" id="h_bal" step="any" min="0"></div>
      </div>
      <div class="checks" id="checks"></div>
    </div>
  </div>

  <div class="panel" id="gridPanel" hidden>
    <div class="panel-head"><h2>Issue Entries</h2><button class="btn sm" type="button" id="bScan">Hide scan</button><button class="btn sm" type="button" id="bView" aria-pressed="false">Manual view</button>
      <div class="filters" id="filters">
        <button type="button" class="on" data-f="all">All <span id="cAll"></span></button>
        <button type="button" data-f="need">Needs review <span id="cNeed"></span></button>
        <button type="button" data-f="ok">OK <span id="cOk"></span></button>
      </div></div>
    <div class="panel-body">
      <div class="mview" id="mview" hidden></div><div class="table-wrap"><table id="grid">
        <colgroup><col class="c-idx"><col class="c-csn"><col class="c-time"><col class="c-eq"><col class="c-hmr"><col class="c-kmr"><col class="c-qty"><col class="c-op"><col class="c-run"><col class="c-avg"><col class="c-st"><col class="c-act"><col class="c-del"></colgroup>
        <thead><tr><th class="idx">S.No.</th><th class="csn">Card S.No.</th><th>Time</th><th>Equipment</th><th class="n">HMR</th><th class="n">KMR</th><th class="n">Qty (L)</th><th>Operator / Driver</th><th class="n">Run</th><th class="n">Average</th><th>Status</th><th></th><th class="del"></th></tr></thead>
        <tbody id="rows"></tbody>
        <tfoot><tr><td></td><td></td><td colspan="4">Total issued (entries)</td><td class="n" id="totQty">0</td><td colspan="6"></td></tr></tfoot>
      </table></div>
      <datalist id="eqList"></datalist><datalist id="drvList">${(data.drivers ?? []).map(name => `<option value="${esc(name)}"></option>`).join('')}</datalist>
      ${data.drivers?.length ? '' : '<p class="hint" id="drvNone">The Driver Master list did not come from Pulse just now. Type the names, or refresh the page to try again.</p>'}
      <div class="tbl-foot">
        <span class="add-row"><select id="addGrp" aria-label="Equipment group">${groups.map(group => `<option>${group}</option>`).join('')}</select><button class="btn sm" type="button" id="bAdd">＋ Add Missing Entry</button></span>
        <div class="legend"><span><i class="lg-low"></i>Hard to read · check with scan</span><span><i class="lg-err"></i>Rule not met</span></div>
      </div>
    </div>
  </div>
 </div>

 <aside class="panel scan" id="scanPanel">
   <div class="panel-head"><h2>Scanned Card</h2><span class="sub">Click to zoom</span></div>
   <div class="panel-body" id="scanBody"></div>
 </aside>
</div>
<div class="footer" id="scanFoot" hidden><div class="in">
  <span class="sum" id="footSum"></span><span class="grow"></span>
  <button class="btn" type="button" id="bReset">Reset</button>
  <button class="btn" type="button" id="bDraft">Save as Draft</button>
  <input id="revBy" placeholder="Reviewed by (name)*" maxlength="200" aria-label="Reviewed by">
  <button class="btn primary" type="button" id="bPost" disabled>Post Issue Register</button>
</div></div>
</div>

<div id="manPage">
 <div class="panel mform">
  <div class="panel-head"><h2>Diesel Issue Entry</h2><span class="sub">Fields marked <span class="req">*</span> are required</span></div>
  <div class="panel-body mlayout"><div class="mfields">
   <div class="msec">
    <div class="mh"><i>1</i>Entry Details</div>
    <div class="fgrid">
     <div class="field"><label for="m_loc">Location${req}</label><select id="m_loc"></select><span class="help"></span></div>
     <div class="field"><label for="m_date">Date${req}</label><input type="date" id="m_date" min="${esc(earliest)}" max="${esc(today)}" value="${esc(today)}"><span class="help"></span></div>
     <div class="field"><label>Shift${req}</label><div class="seg" id="m_shift" tabindex="0" role="radiogroup" aria-label="Shift"><button type="button" tabindex="-1" data-s="Morning"><u>M</u>orning</button><button type="button" tabindex="-1" data-s="Evening"><u>E</u>vening</button></div><span class="help">← → or M / E</span></div>
     <div class="field"><label for="m_doc">Document Type${req}</label><input id="m_doc" value="${fixedDocumentType.E11}" readonly aria-readonly="true" tabindex="-1"><span class="help">Always CONSUMPTION</span></div>
    </div>
   </div>
   <div class="msec">
    <div class="mh"><i>2</i>Vehicle Details</div>
    <div class="fgrid">
     <div class="field"><label for="m_veh">Vehicle No.${req}</label><input id="m_veh" placeholder="Type or pick vehicle" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="m_vehTa" autocomplete="off" maxlength="60"><span class="help" id="m_vehH">&nbsp;</span></div>
     <div class="field"><label for="m_drv">Driver Name</label><input id="m_drv" placeholder="Employee ID or name" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="m_drvTa" autocomplete="off" maxlength="200"><span class="help" id="m_drvH"></span></div>
     <div class="field"><label for="m_kmr">KMR (Closing)</label><input id="m_kmr" type="number" inputmode="decimal" step="any" min="0"><span class="help" id="m_kmrH">&nbsp;</span></div>
     <div class="field"><label for="m_hmr">HMR (Closing)</label><input id="m_hmr" type="number" inputmode="decimal" step="any" min="0"><span class="help" id="m_hmrH">&nbsp;</span></div>
    </div>
    
   </div>
   <div class="msec">
    <div class="mh"><i>3</i>Storage &amp; Issue</div>
    <div class="fgrid">
      <div class="field cb"><label for="m_sto">Storage Location${req}</label><input id="m_sto" placeholder="Bowser door no. e.g. B12" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="m_stoL"><div class="cbl" id="m_stoL" hidden></div><span class="help" id="m_stoH">&nbsp;</span></div>
      <div class="field"><label for="m_qty">Diesel Quantity (L)${req}</label><input id="m_qty" type="number" inputmode="decimal" step="any" min="0"><span class="help" id="m_qtyH">&nbsp;</span></div>
      <div class="field"><label for="m_rate">Rate (₹/L)</label><input id="m_rate" readonly tabindex="-1" placeholder="From GRN · FIFO"><span class="help" id="m_rateH">&nbsp;</span></div>
      <div class="field"><label for="m_amt">Amount (₹)</label><input id="m_amt" readonly tabindex="-1" placeholder="Qty × rate"><span class="help"></span></div>
      <div class="field"><label for="m_cmr">Closing Meter Reading</label><input id="m_cmr" type="number" inputmode="decimal" step="any" min="0" placeholder="Optional"><span class="help">&nbsp;</span></div>
      <div class="field"><label for="m_why">Remark</label><select id="m_why"><option value="">Select if needed</option>${manualReasons.map(reason => `<option>${esc(reason)}</option>`).join('')}<option value="Other">Other – write remark</option></select><span class="help" id="m_whyH">&nbsp;</span></div>
      <div class="field s2"><label for="m_rm">Write Remark</label><input id="m_rm" placeholder="Optional" maxlength="2000"><span class="help"></span></div>
      <div class="field s2 twice" id="m_twiceF" hidden><label for="m_twice">Reason for second filling${req}</label><select id="m_twice"><option value="">Select reason</option><option>Tank top-up after breakdown</option><option>Double shift on the same vehicle</option><option>Moved to another face or job</option><option>First filling was short</option><option>Confirmed with supervisor</option></select><span class="help" id="m_twiceH">&nbsp;</span></div>
    </div>
   </div>
  </div>
  <aside class="mside" aria-label="Issue summary">
   <div class="mside-h">Issue Summary</div>
   <div class="mside-g"><span class="mside-t">Vehicle</span>
    <div class="kv"><span>Last Closing</span><b id="m_last" class="dim">—</b></div>
    <div class="kv"><span>Running</span><b id="m_run" class="dim">—</b></div>
    <div class="kv"><span>Average</span><b id="m_avg" class="dim">—</b></div></div>
   <div class="mside-g"><span class="mside-t">Bowser / Tank</span>
    <div class="kv"><span>Location</span><b id="m_curloc">—</b></div>
    <div class="kv"><span>In Stock</span><b id="m_stk" class="dim">—</b></div>
    <div class="kv hi"><span>After Issue</span><b id="m_aft" class="dim">—</b></div>
    <div class="kv"><span>Issued This Shift</span><b id="m_shi" class="dim">—</b></div></div>
  </aside></div>
  <div class="panel-foot" id="manFoot">
   <span class="foot-note" id="m_foot"></span><span class="grow"></span>
   <button class="btn" type="button" id="mClear">Clear</button>
   <button class="btn" type="button" id="mSave">${data.mayPost === false ? 'Send for Posting' : 'Save'}</button>
   <button class="btn primary" type="button" id="mSaveNew">${data.mayPost === false ? 'Send &amp; New' : 'Save &amp; New'}</button>
  </div>
 </div>

 <div class="panel">
   <div class="panel-head"><h2>Entries This Shift</h2><span class="sub" id="m_listSub"></span></div>
   <div class="panel-body list-body">
     <div class="table-wrap"><table id="mList">
       <thead><tr><th>Entry No.</th><th>Time</th><th>Vehicle</th><th>Driver</th><th class="n">Reading</th><th class="n">Running</th><th class="n">Average</th><th class="n">Qty (L)</th><th class="n">Rate (₹/L)</th><th class="n">Amount (₹)</th><th>Remark</th><th>Storage</th></tr></thead>
       <tbody id="mRows"><tr class="empty"><td colspan="12">No entries saved for this shift yet</td></tr></tbody>
     </table></div>
   </div>
 </div>
</div>
<div class="toast" id="toast" role="status"></div>
</div>`;
}

// A saved entry made on the Diesel Issue Register form, every box locked.
export function fuelIssueView(doc) {
  const d = doc.data, r = doc.result ?? {};
  const box = (label, value) => `<div class="field"><span class="lbl">${esc(label)}</span><div class="ro">${esc(value === undefined || value === null || value === '' ? '—' : value)}</div></div>`;
  const figure = value => value === undefined ? '—' : fmt(value, 1);
  const run = [r.runKm !== undefined ? fmt(r.runKm, 1) + ' km' : '', r.runHr !== undefined ? fmt(r.runHr, 1) + ' hr' : ''].filter(Boolean).join(' · ') || '—';
  const avg = [r.kmPerLitre !== undefined ? fmt(r.kmPerLitre) + ' km/L' : '', r.litresPerHour !== undefined ? fmt(r.litresPerHour) + ' L/hr' : ''].filter(Boolean).join(' · ') || '—';
  const last = [r.lastKmr !== undefined ? fmt(r.lastKmr, 1) + ' km' : '', r.lastHmr !== undefined ? fmt(r.lastHmr, 1) + ' hr' : ''].filter(Boolean).join(' · ') || '—';
  // A draft has taken no stock and has no voucher, whatever was worked out for it before.
  const draft = doc.status === 'Draft', lots = draft ? [] : r.lots ?? [];
  const waiting = doc.status === 'Pending posting';
  return `<div class="fir fir-view">${waiting ? '<p class="fi-draft" role="status"><b>Pending for posting.</b> The stock is taken and the voucher is made when the office posts it from <a href="/entries/fuel-issue/pending">Pending for Posting</a>.</p>' : ''}${doc.postedBy ? `<p class="fi-draft fi-posted">Made by ${esc(doc.createdBy ?? '—')} · Posted by ${esc(doc.postedBy.by || '—')} · ${esc(when(doc.postedBy.at))}</p>` : ''}${draft ? '<p class="fi-draft" role="status"><b>Draft · not posted.</b> No stock is taken and there is no voucher. Press Edit / Delete, then Edit, and save it to post it.</p>' : ''}
  <div class="panel mform"><div class="panel-head"><h2>Diesel Issue Entry</h2><span class="sub">${esc(d.source ?? '')}${d.reviewedBy ? ' · Reviewed by ' + esc(d.reviewedBy) : ''}</span></div><div class="panel-body">
   <div class="msec"><div class="mh"><i>1</i>Entry Details</div><div class="fgrid">${box('Location', d.location)}${d.documentType ? box('Document Type', d.documentType) : ''}${box('Posting Date', dmy(doc.day))}${box('Shift', d.shift)}${box('Time', d.time)}</div></div>
   <div class="msec"><div class="mh"><i>2</i>Vehicle Details</div><div class="fgrid">${box('Vehicle No.', d.vehicle)}${box('Driver Name', d.driver)}${box('KMR (Closing)', figure(d.kmr))}${box('HMR (Closing)', figure(d.hmr))}
     <div class="snum istrip"><div><span>Last Closing</span><b>${esc(last)}</b></div><div><span>Running</span><b>${esc(run)}</b></div><div><span>Average</span><b>${esc(avg)}</b></div></div></div></div>
   <div class="msec"><div class="mh"><i>3</i>Storage &amp; Issue</div><div class="fgrid">${box('Storage Location', d.storage)}${box('Diesel Quantity (L)', fmt(d.litres))}${box('Rate (₹/L)', draft || r.rate === undefined ? '' : fmt(r.rate))}${box('Amount (₹)', draft || r.value === undefined ? '' : fmt(r.value))}${d.closingMeter !== undefined ? box('Closing Meter Reading', figure(d.closingMeter)) : ''}${box('Remark', d.remarks)}${d.override ? box('Accepted with reason', d.override) : ''}</div></div>
  </div></div>
  <div class="panel"><div class="panel-head"><h2>Stock Taken</h2><span class="sub">Oldest GRN first</span></div><div class="panel-body list-body"><div class="table-wrap"><table>
    <thead><tr><th>Material Ref.</th><th>GRN Date</th><th class="n">Diesel Qty (L)</th><th class="n">Rate (₹/L)</th><th class="n">Value (₹)</th></tr></thead>
    <tbody>${lots.length ? lots.map(lot => `<tr><td class="t">${esc(lot.ref)}</td><td class="t">${dmy(lot.date)}</td><td class="t n"><b>${fmt(lot.take)}</b></td><td class="t n">${fmt(lot.rate)}</td><td class="t n">${fmt(lot.take * lot.rate)}</td></tr>`).join('') : '<tr class="empty"><td colspan="5">No stock lots recorded</td></tr>'}</tbody>
  </table></div></div></div>
</div>`;
}
