// Live behaviour for the payment section of a purchase order: the Yes/No answer, TDS, net amount, narration and saving.
import { paymentAmounts, paymentNarration, tdsRateFor } from './purchase-order-rates.js';

const form = document.querySelector('#payment-form');
if (form) {
  const el = name => form.elements[name];
  const plain = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const box = form.querySelector('[data-pay]'), total = Number(form.dataset.total) || 0, message = form.querySelector('#payment-message');
  const tdsRates = JSON.parse(box.dataset.tdsRates || '[]'), urgent = box.querySelector('[data-pay-urgent]'), terms = el('terms');
  // A figure someone typed is kept; an untouched box follows its source.
  const own = { tdsPercent: el('tdsPercent').value !== '', tdsAmount: el('tdsAmount').value !== '' };
  for (const name of ['tdsPercent', 'tdsAmount']) el(name).addEventListener('input', () => { own[name] = el(name).value !== ''; });

  function payment() {
    el('paymentUrgent').value = urgent.checked ? 'Yes' : '';
    const rate = tdsRateFor(tdsRates, { nature: el('tdsNature').value, payee: el('tdsPayee').value }), percent = el('tdsPercent');
    if (!own.tdsPercent) percent.value = rate ?? '';
    const amount = el('advanceAmount').value === '' ? total : el('advanceAmount').value;
    const worked = paymentAmounts({ amount, tdsBase: el('tdsBase').value, tdsPercent: percent.value, tdsAmount: own.tdsAmount ? el('tdsAmount').value : '' });
    if (!own.tdsAmount) el('tdsAmount').value = total > 0 && percent.value !== '' ? worked.tds : '';
    box.querySelector('[data-pay="net"]').value = total > 0 ? plain(worked.net) : '';
    el('tdsAmount').setCustomValidity(worked.tds > worked.amount ? 'The TDS amount cannot be more than the amount to pay.' : '');
    // "Being amount paid" is true only of an advance.
    el('paymentNarration').value = terms.value === 'Advance' ? paymentNarration({ party: box.dataset.party, number: box.dataset.number, amount: worked.amount,
      mode: el('paymentMode').value, reference: el('paymentRef').value, date: el('paymentRefDate').value }) : '';
  }
  for (const button of form.querySelectorAll('[data-terms]')) button.addEventListener('click', () => {
    terms.value = button.dataset.terms;
    for (const other of form.querySelectorAll('[data-terms]')) other.setAttribute('aria-pressed', String(other === button));
    form.querySelector('[data-terms-error]').hidden = true;
    payment();
  });
  for (const type of ['input', 'change']) form.addEventListener(type, () => payment());
  payment();

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!terms.value) { form.querySelector('[data-terms-error]').hidden = false; form.querySelector('[data-terms="Advance"]').focus(); return; }
    if (!form.reportValidity()) return;
    const data = {};
    for (const control of form.querySelectorAll('[name]')) {
      if (control.value === '') continue;
      data[control.name] = control.type === 'number' ? Number(control.value) : control.value;
    }
    const button = form.querySelector('button[type=submit]');
    button.disabled = true; message.textContent = 'Saving…';
    try {
      const response = await fetch(form.dataset.action, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rev: Number(form.dataset.rev), actor: document.body.dataset.actor, data }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(result.error || 'Could not save the payment details.');
      location.assign(result.url);
    } catch (error) { message.textContent = error.message; button.disabled = false; }
  });
}
