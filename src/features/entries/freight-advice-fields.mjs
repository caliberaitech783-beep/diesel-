// The Freight Advice form (Debit note and freight bill): bill details, trip-wise freight from the transporter's GRNs,
// and the footer with deductions and net payable. Laid out like the Purchase Bill & Pass form.
import { entryDayMin } from './entry-rules.mjs';
import { locationName, locations } from './site-locations.mjs';
import { accountVendors } from './account-vendors.mjs';
import { freightTrips, grnTrip } from './freight-advice.mjs';
import { freightDebitNote } from './freight-debit-note.mjs';
import { gstModes, tdsRates, passOnChoices, rateRules, tdsBases, transTypes, freightTypes, supplyNatures, footerNatures } from './assets/freight-advice-figures.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const star = '<b class="req" aria-hidden="true">*</b>';
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const rowsOf = value => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) { try { const rows = JSON.parse(value); return Array.isArray(rows) ? rows : []; } catch { return []; } }
  return [];
};
const stateOf = doc => doc.status === 'Posted' ? ['Passed', 'passed'] : doc.rev > 0 && doc.status === 'Draft' ? ['Saved · Pass Pending', 'saved'] : doc.rev > 0 ? [doc.status, ''] : ['Draft', ''];

export function freightAdviceHeading(doc) {
  const [label, tone] = stateOf(doc);
  return `<div class="order-heading pb-heading fa-heading"><span class="pb-mark" aria-hidden="true">FA</span>
    <div><p class="pb-eyebrow">Accounts · Freight Bill &amp; Debit Note</p><h1>Freight Advice <span class="pb-status${tone ? ' ' + tone : ''}">${esc(label)}</span></h1></div>
    ${doc.rev > 0 ? `<button type="button" class="fa-delete" data-fa-delete="${esc(doc.id)}" title="Delete this Freight Advice and the vouchers made for it">Delete</button>` : ''}</div>`;
}

export function freightAdviceFields(actor, doc, meta, rows) {
  const d = doc.data, r = doc.result ?? {}, posted = doc.status === 'Posted';
  const value = (key, fallback = '') => esc(d[key] ?? fallback);
  // A new advice opens on the location of the person's site; a saved one shows its own.
  const location = d.location ?? (locationName(doc.site) || '');
  // Pending trips: the posted GRNs with a transporter and no freight advice, of every site this person passes
  // freight bills for. A saved advice shows its own trips.
  const pending = actor.freightTrips ?? freightTrips(rows, doc.site, doc.id).map(trip => ({ ...trip, site: doc.site, location: locationName(doc.site) || doc.site }));
  const places = [...new Set([...locations.map(row => row.name), ...pending.map(trip => trip.location), location].filter(Boolean))];
  const savedTrips = posted && Array.isArray(r.trips) ? r.trips : rowsOf(d.trips).map(trip => {
    const grn = rows.find(row => row.id === trip.grn && row.type === 'E7');
    return grn ? { ...grnTrip(grn, rows), site: grn.site, location: locationName(grn.site) || grn.site, ...trip } : trip;
  });
  const parties = [...new Set([...pending.map(trip => trip.transporter), ...accountVendors.map(row => row.name)])].filter(Boolean).sort((a, b) => a.localeCompare(b));
  const pans = Object.fromEntries(accountVendors.filter(row => row.pan).map(row => [row.name, row.pan]));
  const select = (key, list, fallback) => `<select name="${key}" data-fa-calc>${list.map(item => {
    const [code, label] = Array.isArray(item) ? item : typeof item === 'string' ? [item, item] : [item.code, item.label];
    return `<option value="${esc(code)}"${code === (d[key] ?? fallback) ? ' selected' : ''}>${esc(label)}</option>`;
  }).join('')}</select>`;
  const field = (label, control, help = '', extra = '') => `<div class="pb-field${extra}"><label>${label}</label>${control}<span class="pb-help">${help || '&nbsp;'}</span></div>`;
  const date = (key, label, required = false) => field(label + (required ? star : ''), `<input name="${key}" type="date"${required ? ' data-required="true"' : ''} max="${esc(actor.businessDay ?? doc.day)}" value="${value(key)}" data-fa-calc>`);
  const check = (key, label, on) => `<div class="pb-field fa-check"><label><input type="checkbox" form="fa-controls" data-fa-toggle="${key}"${(d[key] ?? (on ? 'Yes' : 'No')) === 'Yes' ? ' checked' : ''}> ${label}</label>
    <input type="hidden" name="${key}" value="${esc(d[key] ?? (on ? 'Yes' : 'No'))}"><span class="pb-help">&nbsp;</span></div>`;
  const panel = (number, title, note, body) => `<section class="pb-panel"><div class="pb-panel-head"><h2><i>${number}</i>${title}</h2>${note}</div>${body}</section>`;
  const vouchers = [['Voucher No.', r.voucher?.number, r.voucher?.id], ['Debit Note No. (shortage recovery)', r.debitNote?.number, r.debitNote?.id]];
  // The transporter's debit note of a passed bill with a shortage: a PDF numbered as the freight voucher. Its box opens the PDF.
  const note = posted && !r.debitNote?.id ? freightDebitNote(doc) : null;
  const numberBox = ([label, number, id]) => note && label.startsWith('Debit Note')
    ? field(label, `<div class="pb-ro"><a href="/entries/record/${esc(doc.id)}/debit-note.pdf" title="Open the debit note PDF">${esc(note.number)}</a></div>`, '₹ ' + note.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' · opens the debit note PDF')
    : field(label, `<div class="pb-ro">${id ? `<a href="/entries/record/${esc(id)}">${esc(number)}</a>` : esc(posted ? '—' : 'Made on pass')}</div>`, posted && !id && label.startsWith('Debit Note') ? 'Nothing was deducted' : '');

  return `<div class="pb-sheet fa-sheet" data-fa-sheet>
    <script type="application/json" data-fa-pending>${json(pending)}</script>
    <script type="application/json" data-fa-saved>${json(savedTrips)}</script>
    <script type="application/json" data-fa-pans>${json(pans)}</script>
    <input type="hidden" name="trips" value="${esc(JSON.stringify(rowsOf(d.trips)))}">
    ${panel(1, 'Freight Advice Details', '', `<div class="pb-body"><div class="pb-grid">
      ${field('Location' + star, `<select name="location" data-required="true" data-fa-location><option value=""${location ? '' : ' selected'}>Select</option>${places.map(name => `<option${name === location ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select>`, '<span data-fa-loc-note></span>')}
      ${field('Frt Adv Posting Date' + star, `<input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}">`)}
      ${field('Transporter / Credit A/c' + star, `<input name="party" list="fa-parties" data-required="true" data-fa-party placeholder="Type or pick transporter" autocomplete="off" value="${value('party')}"><datalist id="fa-parties">${parties.map(name => `<option value="${esc(name)}">`).join('')}</datalist>`, '<span data-fa-pan></span>')}
      <div class="pb-field fa-dates"><label>From Date / To Date</label><div><input name="fromDate" type="date" aria-label="From Date" value="${value('fromDate')}" data-fa-calc><input name="toDate" type="date" aria-label="To Date" value="${value('toDate')}" data-fa-calc></div><span class="pb-help">Trips reached in these dates</span></div>
      ${field('Party Bill No.' + star, `<input name="bill" data-required="true" maxlength="60" autocomplete="off" placeholder="Transporter bill no." value="${value('bill')}" data-fa-calc>`)}
      ${date('billDate', 'Bill Date', true)}
      ${field('Freight Type', select('freightType', d.freightType && !freightTypes.includes(d.freightType) ? [...freightTypes, d.freightType] : freightTypes, 'To Pay (Outsourced)'))}
      ${field('Trans. Type', select('transType', transTypes, 'INTER'))}
      ${field('Supply Nature', select('supplyNature', supplyNatures, 'Taxable Supplies'))}
      ${field('Footer Nature', select('footerNature', footerNatures, 'INPUT-SERVICE'))}
      ${field('GST on Freight', select('gstMode', gstModes, 'FCM18'))}
      ${field('TDS Nature', '<div class="pb-ro">TRANSPORTATION (194C)</div>')}
      ${field('TDS Rate', select('tdsRate', tdsRates, '2'))}
      ${field('TDS Calculated On', select('tdsOn', tdsBases, 'PASS'))}
      ${field('Pass On Qty', select('passOn', passOnChoices, 'LEAST'))}
      ${field('Rate Rule', select('rateRule', rateRules, 'BILL'), 'Lower Rate caps each trip at its PO freight rate')}
      ${check('itemFooter', 'Item wise Footer', false)}
      <p class="fa-note">TDS is rounded to the nearest ₹ 1 on every trip.</p>
      ${field('Remark', `<input name="remark" maxlength="500" placeholder="Optional" value="${value('remark')}">`, '', ' fa-wide')}
    </div></div>`)}
    ${panel(2, 'Trip-wise Freight (LR / GRN)', `<div class="fa-side"><span data-fa-count></span>
      <select form="fa-controls" data-fa-add aria-label="Add a trip"><option value="">+ Add Trip</option></select>
      <button type="button" class="pb-btn-sm fa-get" data-fa-get>Get Record</button></div>`, `<div class="pb-body"><div class="pb-table fa-table"><table>
      <thead><tr><th rowspan="2">SN</th><th rowspan="2">Module No (GRN)</th><th rowspan="2">LR No.</th><th rowspan="2">LR Date</th><th rowspan="2">Vehicle No</th>
        <th colspan="3">Quantity</th><th rowspan="2">Reached Date</th><th colspan="3">Shortage</th>
        <th rowspan="2" class="n">Rate (PO)</th><th rowspan="2">Unit</th><th rowspan="2" class="n">Billed Freight</th><th rowspan="2" class="n">Pass Freight</th>
        <th rowspan="2" class="n">Freight Ded.</th><th rowspan="2" class="n">GST</th><th rowspan="2" class="n">Gross Freight</th>
        <th rowspan="2" class="n">TDS On</th><th rowspan="2" class="n">TDS</th><th rowspan="2" class="n">Shortage Ded.</th><th rowspan="2" class="n">Net Payable</th><th rowspan="2" class="fa-x"></th></tr>
        <tr><th class="n">Chalan</th><th class="n">Reached</th><th class="n">Pass</th><th class="n">Qty</th><th class="n">Ded. Qty</th><th class="n">Ded. Rate</th></tr></thead>
      <tbody data-fa-rows><tr><td colspan="25" class="pb-empty">Pick the transporter and press Get Record to load its pending GRNs</td></tr></tbody>
      <tfoot><tr data-fa-total></tr></tfoot></table></div>
      <p class="fa-hint">The rate is the freight rate of each trip's purchase order. The whole shortage is deducted at the Ded. Rate. A yellow row has a shortage.</p></div>`)}
    ${panel(3, 'Footer, Deductions &amp; Net Payable', '', `<div class="pb-body fa-foot"><div class="fa-foot-left">
      ${field('Narration (auto)', '<textarea form="fa-controls" data-fa-narration rows="3" readonly></textarea>', '', ' fa-wide')}
      ${vouchers.map(numberBox).join('')}
    </div><div class="pb-table fa-ft"><table>
      <thead><tr><th>Footer</th><th class="n">%</th><th class="n">Billed</th><th class="n">Pass</th></tr></thead>
      <tbody><tr><td>Freight Total</td><td></td><td class="n" data-fa="billed"></td><td class="n" data-fa="passAmt"></td></tr>
        <tr data-fa-g1><td data-fa="g1l">IGST</td><td class="n" data-fa="g1p"></td><td class="n" data-fa="g1b"></td><td class="n" data-fa="g1v"></td></tr>
        <tr data-fa-g2><td>SGST</td><td class="n" data-fa="g2p"></td><td class="n" data-fa="g2b"></td><td class="n" data-fa="g2v"></td></tr>
        <tr class="tot"><td>Gross Freight</td><td></td><td class="n" data-fa="grossBilled"></td><td class="n" data-fa="gross"></td></tr>
        <tr><td>(−) TDS Amount</td><td class="n" data-fa="tdsP"></td><td></td><td class="n neg" data-fa="tds"></td></tr>
        <tr><td>(−) Deduction Amount <span class="fa-tag" data-fa="dedQty"></span></td><td></td><td></td><td class="n neg" data-fa="shortageDed"></td></tr>
        <tr class="memo" data-fa-rcm><td>RCM Liability (memo – company pays to Govt)</td><td class="n" data-fa="rcmP"></td><td></td><td class="n" data-fa="rcm"></td></tr>
        <tr class="net"><td>Net Payable Amount</td><td></td><td></td><td class="n" data-fa="net"></td></tr></tbody></table></div></div>`)}
    <p class="grn-hint">Fields marked ${star} are required. Save keeps the advice for passing later; Save &amp; Pass posts it with its freight voucher and, for a shortage, a debit note.</p></div>`;
}

// An older one-GRN debit note keeps its plain heading, with Delete for the person who made it or an administrator.
export function debitNoteHeading(doc, name) {
  return `<div class="order-heading fa-heading fa-plain"><h1>${esc(name)}</h1>
    ${doc.rev > 0 ? `<button type="button" class="fa-delete" data-fa-delete="${esc(doc.id)}" title="Delete this debit note">Delete</button>` : ''}</div>`;
}
