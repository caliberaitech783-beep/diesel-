// The Supplier bill match (E8) form, laid out as the Purchase Bill & Pass template: bill details, material and GRN, pass.
import { entryDayMin } from './entry-rules.mjs';
import { locations, locationName } from './site-locations.mjs';
import { accountVendors } from './account-vendors.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { grnBill } from './supplier-bills.mjs';
import { natureOfSupply } from './assets/supplier-bill-figures.js';
import { tdsRowFor } from './assets/purchase-order-rates.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const star = '<b class="req" aria-hidden="true">*</b>';
const stamp = value => value ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
  .format(new Date(value)).replace(/\//g, '-').replace(',', '').toUpperCase() : '';

const stateOf = doc => doc.status === 'Posted' ? ['Passed', 'passed'] : doc.rev > 0 && doc.status === 'Draft' ? ['Bill Saved · Pass Pending', 'saved']
  : doc.rev > 0 ? [doc.status, ''] : ['Draft', ''];

export function supplierBillHeading(doc, actor) {
  const [label, tone] = stateOf(doc), drafts = actor?.supplierBills?.drafts ?? [];
  const creator = doc.createdBy ?? actor?.employee?.name ?? '';
  const pending = doc.status === 'Posted' || !drafts.length ? '' : `<details class="pb-pending"><summary>Pending Pass <b>${drafts.length}</b></summary><div class="pb-pending-list">
      <p>Bills saved · pass pending</p>${drafts.map(row => `<a href="/entries/record/${esc(row.id)}"><b>${esc(row.bill || 'Bill')}</b><small>${esc(row.party)} · ${esc(row.site)}</small></a>`).join('')}</div></details>`;
  return `<div class="order-heading pb-heading"><span class="pb-mark" aria-hidden="true">PB</span>
    <div><p class="pb-eyebrow">Purchase · Bill Entry &amp; Pass</p><h1>Purchase Bill <span class="pb-status${tone ? ' ' + tone : ''}">${esc(label)}</span></h1></div>
    ${pending}<div class="pb-docs">
      <div${doc.number ? '' : ' class="pend"'}><span>Bill Entry No.</span><b>${esc(doc.number ? formatIndentNumber(doc.number) : 'Auto-generated')}</b><small>${doc.number ? 'Passed' : 'On pass'}</small></div>
      <div${doc.status === 'Posted' ? '' : ' class="pend"'}><span>Pass Date</span><b>${esc(doc.status === 'Posted' && doc.data?.passDate ? doc.data.passDate.split('-').reverse().join('-') : 'Pending')}</b><small>&nbsp;</small></div>
      <div><span>Created On</span><b>${esc(doc.created ? stamp(doc.created).split(' ')[0] : '—')}</b><small>${esc(doc.created ? stamp(doc.created).split(' ').slice(1).join(' ') : ' ')}</small></div>
      <div><span>Created By</span><b>${esc(creator || '—')}</b><small>${esc(actor?.employee?.designation ?? 'Accounts')}</small></div></div></div>`;
}

export function supplierBillFields(actor, doc, meta, rows) {
  const d = doc.data, saved = doc.rev > 0;
  // The pending bills come from every site this person passes bills for; a saved bill always offers its own GRN.
  const choices = [...(actor.supplierBills?.bills ?? [])];
  const own = d.grn && rows.find(row => row.id === d.grn && row.type === 'E7');
  if (own && !choices.some(bill => bill.id === own.id)) choices.push(grnBill(own, rows));
  const current = choices.find(bill => bill.id === d.grn);
  // A new bill opens with nothing chosen; a saved one shows its own location.
  const location = d.location ?? (saved ? locationName(doc.site) : '');
  const parties = [...new Set([...accountVendors.map(row => row.name), ...choices.map(bill => bill.party)])].filter(Boolean).sort((a, b) => a.localeCompare(b));
  const vendors = Object.fromEntries(accountVendors.map(row => [row.name, { city: row.city, gstin: row.gstin, pan: row.pan, tdsNature: row.tdsNature, tdsPayee: row.tdsPayee }]));
  // TDS nature lists the Tax Master (TDS) records, each with its rate; NO TDS for a bill without a deduction.
  const natures = [...new Map((actor.tdsRates ?? []).filter(row => row.label).map(row => [row.label, row])).values()];
  const natureOptions = [...natures.map(row => [row.label, row.rate]), ['NO TDS', 0]];
  if (d.tdsNature && !natureOptions.some(([label]) => label === d.tdsNature)) natureOptions.push([d.tdsNature, '']);
  const partyRule = current ? tdsRowFor(actor.tdsRates, { nature: current.tdsNature, payee: current.tdsPayee }) : undefined;
  const value = key => esc(d[key] ?? '');
  const num = (key, label, attrs = '') => `<input name="${key}" type="number" min="0" step="any" inputmode="decimal" aria-label="${esc(label)}" value="${value(key)}" ${attrs}>`;
  const ro = (id, text) => `<div class="pb-ro" data-pb="${id}">${esc(text || '—')}</div>`;
  const field = (label, control, help = '', extra = '') => `<div class="pb-field${extra}"><label>${label}</label>${control}<span class="pb-help"${help ? '' : ''}>${help || '&nbsp;'}</span></div>`;
  const files = Array.isArray(d.invoiceFile) ? d.invoiceFile : [];
  const panel = (number, title, note, body) => `<section class="pb-panel"><div class="pb-panel-head"><h2><i>${number}</i>${title}</h2>${note}</div>${body}</section>`;

  return `<div class="pb-sheet" data-pb-sheet data-saved="${saved && doc.status === 'Draft' ? 'true' : 'false'}" data-rule="${esc(partyRule ? JSON.stringify({ label: partyRule.label, rate: partyRule.rate }) : '')}">
    <script type="application/json" data-pb-bills>${JSON.stringify(choices).replace(/</g, '\\u003c')}</script>
    <script type="application/json" data-pb-vendors>${JSON.stringify(vendors).replace(/</g, '\\u003c')}</script>
    ${panel(1, 'Bill Details', '<button type="button" class="pb-btn-sm" data-pb-edit hidden>Edit Bill</button>', `<div class="pb-body pb-bill" data-pb-bill><div class="pb-grid">
      ${field('Location' + star, `<select name="location" data-required="true" data-pb-location><option value=""${location ? '' : ' selected'}>Select</option>${locations.map(row => `<option${row.name === location ? ' selected' : ''}>${esc(row.name)}</option>`).join('')}${location && !locations.some(row => row.name === location) ? `<option selected>${esc(location)}</option>` : ''}</select>`)}
      ${field('Rec Date' + star, `<input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}">`)}
      ${field('Party Name' + star, `<input name="party" list="pb-parties" data-required="true" data-pb-party placeholder="Type or pick party" autocomplete="off" value="${value('party')}"><datalist id="pb-parties">${parties.map(name => `<option value="${esc(name)}">`).join('')}</datalist>`, current?.city ? `<b>${esc(current.city)}</b>` : '')}
      ${field('Bill No.' + star, `<input form="pb-bill-search" data-pb-bill-search placeholder="Pick pending GRN bill" autocomplete="off" aria-label="Bill No." value="${value('bill')}"><div class="pb-cbl" data-pb-bill-list role="listbox" hidden></div>
        <input type="hidden" name="bill" value="${value('bill')}"><input type="hidden" name="billDate" value="${value('billDate')}"><input type="hidden" name="grn" value="${value('grn')}">`, current ? `GRN <b>${esc(current.grn.no)}</b>` : '', ' pb-cb')}
      ${field('P.O. No.', ro('po', current?.po))}${field('Bill Date', ro('billDate', current?.billDate?.split('-').reverse().join('-')))}
      ${field('Party GSTIN', ro('gstin', current?.gstin))}${field('Party PAN', ro('pan', current?.pan))}
      ${field('Transaction Type', ro('transactionType', current?.transactionType))}${field('Currency', ro('currency', current ? 'Rs. · 1' : ''))}
      ${field('Nature of Supply' + star, `<select name="supplyNature" data-required="true"><option value=""${d.supplyNature ? '' : ' selected'}>Select</option>${natureOfSupply.map(kind => `<option${kind === d.supplyNature ? ' selected' : ''}>${esc(kind)}</option>`).join('')}</select>`)}
      ${field('Last 3 Digit GSTIN' + star, `<input name="gstinLast3" data-required="true" data-pb-gstin maxlength="3" autocomplete="off" autocapitalize="characters" value="${value('gstinLast3')}">`, '', ' pb-gst')}
      ${field('Remark', `<input name="remark" maxlength="500" placeholder="Optional" value="${value('remark')}">`, '', ' pb-s2')}
    </div></div>`)}
    ${panel(2, 'Material &amp; GRN', '<span class="pb-sub" data-pb="materials"></span>', `<div class="pb-split"><div>
      <div class="pb-gstrip"><div><span>GRN No.</span><b data-pb="grnNo">${esc(current?.grn.no || '—')}</b></div><div><span>GRN Date</span><b data-pb="grnDay">${esc(current?.grn.day?.split('-').reverse().join('-') || '—')}</b></div>
        <div><span>Challan / Bill No.</span><b data-pb="challan">${esc(current?.grn.challan || '—')}</b></div><div><span>Vehicle No.</span><b data-pb="vehicle">${esc(current?.grn.vehicle || '—')}</b></div></div>
      <div class="pb-table"><table><thead><tr><th>SN</th><th>P.O. No.</th><th>Material</th><th>HSN</th><th>Unit</th><th class="n">Challan Qty</th><th class="n">Rec. Qty</th><th class="n">Rate</th><th class="n">Amount</th></tr></thead>
        <tbody data-pb-lines><tr><td colspan="9" class="pb-empty">Select party and bill no. to fetch materials</td></tr></tbody>
        <tfoot><tr><td colspan="5"></td><td class="n" data-pb="chq">—</td><td class="n" data-pb="rec">—</td><td></td><td class="n" data-pb="lineAmount">—</td></tr></tfoot></table></div></div>
      <div class="pb-sbox"><div class="pb-sh"><span>Footer</span><span>Leg.</span><span class="n">Rate</span><span class="n">Value</span></div>
        <div class="pb-srow sub"><span>Material Total</span><span></span><span></span><b data-pb="base">0.00</b></div>
        <div class="pb-srow"><span>Basic Excise Duty</span><span class="lg">OQA</span>${num('bedRate', 'Basic excise duty rate (₹/L)')}<b data-pb="bed">0.00</b></div>
        <div class="pb-srow"><span>VAT [S]</span><span class="lg">PRA</span>${num('vat', 'VAT percent')}<b data-pb="vat">0.00</b></div>
        <div class="pb-srow"><span>Round Off (+/-)</span><span class="lg">LSA</span><span></span><b class="pb-rnd" data-pb="roundOff" tabindex="0" title="Double-click to edit">0.00</b></div>
        <input type="hidden" name="roundOff" value="${value('roundOff')}">
        <div class="pb-srow tot"><span>P.B. Amount</span><span></span><span></span><b data-pb="pb">0.00</b></div></div></div>`)}
    ${panel(3, 'Pass', '<span class="pb-sub">Passed on challan quantity</span>', `<div class="pb-split"><div class="pb-passgrid">
      ${field('Pass Date' + star, `<input name="passDate" type="date" data-pass-required="Select the pass date." min="${esc(doc.day)}" max="${esc(actor.businessDay ?? doc.day)}" value="${value('passDate')}">`)}
      ${field('TDS Nature' + star, `<select name="tdsNature" data-pass-required="Select the TDS nature." data-pb-tds><option value="">Select</option>${natureOptions.map(([label, rate]) => `<option value="${esc(label)}" data-rate="${esc(rate)}"${label === d.tdsNature ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`)}
      ${field('Invoice Attachment' + star, `<label class="pb-drop${files.length ? ' has' : ''}" data-pb-drop><input type="file" name="invoiceFile" accept="image/png,image/jpeg,application/pdf" data-saved="${esc(JSON.stringify(files))}">⇪ <b data-pb="file">${esc(files.length ? files.map(file => file.name).join(', ') : 'Attach invoice')}</b></label>`, files.length && files[0].id ? `<a href="/entries/file/${esc(files[0].id)}">Open invoice</a>` : 'PDF, JPG, PNG · up to 5 MB')}
    </div><div class="pb-sbox">
      <div class="pb-srow sub"><span>Pass Amount</span><span></span><span></span><b data-pb="pass">0.00</b></div>
      <div class="pb-srow sub"><span>TDS On Amount</span><span></span><span></span><b data-pb="tdsOn">0.00</b></div>
      <div class="pb-srow"><span>TDS</span><span class="lg">%</span>${num('tdsPercent', 'TDS percent')}<b data-pb="tds">0.00</b></div>
      <div class="pb-srow"><span>Surcharge on TDS</span><span class="lg">%</span>${num('surchargePercent', 'Surcharge on TDS percent')}<b data-pb="surcharge">0.00</b></div>
      <div class="pb-srow"><span>Cess on TDS</span><span class="lg">%</span>${num('cessPercent', 'Cess on TDS percent')}<b data-pb="cess">0.00</b></div>
      <div class="pb-srow tot"><span>Net Balance</span><span></span><span></span><b data-pb="net">0.00</b></div></div></div>
      ${doc.status === 'Posted' ? `<div class="pb-post"><div><span>Bill Entry No.</span><b>${esc(formatIndentNumber(doc.number || ''))}</b></div><div><span>Pass Date</span><b>${esc((d.passDate ?? '').split('-').reverse().join('-'))}</b></div>
        <div><span>Pass Amount</span><b>${esc(money(doc.result.pbAmount))}</b></div><div><span>TDS</span><b>${esc(money((doc.result.tds ?? 0) + (doc.result.surcharge ?? 0) + (doc.result.cess ?? 0)))}</b></div>
        <div><span>Net Balance</span><b>${esc(money(doc.result.netBalance))}</b></div><div><span>Invoice</span><b>${esc(files.map(file => file.name).join(', ') || '—')}</b></div></div>` : ''}`)}
    <div class="pb-modal" data-pb-modal hidden><div class="pb-modal-box" role="dialog" aria-modal="true" aria-labelledby="pb-modal-title"><h3 id="pb-modal-title">Pass this bill?</h3><p>After passing, the bill is locked and posted.</p><div data-pb-modal-body></div>
      <div class="pb-modal-act"><button type="button" class="secondary" data-pb-no>Cancel</button><button type="button" class="pb-pass" data-pb-yes>✓ Pass Bill</button></div></div></div>
    <p class="grn-hint">Fields marked ${star} are required. Save Bill keeps the bill for passing later; Pass Bill posts it.</p></div>`;
}

const money = value => Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
