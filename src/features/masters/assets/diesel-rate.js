import { rateSheet } from './diesel-rate-formula.mjs';

const control = key => document.querySelector('[data-field-key="' + key + '"]');
const inputs = { basic: control('basic-rate'), discount: control('rate-discount'), excise: control('excise-duty'), additionalExcise: control('additional-excise'),
  specialExcise: control('special-excise'), aid: control('aid'), discountType: control('rate-discount-type'), postSaleDiscount: control('post-sale-discount'), freight: control('transport-rate') };
const outputs = { cst: control('cst'), landed: control('worked-out-rate'), gross: control('landed-cost'), net: control('net-landed-cost') };
const note = document.getElementById(outputs.landed.getAttribute('aria-describedby'));
const instruction = note.textContent;
const format = new Intl.NumberFormat('en-IN', {minimumFractionDigits: 2, maximumFractionDigits: 4});
// Landed Rate and the landed costs follow the boxes above them as they are typed.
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

// Depot: the chosen supplier's depots from the Depot Master. With depots on file one of them must be chosen;
// a supplier with none there can have its depot typed.
const supplier = control('rate-supplier'), depot = control('rate-depot'), depotMap = document.querySelector('[data-depot-map]');
if (supplier && depot && depotMap && depot.list) {
  const rows = JSON.parse(depotMap.value || '[]'), same = (first, second) => first.trim().toLowerCase() === second.trim().toLowerCase();
  const saved = depot.value;
  function showDepots() {
    const mine = [...new Set(rows.filter(row => same(row.supplier, supplier.value)).map(row => row.depot))];
    depot.list.replaceChildren(...mine.map(name => new Option(name, name)));
    const typed = depot.value.trim(), match = mine.find(name => same(name, typed));
    // The master's own spelling is kept, whatever case was typed.
    if (match && match !== depot.value) { depot.value = match; depot.dispatchEvent(new Event('input', { bubbles: true })); }
    depot.placeholder = !supplier.value.trim() ? 'Choose the supplier first' : mine.length ? 'Select a depot' : 'No depot in the Depot Master; type it';
    // A depot saved before this rule stays until it is changed.
    depot.setCustomValidity(mine.length && typed && !match && typed !== saved ? 'Choose one of this supplier’s depots from the Depot Master: ' + mine.join(', ') + '.' : '');
  }
  for (const type of ['input', 'change']) { supplier.addEventListener(type, showDepots); depot.addEventListener(type, showDepots); }
  showDepots();
}
