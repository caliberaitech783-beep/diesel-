// The Diesel Chargeable Issue (E25) form, drawn in the Stock Journal's layout; assets/chargeable-issue.js works out the amount.
import { entryDayMin, businessDay } from './entry-rules.mjs';
import { review } from './review-masters.mjs';
import { chargeableDocumentType, chargeableTransporters, fuelConsumptionAccount } from './chargeable-issue.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const fmt = (value, digits = 2) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const dmy = value => String(value ?? '').slice(0, 10).split('-').reverse().join('-');
const star = '<span class="req">*</span>';

export function chargeableHeading() {
  return `<div class="order-heading sj-heading"><span class="sj-mark" aria-hidden="true">CI</span>
    <div><p class="sj-eyebrow">Diesel Department · Vehicle Fuel Entry</p><h1>Diesel Chargeable Issue</h1></div></div>`;
}

export function chargeableFields(actor, doc, meta, rows, { editable = false } = {}) {
  const d = doc.data ?? {}, r = doc.result ?? {}, today = actor.businessDay ?? businessDay(), lock = editable ? '' : ' disabled';
  const stores = editable ? actor.chargeable?.stores ?? {} : {}, locations = Object.keys(stores);
  const options = (list, chosen, first) => `<option value="">${first}</option>` + [...new Set([...list, ...(chosen && !list.includes(chosen) ? [chosen] : [])])].map(value => `<option${value === chosen ? ' selected' : ''}>${esc(value)}</option>`).join('');
  const parties = editable ? chargeableTransporters() : [];
  const field = (label, control, required = true, wide = '') => `<div class="field${wide}"><label>${label}${required ? star : ''}</label>${control}<span class="help"></span></div>`;
  const waiting = doc.status === 'Pending posting', saved = !editable && Array.isArray(r.lots);
  const difference = Number(r.difference) || 0;
  return `<div class="sj ci" data-ci${editable ? '' : ' data-no-comma'}${editable && actor.chargeable?.waits ? ' data-waits' : ''} data-stores="${esc(JSON.stringify(stores))}" data-storage="${esc(d.storage ?? '')}">
    ${waiting ? '<p class="ci-note" role="status"><b>Pending for posting.</b> The stock is taken and the voucher is made when the office posts it from <a href="/entries/fuel-issue/pending">Pending for Posting</a>.</p>' : ''}
    <section class="msec"><div class="mh"><i>1</i>Entry Details</div><div class="fgrid">
      ${field('Location', `<select name="location" required data-ci-location${lock}>${options(locations, d.location, 'Select')}</select>`)}
      ${field('Posting Date', editable ? `<input name="day" type="date" required min="${entryDayMin(today, doc)}" max="${today}" value="${esc(doc.day)}">` : `<input value="${esc(dmy(doc.day))}" disabled>`)}
      ${field('Document Type', `<input value="${chargeableDocumentType}" readonly tabindex="-1"><input type="hidden" name="documentType" value="${chargeableDocumentType}"${lock}>`, false)}
    </div></section>
    <section class="msec"><div class="mh"><i>2</i>Transporter and Vehicle</div><div class="fgrid">
      ${field('Transporter Name', `<select name="party" required data-smart${lock}><option value="">Type to search</option>${parties.map(vendor => `<option value="${esc(vendor.name)}"${vendor.name === d.party ? ' selected' : ''}>${esc(vendor.name)}</option>`).join('')}${d.party && !parties.some(vendor => vendor.name === d.party) ? `<option selected>${esc(d.party)}</option>` : ''}</select>`, true, ' s2')}
      ${field('Vehicle No.', `<input name="vehicle" required maxlength="30" autocomplete="off" placeholder="Type the vehicle number" value="${esc(d.vehicle ?? '')}"${lock}>`)}
      ${field('Driver Name', `<input name="driver" required maxlength="80" autocomplete="off" placeholder="Type the driver's name" value="${esc(d.driver ?? '')}"${lock}>`)}
    </div></section>
    <section class="msec"><div class="mh"><i>3</i>Diesel and Charge</div><div class="fgrid">
      ${field('Storage Location', `<select name="storage" required data-ci-storage${lock}>${options([], d.storage, 'Select a location first')}</select>`)}
      ${field('Item', `<input value="${esc(review.item)}" disabled>`, false)}
      ${field('Diesel Qty (L)', `<input name="litres" type="number" step="0.01" min="0" required placeholder="0.00" data-ci-litres value="${esc(d.litres ?? '')}"${lock}>`)}
      ${field('Rate (₹/L)', `<input name="rate" type="number" step="0.01" min="0" required placeholder="0.00" data-ci-rate value="${esc(editable || d.rate === undefined ? d.rate ?? '' : Number(d.rate).toFixed(2))}"${lock}>`)}
      ${field('Amount charged (₹)', `<div class="amt-ro" data-ci-amount>${!editable && r.amount !== undefined ? fmt(r.amount) : '0.00'}</div>`, false)}
      ${field('Our cost, FIFO (₹)', `<div class="amt-ro" data-ci-cost>${saved ? fmt(r.value) : '0.00'}</div>`, false)}
      ${field('Difference to ' + fuelConsumptionAccount + ' (₹)', `<div class="amt-ro" data-ci-difference>${saved ? fmt(Math.abs(difference)) + (difference > 0 ? ' Cr' : difference < 0 ? ' Dr' : '') : '0.00'}</div>`, false)}
      ${field('Remark', `<input name="remarks" maxlength="2000" placeholder="Optional" value="${esc(d.remarks ?? '')}"${lock}>`, false)}
    </div><p class="ci-note" data-ci-note role="status"${saved && difference < 0 ? '' : ' hidden'}>The rate is below our cost. The difference is debited to ${fuelConsumptionAccount}.</p></section>
    ${saved ? `<section class="msec"><div class="mh"><i>4</i>Stock Taken<span class="mhs">Oldest GRN first</span></div><div class="table-wrap"><table><thead><tr><th>Material Ref.</th><th>GRN Date</th><th class="n">Diesel Qty (L)</th><th class="n">Rate (₹/L)</th><th class="n">Value (₹)</th></tr></thead>
      <tbody>${r.lots.map(lot => `<tr><td>${esc(lot.ref)}</td><td>${dmy(lot.date)}</td><td class="n">${fmt(lot.take)}</td><td class="n">${fmt(lot.rate)}</td><td class="n">${fmt(lot.take * lot.rate)}</td></tr>`).join('')}</tbody></table></div>
      ${r.voucher ? `<p class="ci-note">Voucher <a href="/entries/record/${esc(r.voucher.id)}">${esc(r.voucher.number)}</a></p>` : r.voucherNote ? `<p class="ci-note">${esc(r.voucherNote)}</p>` : ''}</section>` : ''}
  </div>`;
}
