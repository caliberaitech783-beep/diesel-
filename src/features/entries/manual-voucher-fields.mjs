// The Manual voucher (E24) form, laid out as the ERP's VOUCHER screen: the header (Location, Voucher Date, Doc Type,
// Voucher No, Auto Ref, Mode, Bank, DD / Ch No, Remark), the Particulars grid (Dr / Cr, Division, Particulars, Balance,
// Quantity, Dr, Cr) with its totals, and the Common Narration. assets/manual-voucher-form.js works the grid live.
import { esc } from './entry-shell.mjs';
import { rupeesInWords } from './assets/purchase-order-totals.js';
import { entryDayMin } from './entry-rules.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { voucherTypes, voucherModes, manualLines, manualTotals, unbalanced } from './manual-voucher.mjs';

const star = '<span class="req" aria-hidden="true">*</span>';
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const money = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = value => value === undefined ? '' : Number(value).toLocaleString('en-IN', { maximumFractionDigits: 3 });

export function manualVoucherHeading(doc) {
  return `<div class="order-heading vch-heading"><span class="vch-mark" aria-hidden="true">MV</span><div><p class="vch-eyebrow">Accounts · Manual posting</p>
    <h1>Voucher${doc.rev ? '' : ' <span class="vch-status">Draft</span>'}</h1></div></div>`;
}

export function manualVoucherFields(actor, doc) {
  const d = doc.data ?? {}, choices = actor.voucherChoices ?? { sites: [], accounts: [], banks: [] };
  const lines = manualLines(d.lines), totals = manualTotals(lines);
  const value = key => esc(d[key] ?? '');
  const sites = [...choices.sites]; if (d.location && !sites.includes(d.location)) sites.push(d.location);
  const option = (list, current, blank = true) => (blank ? `<option value=""${current ? '' : ' selected'}>Select</option>` : '') + list.map(item => `<option${item === current ? ' selected' : ''}>${esc(item)}</option>`).join('');
  const field = (label, control, extra = '') => `<div class="vch-field${extra}"><label>${label}</label>${control}<span class="vch-help">&nbsp;</span></div>`;
  const files = Array.isArray(d.attachment) ? d.attachment : [];
  const type = d.voucherType ?? (doc.rev ? '' : 'Journal');
  return `<div class="vch mvh" data-mvh data-saved="${doc.rev > 0 ? 'true' : 'false'}">
  <script type="application/json" data-mvh-data>${json({ accounts: choices.accounts, sites, lines })}</script>
  <section class="vch-panel"><div class="vch-panel-head"><h2>Voucher</h2><span class="vch-sub">Every field is keyed in by you · no approval: saving posts it to the books · Debit and Credit must be equal</span></div>
   <section class="vch-sec"><div class="vch-mh"><i>1</i>Voucher Details</div><div class="vch-grid">
    ${field('Location' + star, `<select name="location" data-required="true" data-mvh-location>${option(sites, d.location ?? '')}</select>`)}
    ${field('Voucher Date' + star, `<input name="day" type="date" data-required="true" min="${esc(entryDayMin(actor.businessDay ?? doc.day, doc))}" max="${esc(actor.businessDay ?? doc.day)}" value="${esc(doc.day)}">`)}
    ${field('Doc Type' + star, `<select name="voucherType" data-required="true">${option(voucherTypes, type, false)}</select>`)}
    ${field('Voucher No', `<input value="${esc(doc.number ? formatIndentNumber(doc.number) : '')}" placeholder="Given on saving" readonly tabindex="-1" aria-readonly="true">`)}
    ${field('Auto Ref', `<input name="autoRef" maxlength="80" value="${value('autoRef')}">`)}
    ${field('Mode', `<select name="mode">${option(voucherModes, d.mode ?? '')}</select>`)}
    ${field('Bank', `<input name="bank" maxlength="160" value="${value('bank')}">`)}
    ${field('DD / Ch No', `<input name="instrumentNo" maxlength="60" value="${value('instrumentNo')}">`)}
    ${field('Remark', `<input name="remark" maxlength="200" value="${value('remark')}">`, ' mvh-wide')}
   </div></section>
   <section class="vch-sec"><div class="vch-mh"><i>2</i>Particulars<span class="vch-mhs">Several Dr and Cr lines · Particulars from the Account Master · Quantity is optional</span></div>
    <div class="vch-table"><table><thead><tr><th class="c">#</th><th>Dr / Cr</th><th>Division</th><th>Particulars</th><th class="n">Balance</th><th class="n">Quantity</th><th class="n">Dr (Rs.)</th><th class="n">Cr (Rs.)</th><th><span class="sr-only">Remove</span></th></tr></thead>
     <tbody data-mvh-lines>${lines.map((line, index) => `<tr><td class="c">${index + 1}</td><td>${line.side}</td><td class="loc">${esc(line.division ?? '')}</td><td>${esc(line.account)}</td><td class="n">—</td><td class="n">${qty(line.quantity)}</td><td class="n">${line.side === 'Dr' ? money(line.amount) : ''}</td><td class="n">${line.side === 'Cr' ? money(line.amount) : ''}</td><td></td></tr>`).join('')}</tbody>
     <tfoot><tr><td colspan="6">Total <span class="vch-words" data-mvh-words>${totals.debit > 0 ? '(' + esc(rupeesInWords(totals.debit)) + ')' : ''}</span> <span class="vch-diff" data-mvh-diff hidden></span></td><td class="n" data-mvh-dr>${money(totals.debit)}</td><td class="n" data-mvh-cr>${money(totals.credit)}</td><td></td></tr></tfoot></table></div>
    <div class="vch-add"><button class="vch-btn-sm" type="button" data-mvh-add>＋ Add Line</button><span>or press Enter on the last amount</span></div>
    <input type="hidden" name="lines" value="${esc(JSON.stringify(lines))}">
   </section>
   <section class="vch-sec"><div class="vch-mh"><i>3</i>Common Narration &amp; Attachment</div><div class="vch-grid vch-nar">
    ${field('Common Narration' + star, `<textarea name="narration" data-required="true" maxlength="500" rows="2" class="vch-narration" placeholder="e.g. Bill done to Sainik Fuel Station">${value('narration')}</textarea>`, ' vch-s3')}
    ${field('Attachment', `<label class="vch-drop${files.length ? ' has' : ''}"><input type="file" name="attachment" accept="image/png,image/jpeg,application/pdf">⇪ <b data-mvh-file>${esc(files.length ? files.map(file => file.name).join(', ') : 'Attach document')}</b></label>`)}
   </div></section>
   <div class="vch-foot"><span class="vch-fnote" data-mvh-fnote></span></div>
  </section>
  <dialog class="mvh-pop" data-mvh-pop aria-labelledby="mvh-pop-title"><h2 id="mvh-pop-title">${esc(unbalanced)}</h2><p data-mvh-pop-text></p><button type="button" class="primary" data-mvh-pop-ok>OK</button></dialog>
  </div>`;
}
