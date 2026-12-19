// The Voucher (E21) form, laid out as the Voucher template: Voucher Details, Account Entries, Narration & Attachment.
import { esc } from './entry-shell.mjs';
import { rupeesInWords } from './assets/purchase-order-totals.js';
import { entryDayMin } from './entry-rules.mjs';
import { voucherTypes, voucherModes, voucherLines, voucherTotals } from './voucher.mjs';
import { withQuantities } from './grn-voucher.mjs';

const star = '<span class="req" aria-hidden="true">*</span>';
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const money = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function voucherHeading(doc) {
  return `<div class="order-heading vch-heading"><span class="vch-mark" aria-hidden="true">VCH</span><div><p class="vch-eyebrow">Accounts · Diesel Department</p>
    <h1>Voucher${doc.rev ? '' : ' <span class="vch-status">Draft</span>'}</h1></div></div>`;
}

export function voucherFields(actor, doc, rows = []) {
  // A GRN's voucher saved before the quantities were added still shows them at the end of its narration.
  const grn = doc.data?.grn ? rows.find(row => row.id === doc.data.grn && row.type === 'E7') : null;
  const d = grn ? { ...doc.data, narration: withQuantities(doc.data.narration, grn) } : doc.data, choices = actor.voucherChoices ?? { sites: [], accounts: [], banks: [], refs: [] };
  const lines = voucherLines(d.lines);
  const value = key => esc(d[key] ?? '');
  const sites = [...choices.sites]; if (d.location && !sites.includes(d.location)) sites.push(d.location);
  const option = (list, current, blank = true) => (blank ? `<option value=""${current ? '' : ' selected'}>Select</option>` : '') + list.map(item => `<option${item === current ? ' selected' : ''}>${esc(item)}</option>`).join('');
  const field = (label, control, extra = '', help = '') => `<div class="vch-field${extra}"${extra === ' vch-pay' && payHidden ? ' hidden' : ''}><label>${label}</label>${control}<span class="vch-help">${help || '&nbsp;'}</span></div>`;
  const files = Array.isArray(d.attachment) ? d.attachment : [];
  const type = d.voucherType ?? (doc.rev ? '' : 'Payment');
  const totals = voucherTotals(lines);
  // Mode, Bank and instrument belong to Payment and Receipt only.
  const pay = ' vch-pay', payHidden = !['Payment', 'Receipt'].includes(type);
  return `<div class="vch" data-vch data-saved="${doc.rev > 0 ? 'true' : 'false'}">
  <script type="application/json" data-vch-data>${json({ accounts: choices.accounts, banks: choices.banks, refs: choices.refs, lines })}</script>
  <section class="vch-panel"><div class="vch-panel-head"><h2>Voucher Entry</h2><span class="vch-sub">Fields marked <b class="req">*</b> are required · Enter moves to the next field</span></div>
   <section class="vch-sec"><div class="vch-mh"><i>1</i>Voucher Details</div><div class="vch-grid">
    ${field('Location' + star, `<select name="location" data-required="true">${option(sites, d.location ?? '')}</select>`)}
    ${field('Voucher Date' + star, `<input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}">`)}
    ${field('Doc Type' + star, `<select name="voucherType" data-required="true" data-vch-type>${option(voucherTypes, type, false)}</select>`)}
    ${field('Auto Ref', `<input form="vch-ref-search" data-vch-ref-search placeholder="Pass / GRN / PO no." autocomplete="off" value="${value('autoRef')}"><div class="vch-cbl" data-vch-ref-list hidden></div><input type="hidden" name="autoRef" value="${value('autoRef')}">`, ' vch-cb')}
    ${field('Mode' + star, `<select name="mode" data-vch-mode>${option(voucherModes, d.mode ?? '')}</select>`, pay)}
    ${field('Bank' + star, `<input name="bank" list="vch-banks" data-vch-bank placeholder="Type or pick bank" autocomplete="off" maxlength="160" value="${value('bank')}"><datalist id="vch-banks">${choices.banks.map(bank => `<option value="${esc(bank.name)}">`).join('')}</datalist>`, pay)}
    ${field('<span data-vch-ch-label>Cheque / DD / UTR No.</span>', `<input name="instrumentNo" maxlength="60" value="${value('instrumentNo')}">`, pay)}
    ${field('Instrument Date', `<input name="instrumentDate" type="date" value="${value('instrumentDate')}">`, pay)}
   </div></section>
   <section class="vch-sec"><div class="vch-mh"><i>2</i>Account Entries<span class="vch-mhs">Row 1 sets Dr / Cr · other rows take the opposite side</span></div>
    <div class="vch-table"><table><thead><tr><th class="c">#</th><th>Dr / Cr</th><th>Location</th><th>Account Head</th><th class="n">Current Balance</th><th class="n">Debit (Rs.)</th><th class="n">Credit (Rs.)</th><th><span class="sr-only">Remove</span></th></tr></thead>
     <tbody data-vch-lines>${lines.map((line, index) => `<tr><td class="c">${index + 1}</td><td>${line.side}</td><td class="loc"${line.location ? '' : ' data-vch-loc'}>${esc(line.location ?? d.location ?? '')}</td><td>${esc(line.account)}</td><td class="n">—</td><td class="n">${line.side === 'Dr' ? money(line.amount) : ''}</td><td class="n">${line.side === 'Cr' ? money(line.amount) : ''}</td><td></td></tr>`).join('')}</tbody>
     <tfoot><tr><td colspan="5">Total <span class="vch-words" data-vch-words>${totals.debit>0?'('+esc(rupeesInWords(totals.debit))+')':''}</span> <span class="vch-diff" data-vch-diff></span></td><td class="n" data-vch-dr>${money(totals.debit)}</td><td class="n" data-vch-cr>${money(totals.credit)}</td><td></td></tr></tfoot></table></div>
    <div class="vch-add"><button class="vch-btn-sm" type="button" data-vch-add>＋ Add Line</button><span>or press Enter on the last amount</span></div>
    <input type="hidden" name="lines" value="${esc(JSON.stringify(lines))}">
   </section>
   <section class="vch-sec"><div class="vch-mh"><i>3</i>Narration &amp; Attachment</div><div class="vch-grid vch-nar">
    ${field('Narration' + star, `<textarea name="narration" data-required="true" data-vch-nar maxlength="500" rows="2" class="vch-narration" placeholder="e.g. Payment against diesel bill 606189449">${value('narration')}</textarea>`, ' vch-s3')}
    ${field('Attachment', `<label class="vch-drop${files.length ? ' has' : ''}"><input type="file" name="attachment" accept="image/png,image/jpeg,application/pdf">⇪ <b data-vch-file>${esc(files.length ? files.map(file => file.name).join(', ') : 'Attach document')}</b></label>`, '', files.length && files[0].id ? `<a href="/entries/file/${esc(files[0].id)}">Open attachment</a>` : 'PDF, JPG, PNG · up to 5 MB')}
   </div></section>
   <div class="vch-foot"><span class="vch-fnote" data-vch-fnote></span></div>
  </section></div>`;
}
