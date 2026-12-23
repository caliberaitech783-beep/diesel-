// The Stock Journal (E22) form, laid out as the Stock Journal template: journal details, the Increase / Decrease
// tabs with the diesel line, and the storage locations the quantity is spread over.
import { review } from './review-masters.mjs';
import { entryDayMin, businessDay } from './entry-rules.mjs';
import { available } from './transfer-stock.mjs';
import { stores, siteNames } from './transfer-fields.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const fmt = (value, digits = 2) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const star = '<span class="req">*</span>';
const rowsOf = value => { if (Array.isArray(value)) return value; try { const rows = JSON.parse(value || '[]'); return Array.isArray(rows) ? rows : []; } catch { return []; } };

export function stockJournalHeading() {
  return `<div class="order-heading sj-heading"><span class="sj-mark" aria-hidden="true">SJ</span>
    <div><p class="sj-eyebrow">Inventory · Diesel Department</p><h1>Stock Journal</h1></div></div>`;
}

export function stockJournalFields(actor, doc, meta, rows, { editable = false } = {}) {
  const d = doc.data, today = actor.businessDay ?? businessDay(), names = siteNames(actor), lock = editable ? '' : ' disabled';
  const stock = actor.transferStock ?? {};
  // Each location's storages with what is in them, for the page's own arithmetic.
  const all = Object.fromEntries([...new Set([...names, ...(d.location ? [d.location] : [])])].map(name => [name, stores(stock, name)
    .map(place => ({ code: place.code, name: place.name, qty: available(place.lots), lots: place.lots.map(lot => [lot.qty, lot.rate]) }))]));
  const adjustment = d.adjustment === 'Decrease' ? 'Decrease' : 'Increase', inc = adjustment === 'Increase';
  const saved = !editable && doc.result?.allocations ? doc.result.allocations : null;
  const allocations = saved ?? rowsOf(d.allocations);
  const tab = (value, mark, title, hint) => `<button type="button" class="${value === 'Increase' ? 'inc' : 'dec'}${adjustment === value ? ' on' : ''}" data-sj-adj="${value}"${lock}><span class="ic">${mark}</span><span><b>${title}</b><small>${hint}</small></span></button>`;
  const savedRows = saved ? saved.map((row, i) => `<tr><td class="sn">${i + 1}</td><td class="loc"><b>${esc(row.storage)}</b></td><td class="n chg ${inc ? 'inc' : 'dec'}">${inc ? '+' : '−'} ${fmt(row.litres, 3)}</td><td class="n">${fmt(row.rate)}</td><td class="n">${fmt(row.amount)}</td><td></td></tr>`).join('') : '';
  // The supporting documents of the journal: downloaded from their links, removed or added while it can be edited.
  const files = Array.isArray(d.attachments) ? d.attachments.filter(file => file?.id && file?.name) : [];
  const amount = saved ? doc.result.amount : inc ? Number(d.litres || 0) * Number(d.rate || 0) : 0;
  return `<div class="sj" data-sj data-stores="${esc(JSON.stringify(all))}" data-editable="${editable}">
    <section class="msec"><div class="mh"><i>1</i>Journal Details</div>
      <div class="fgrid">
        <div class="field"><label>Location${star}</label><select name="location" required data-sj-loc${lock}><option value="">Select</option>${names.concat(d.location && !names.includes(d.location) ? [d.location] : []).map(name => `<option${name === d.location ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select><span class="help"></span></div>
        <div class="field"><label>Journal Posting Date${star}</label><input name="day" type="date" required min="${entryDayMin(today, doc)}" max="${today}" value="${esc(doc.day)}"${lock}><span class="help"></span></div>
        <div class="field s2"><label>Remark</label><input name="remarks" maxlength="2000" placeholder="Reason for the excess or shortage" value="${esc(d.remarks ?? '')}"${lock}><span class="help"></span></div>
      </div></section>
    <section class="msec"><div class="mh"><i>2</i>Stock Adjustment</div>
      <div class="tabcard"><div class="tabs">${tab('Increase', '▲', 'Increase Stock', 'Excess · enter qty and rate')}${tab('Decrease', '▼', 'Decrease Stock', 'Shortage · rate taken from stock')}</div>
      <input type="hidden" name="adjustment" value="${adjustment}"${lock}>
      <div class="tabbody">
        <div class="iline">
          <div class="field"><label>Item</label><input value="${esc(review.item)}" disabled><span class="help"></span></div>
          <div class="field"><label>Unit</label><input value="LITRE" disabled><span class="help"></span></div>
          <div class="field"><label>Diesel Qty (L)${star}</label><input name="litres" type="number" step="0.001" min="0" required placeholder="0.000" value="${esc(d.litres ?? '')}" data-sj-qty${lock}><span class="help"></span></div>
          <div class="field"><label>Rate (Rs./L)<span class="req" data-sj-rate-req${inc ? '' : ' hidden'}>*</span></label><input name="rate" type="number" step="0.01" min="0" placeholder="0.00" value="${esc(saved ? doc.result.rate : d.rate ?? '')}" data-sj-rate${inc && editable ? '' : ' disabled'}><span class="help" data-sj-rate-help>${inc ? '' : 'From storage stock'}</span></div>
          <div class="field"><label>Amount (Rs.)</label><div class="amt-ro" data-sj-amt>${fmt(amount)}</div><span class="help"></span></div>
        </div>
        <div class="sub2">Storage Location</div>
        <div class="table-wrap"><table>
          <thead><tr><th style="text-align:center;width:44px">#</th><th style="width:40%">Storage Location</th><th class="n" data-sj-chg>${inc ? 'Increase (L)' : 'Decrease (L)'}</th><th class="n">Rate</th><th class="n">Amount (Rs.)</th><th></th></tr></thead>
          <tbody data-sj-rows>${saved ? savedRows : ''}</tbody>
          <tfoot data-sj-foot>${saved ? `<tr><td colspan="2">Total</td><td class="n">${fmt(doc.result.litres, 3)}</td><td></td><td class="n">${fmt(doc.result.amount)}</td><td></td></tr>` : ''}</tfoot>
        </table></div>
        ${editable ? '<div class="add"><button class="btn-sm" type="button" data-sj-add>＋ Add Storage</button><span data-sj-left></span></div>' : ''}
        <input type="hidden" name="allocations" value="${esc(JSON.stringify(allocations.map(row => ({ storage: row.storage, litres: row.litres }))))}"${lock}>
      </div></div></section>
    <section class="msec sj-attach"><div class="mh"><i>3</i>Attachments${star}</div>
      <div class="sj-files" data-sj-files>
        <ul class="sj-file-list" data-sj-file-list>${files.map(file => `<li data-file="${esc(file.id)}"><a href="/entries/file/${esc(file.id)}" download>${esc(file.name)}</a>${editable ? '<button type="button" class="sj-file-x" data-sj-file-remove title="Remove this file">Remove</button>' : ''}</li>`).join('') || (editable ? '' : '<li class="sj-file-none">No file attached</li>')}</ul>
        ${editable ? `<label class="btn-sm sj-upload">Upload files<input type="file" name="attachments" accept="image/png,image/jpeg,application/pdf" multiple data-own-preview data-keep-saved data-saved="${esc(JSON.stringify(files))}"></label>
        <span class="help">PDF, PNG or JPEG · up to 5 MB each · at least one file is needed to save</span>` : ''}
      </div></section>
  </div>`;
}
