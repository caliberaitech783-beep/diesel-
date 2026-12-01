import { orderPaymentSummary } from './payment-references.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const money=value=>'₹ '+Number(value).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const date=value=>value?value.split('-').reverse().join('-'):'—';

export function paymentOrderPanel(order,payments,total) {
  if(!payments)return '';
  const summary=orderPaymentSummary(order,payments,total);
  return `<section class="order-card"><h2>Linked payment advices and UTRs</h2>
    <p>Saved payment advice records update this summary automatically. Allocations include TDS retained from the supplier payment.</p>
    <dl class="po-pay-facts"><div><dt>Paid against this PO</dt><dd>${money(summary.paid)}</dd></div><div><dt>Pending advices</dt><dd>${money(summary.pending)}</dd></div><div><dt>Available PO balance</dt><dd>${money(summary.balance)}</dd></div></dl>
    ${summary.advices.length?`<div class="scroll"><table><thead><tr><th>Advice No.</th><th>Date</th><th>Status</th><th>Allocated to this PO (₹)</th><th>UTR / bank reference</th><th>Payment date</th></tr></thead><tbody>
      ${summary.advices.map(row=>`<tr><td><a href="/entries/record/${esc(row.id)}">${esc(row.number)}</a></td><td>${date(row.day)}</td><td>${esc(row.status)}</td><td>${money(row.amount)}</td><td>${esc(row.utr||'Awaiting confirmation')}</td><td>${date(row.paymentDate)}</td></tr>`).join('')}</tbody></table></div>`:'<p>No submitted payment advice is linked to this purchase order yet.</p>'}</section>`;
}
