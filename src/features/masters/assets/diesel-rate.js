import { rateSheet } from './diesel-rate-formula.mjs';

const control = key => document.querySelector('[data-field-key="' + key + '"]');
const inputs = { basic: control('basic-rate'), discount: control('rate-discount'), excise: control('excise-duty'), additionalExcise: control('additional-excise'),
  specialExcise: control('special-excise'), aid: control('aid'), discountType: control('rate-discount-type'), postSaleDiscount: control('post-sale-discount'), freight: control('transport-rate') };
const outputs = { cst: control('cst'), landed: control('worked-out-rate'), gross: control('landed-cost'), net: control('net-landed-cost') };
const note = document.getElementById(outputs.landed.getAttribute('aria-describedby'));
const instruction = note.textContent;
const format = new Intl.NumberFormat('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 4});
// CST, Landed Rate and the landed costs follow the boxes above them as they are typed.
function showRates() {
  const result = rateSheet(Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input?.value])));
  for (const [name, output] of Object.entries(outputs)) if (output) output.value = result ? String(result[name]) : '';
  note.textContent = result ? `₹${format.format(result.landed)} per litre` : instruction;
}
for (const input of Object.values(inputs).filter(Boolean)) {
  input.addEventListener('input', showRates);
  input.addEventListener('change', showRates);
}
window.addEventListener('pageshow', showRates);
showRates();
