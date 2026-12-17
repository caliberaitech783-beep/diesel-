// The Debit note (E23) form, laid out as the Debit Note template: Debit note information, Reference details,
// Item details and Amount and GST. The lines and totals are worked live by assets/debit-note-form.js.
import { esc } from './entry-shell.mjs';
import { entryDayMin } from './entry-rules.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { accountVendors } from './account-vendors.mjs';
import { debitNoteLines, debitNoteVoucher } from './debit-note.mjs';
import { debitNoteFigures, debitNoteGstRates, debitNoteModules, debitNoteReasons, debitNoteTransTypes, rupeesInWords } from './assets/debit-note-figures.js';

const star = '<span class="req" aria-hidden="true">*</span>';
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const money = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function debitNoteHeading(doc) {
  const number = doc.number ? formatIndentNumber(doc.number) : '';
  return `<div class="order-heading dn-heading"><span class="dn-mark" aria-hidden="true">DN</span><div><p class="dn-eyebrow">Accounts · Diesel Department</p>
    <h1>Debit note <span class="dn-status">${esc(doc.status === 'Posted' ? 'Saved' : 'Draft')}</span></h1></div>
    <dl class="dn-meta"><div><dt>Doc type</dt><dd>DEBIT NOTE</dd></div>${number ? `<div><dt>Debit note no.</dt><dd>${esc(number)}</dd></div>` : ''}</dl>
    <button type="button" class="secondary dn-print" data-dn-print>Print</button></div>`;
}

export function debitNoteFields(actor, doc) {
  const d = doc.data ?? {}, choices = { sites: [], refs: [], accounts: [], defaults: {}, ...actor.debitNoteChoices };
  const value = key => esc(d[key] ?? '');
  const sites = [...choices.sites]; if (d.location && !sites.includes(d.location)) sites.push(d.location);
  const parties = accountVendors.map(vendor => vendor.name); if (d.party && !parties.includes(d.party)) parties.push(d.party);
  const option = (list, current, blank = 'Select') => (blank ? `<option value=""${current ? '' : ' selected'}>${blank}</option>` : '') + list.map(item => `<option${item === current ? ' selected' : ''}>${esc(item)}</option>`).join('');
  const field = (label, control, extra = '') => `<div class="dn-f${extra}"><label><span class="dn-l">${label}</span>${control}</label></div>`;
  const saved = debitNoteLines(d.lines), lines = saved.length ? saved : doc.rev ? [] : [{ description: '', sac: '', qty: '', unit: '', rate: '' }];
  const transType = d.transType ?? (doc.rev ? '' : 'GST Inter State'), gstRate = String(d.gstRate ?? (doc.rev ? '' : '18'));
  const figures = debitNoteFigures(saved, { gstRate, transType });
  const posting = saved.length && d.party ? debitNoteVoucher({ ...doc, result: { party: d.party, amount: figures.amount, taxable: figures.taxable, roundOff: figures.roundOff,
    ...(figures.inter ? { igst: figures.igst } : { cgst: figures.cgst, sgst: figures.sgst }) } }) : {};
  const vLines = posting.data?.lines ?? [], vTotal = side => money(vLines.filter(line => line.side === side).reduce((sum, line) => sum + line.amount, 0));
  const cell = (index, key, line, attrs = '') => `<input data-dn-cell="${key}" value="${esc(line[key] ?? '')}" aria-label="${esc(key)} of line ${index + 1}"${attrs}>`;
  const lineRow = (line, index) => `<tr><td class="dn-sn">${index + 1}</td><td>${cell(index, 'description', line, ' maxlength="200"')}</td><td>${cell(index, 'sac', line, ' maxlength="12"')}</td>
    <td>${cell(index, 'qty', line, ' type="number" min="0" step="0.001" class="n"')}</td><td>${cell(index, 'unit', line, ' maxlength="20"')}</td>
    <td>${cell(index, 'rate', line, ' type="number" min="0" step="0.01" class="n"')}</td><td class="dn-amt">${money(Number(line.qty) * Number(line.rate))}</td>
    <td class="dn-x"><button type="button" class="dn-remove" data-dn-remove title="Remove line" aria-label="Remove line ${index + 1}">✕</button></td></tr>`;
  return `<div class="dn" data-dn>
  <script type="application/json" data-dn-data>${json({ refs: choices.refs, defaults: choices.defaults })}</script>
  <section class="dn-panel">
   <div class="dn-sec"><span class="dn-no">01</span><h2>Debit note information</h2></div>
   <div class="dn-grid">
    ${field('Location' + star, `<select name="location" data-required="true">${option(sites, d.location ?? '')}</select>`)}
    ${field('Date' + star, `<input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}">`)}
    ${field('Party name' + star, `<select name="party" data-required="true" data-dn-party>${option(parties, d.party ?? '', 'Select party')}</select>`, ' dn-span2')}
    ${field('Trans. type' + star, `<select name="transType" data-required="true" data-dn-trans>${option(debitNoteTransTypes, transType, '')}</select>`)}
    ${field('Reason for issuing' + star, `<select name="reason" data-required="true">${option(debitNoteReasons, d.reason ?? (doc.rev ? '' : '07-Others'))}</select>`)}
   </div>
   <div class="dn-sec"><span class="dn-no">02</span><h2>Reference details</h2></div>
   <div class="dn-grid">
    ${field('Reference module', `<select name="refModule" data-dn-module>${option(debitNoteModules, d.refModule ?? '')}</select>`)}
    ${field('Reference no.', `<input name="refNo" list="dn-refs" data-dn-ref maxlength="60" autocomplete="off" placeholder="Type or pick the number" value="${value('refNo')}"><datalist id="dn-refs"></datalist>`)}
    ${field('Party invoice no.', `<input name="partyInvoiceNo" maxlength="60" value="${value('partyInvoiceNo')}">`)}
    ${field('Party invoice date', `<input name="partyInvoiceDate" type="date" value="${value('partyInvoiceDate')}">`)}
   </div>
   <div class="dn-sec"><span class="dn-no">03</span><h2>Item details</h2></div>
   <div class="dn-tbl"><table><thead><tr><th class="dn-sn">SN</th><th>Description</th><th class="dn-w-sac">SAC</th><th class="dn-w-qty n">Qty</th><th class="dn-w-unit">Unit</th><th class="dn-w-rate n">Rate (₹)</th><th class="dn-w-amt n">Amount (₹)</th><th class="dn-x"><span class="sr-only">Remove</span></th></tr></thead>
    <tbody data-dn-lines>${lines.map(lineRow).join('')}</tbody></table>
    <div class="dn-add"><button type="button" class="secondary" data-dn-add>+ Add line</button></div></div>
   <input type="hidden" name="lines" value="${esc(JSON.stringify(saved))}">
   <div class="dn-sec"><span class="dn-no">04</span><h2>Amount and GST</h2></div>
   <div class="dn-totals">
    <div>
     ${field('GST rate (%)' + star, `<select name="gstRate" data-required="true" data-dn-gst>${option(debitNoteGstRates, gstRate, '')}</select>`, ' dn-narrow')}
     ${field('Account to credit', `<input name="creditAccount" list="dn-accounts" data-dn-credit maxlength="160" autocomplete="off" placeholder="${esc(d.refModule === 'Purchase Bill' || d.refModule === 'GRN' ? choices.defaults.price ?? '' : choices.defaults.freight ?? 'Freight expenses')}" value="${value('creditAccount')}"><datalist id="dn-accounts">${choices.accounts.map(name => `<option value="${esc(name)}">`).join('')}</datalist>`)}
     ${field('Remark', `<textarea name="remark" maxlength="500" placeholder="Narration / reason">${value('remark')}</textarea>`)}
    </div>
    <div>
     <div class="dn-sum" data-dn-sum>
      <div><span>Taxable value</span><span data-dn-taxable>₹ ${money(figures.taxable)}</span></div>
      <div data-dn-inter${figures.inter ? '' : ' hidden'}><span>IGST @ <b data-dn-rate>${esc(gstRate || 0)}</b>%</span><span data-dn-igst>₹ ${money(figures.igst)}</span></div>
      <div data-dn-intra${figures.inter ? ' hidden' : ''}><span>CGST @ <b data-dn-half>${esc((Number(gstRate) || 0) / 2)}</b>%</span><span data-dn-cgst>₹ ${money(figures.cgst)}</span></div>
      <div data-dn-intra${figures.inter ? ' hidden' : ''}><span>SGST @ <b data-dn-half>${esc((Number(gstRate) || 0) / 2)}</b>%</span><span data-dn-sgst>₹ ${money(figures.sgst)}</span></div>
      <div><span>Round off</span><span data-dn-round>₹ ${money(figures.roundOff)}</span></div>
      <div class="dn-grand"><span>Debit note amount</span><span data-dn-total>₹ ${money(figures.amount)}</span></div>
     </div>
     <p class="dn-words">Amount in words: <b data-dn-words>${esc(rupeesInWords(figures.amount))}</b></p>
    </div>
   </div>
   <div class="dn-sec"><span class="dn-no">05</span><h2>Voucher</h2><span class="dn-sub">${doc.result?.voucher ? 'Posted as ' + esc(doc.result.voucher.number) : 'Posted by Pulse when the debit note is saved'}</span></div>
   <div class="dn-tbl"><table class="dn-vch"><thead><tr><th class="dn-sn">Dr / Cr</th><th>Particulars</th><th class="dn-w-amt n">Dr (₹)</th><th class="dn-w-amt n">Cr (₹)</th></tr></thead>
    <tbody data-dn-voucher>${vLines.map(line => `<tr><td>${esc(line.side)}</td><td>${esc(line.account)}</td><td class="n">${line.side === 'Dr' ? money(line.amount) : ''}</td><td class="n">${line.side === 'Cr' ? money(line.amount) : ''}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="2">Total</td><td class="n" data-dn-vdr>${vLines.length ? vTotal('Dr') : ''}</td><td class="n" data-dn-vcr>${vLines.length ? vTotal('Cr') : ''}</td></tr></tfoot></table></div>
   <p class="dn-words" data-dn-narration>${posting.data ? 'Narration: ' + esc(posting.data.narration) : ''}</p>
  </section></div>`;
}
