// The payment section of a purchase order. It has its own page, opened from the link on the order, and is saved
// apart from the order, so payment details can be filled after the order is saved or approved.
import { paymentAmounts, paymentModes } from './assets/purchase-order-rates.js';
import { purchaseOrderTotals } from './assets/purchase-order-totals.js';
import { requireValue as check, validateFields } from './entry-rules.mjs';
import { esc, page } from './entry-shell.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { accountVendor } from './account-vendors.mjs';
import { locationName } from './site-locations.mjs';
import { paymentOrderPanel } from '../payment-advice/payment-order-panel.mjs';

export const paymentPath = doc => '/entries/record/' + doc.id + '/payment';

// What the payment section holds. The purchase order form carries these along unchanged when the order is saved again.
export const paymentKeys = ['terms', 'advanceAmount', 'tdsNature', 'tdsPayee', 'tdsPercent', 'tdsBase', 'tdsAmount', 'paymentMode', 'paymentBank',
  'paymentRef', 'paymentRefDate', 'paymentAdviceLocation', 'paymentAdviceNo', 'paymentUrgent', 'paymentNarration'];

const orderTotal = doc => purchaseOrderTotals(doc.data ?? {}).total || Number(doc.result?.value) || 0;

// Checks what the payment page sent and returns the order's data with the payment details replaced.
export function paymentData(doc, definition, input = {}) {
  const fields = definition.fields.filter(field => paymentKeys.includes(field.key)).map(field => ({ ...field, optional: true }));
  const typed = {};
  for (const field of fields) {
    const value = input[field.key];
    if (value === undefined || value === null || value === '') continue;
    check(['string', 'number'].includes(typeof value) && String(value).length <= 2000, field.label + ': enter text of up to 2,000 characters.');
    typed[field.key] = value;
  }
  const d = validateFields({ fields }, typed), total = orderTotal(doc);
  check(d.terms, 'Choose Yes or No for "Is Full Payment as Advance?".');
  for (const key of ['advanceAmount', 'tdsPercent', 'tdsBase', 'tdsAmount']) check(d[key] === undefined || d[key] >= 0, 'An amount cannot be negative.');
  if (d.advanceAmount !== undefined) check(d.advanceAmount > 0 && d.advanceAmount <= total, 'The amount to pay cannot be more than the PO amount.');
  check(d.tdsAmount === undefined || d.tdsAmount <= (d.advanceAmount ?? total), 'The TDS amount cannot be more than the amount to pay.');
  check(d.tdsPercent === undefined || d.tdsPercent <= 100, 'TDS cannot be more than 100%.');
  check(d.tdsBase === undefined || d.tdsBase <= total, 'The TDS deductible amount cannot be more than the PO amount.');
  const data = { ...doc.data };
  for (const key of paymentKeys) delete data[key];
  const pay = paymentAmounts({ amount: d.advanceAmount ?? total, tdsBase: d.tdsBase, tdsPercent: d.tdsPercent, tdsAmount: d.tdsAmount });
  return { data: { ...data, ...d }, result: { payAmount: pay.amount, tdsAmount: pay.tds, netPayable: pay.net } };
}

const star = '<b class="req" aria-hidden="true">*</b>';
const rupee = value => '₹ ' + Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function paymentPage(actor, doc, { saved = false, payments } = {}) {
  const d = doc.data ?? {}, total = orderTotal(doc), number = formatIndentNumber(doc.number) || '', vendor = accountVendor(d.supplier);
  const terms = d.terms ?? '', nature = d.tdsNature ?? vendor?.tdsNature ?? '', payee = d.tdsPayee ?? vendor?.tdsPayee ?? '';
  const input = (key, label, type = 'text', attrs = '') => `<label><span>${esc(label)}</span><input name="${key}" type="${type}"${type === 'number' ? ' step="any" min="0" inputmode="decimal"' : ''} ${attrs} value="${esc(d[key] ?? '')}"></label>`;
  const body = `<p class="record-back"><a href="/entries/record/${esc(doc.id)}">← Back to purchase order ${esc(number)}</a></p>
    ${paymentOrderPanel(doc,payments,total)}
    <form id="payment-form" class="order-form-panel" data-action="${esc(paymentPath(doc))}" data-rev="${doc.rev}" data-total="${esc(total)}" autocomplete="off"><div class="po-layout">
    <fieldset class="order-card order-payment"><legend><span>Payment</span></legend>
      <div class="order-toggle" role="group" aria-label="Is full payment as advance?"><span>Is Full Payment as Advance?${star}</span>
        <input type="hidden" name="terms" value="${esc(terms)}">
        <button type="button" data-terms="Advance" aria-pressed="${terms === 'Advance'}">Yes</button><button type="button" data-terms="Credit" aria-pressed="${terms === 'Credit'}">No</button><strong class="order-answer" data-terms-error role="alert" hidden>Choose Yes or No.</strong></div>
      <div class="po-pay" data-pay data-tds-rates="${esc(JSON.stringify(actor.tdsRates ?? []))}" data-number="${esc(number)}" data-party="${esc(d.supplier ?? '')}">
      <dl class="po-pay-facts">
        <div><dt>Party Name</dt><dd><a target="_blank" rel="noopener" href="/master-data?master=account-master${d.supplier ? '&amp;q=' + encodeURIComponent(d.supplier) : ''}">${esc(d.supplier ?? '—')}</a></dd></div>
        <div><dt>Location</dt><dd>${esc(locationName(doc.site) || '—')}</dd></div>
        <div><dt>Reference</dt><dd><a href="/entries/record/${esc(doc.id)}">Purchase Order · ${esc(number)}</a></dd></div>
        <div><dt>Amount to Be Paid</dt><dd>${rupee(total)}</dd></div>
        <div><dt>TDS Payee Cat.</dt><dd>${esc(payee || '—')}</dd></div>
        <div><dt>TDS Nature</dt><dd><a target="_blank" rel="noopener" href="/master-data?master=tax-master-tds">${esc(nature || '—')}</a></dd></div>
      </dl>
      <input type="hidden" name="tdsNature" value="${esc(nature)}"><input type="hidden" name="tdsPayee" value="${esc(payee)}">
      <div class="order-grid four">${input('advanceAmount', 'Amount to Pay (₹)', 'number', 'placeholder="Full P.O. Amount"')}${input('tdsPercent', 'TDS (%)', 'number')}
        ${input('tdsBase', 'TDS Deductible Amount (₹)', 'number', 'placeholder="Same as amount to pay"')}${input('tdsAmount', 'TDS Amount (₹)', 'number', 'placeholder="Deductible × TDS %"')}
        <label class="po-net">Net Amount (₹)<input type="text" readonly tabindex="-1" data-pay="net" value=""></label>
        <label><span>Mode</span><select name="paymentMode"><option value="">Select…</option>${paymentModes.map(mode => `<option value="${esc(mode)}"${d.paymentMode === mode ? ' selected' : ''}>${esc(mode)}</option>`).join('')}</select></label>
        ${input('paymentBank', 'Cash / Bank', 'text', 'maxlength="100"')}${input('paymentRef', 'Ch / Ref No.', 'text', 'maxlength="100"')}${input('paymentRefDate', 'Ch / Ref Date', 'date')}
        ${input('paymentAdviceLocation', 'Payment Advice Location', 'text', 'maxlength="100"')}${input('paymentAdviceNo', 'Payment Advice No.', 'text', 'maxlength="100" placeholder="Enter advice number"')}
        <label class="order-check"><input type="checkbox" data-pay-urgent${d.paymentUrgent === 'Yes' ? ' checked' : ''}><input type="hidden" name="paymentUrgent" value="${d.paymentUrgent === 'Yes' ? 'Yes' : ''}">Is Urgent</label></div>
      <label class="po-narration">Narration<textarea name="paymentNarration" readonly tabindex="-1" rows="2">${esc(d.paymentNarration ?? '')}</textarea></label></div>
    </fieldset></div>
    <div class="actions order-actions"><a class="order-cancel" href="/entries/record/${esc(doc.id)}">✕ Cancel</a><button class="primary" type="submit">Save payment</button></div>
    <output id="payment-message" role="status">${saved ? 'Payment details saved.' : ''}</output></form>
    <script type="module" src="/entries/assets/purchase-order-payment.js"></script>`;
  const heading = `<div class="order-heading po-heading"><div><h1>Payment</h1><p>Purchase Order ${esc(number)} · ${esc(d.supplier ?? '')}</p></div></div>`;
  return page('Purchase order payment', actor, 'E2', '/entries/type/E2', body, heading);
}
