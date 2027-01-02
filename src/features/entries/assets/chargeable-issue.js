// Diesel Chargeable Issue: the storages of the chosen location with their stock, the amount charged, our FIFO cost and the difference.
const root = document.querySelector('[data-ci]'), form = document.querySelector('#entry-form');
const place = root?.querySelector('[data-ci-location]');
if (root && place && !place.disabled) {
  const q = name => root.querySelector('[data-ci-' + name + ']'), stores = JSON.parse(root.dataset.stores || '{}'), storage = q('storage'), litres = q('litres'), rate = q('rate'), note = q('note');
  const fmt = value => value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), money = value => Math.round((value + Number.EPSILON) * 100) / 100;
  const chosen = () => (stores[place.value] ?? []).find(row => row.code === storage.value);
  const fill = keep => {
    const list = stores[place.value] ?? [];
    storage.replaceChildren(new Option(place.value ? 'Select' : 'Select a location first', ''), ...list.map(row => new Option(row.code + (row.name ? ' · ' + row.name : ''), row.code)));
    if (list.some(row => row.code === keep)) storage.value = keep;
    storage.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const work = () => {
    const from = chosen(), qty = Number(litres.value) || 0, amount = money(qty * (Number(rate.value) || 0));
    let left = qty, cost = 0;
    for (const lot of from?.lots ?? []) { const take = Math.min(left, lot.qty); cost += take * lot.rate; left -= take; if (!(left > 0)) break; }
    const short = Boolean(from) && qty > from.stock + 0.0005, priced = Boolean(from) && qty > 0 && !short, difference = money(amount - money(cost));
    storage.closest('.field').querySelector('.help').textContent = from ? 'In stock: ' + fmt(from.stock) + ' L' : '';
    litres.setCustomValidity(short && root.dataset.waits === undefined ? 'Not enough stock in ' + from.code + ': only ' + fmt(from.stock) + ' L is available.' : '');
    q('amount').textContent = fmt(amount); q('cost').textContent = priced ? fmt(money(cost)) : '0.00';
    q('difference').textContent = priced && amount > 0 ? fmt(Math.abs(difference)) + (difference > 0 ? ' Cr' : difference < 0 ? ' Dr' : '') : '0.00';
    note.hidden = !(priced && amount > 0 && difference < 0);
  };
  place.addEventListener('change', () => fill('')); storage.addEventListener('change', work); form.addEventListener('input', work);
  if (place.value) fill(root.dataset.storage); work();
}
