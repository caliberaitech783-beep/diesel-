// Inter Unit Transfer and Internal Transfer: the page's own arithmetic. Every figure is worked out again when the entry is saved.
const form = document.querySelector('#entry-form'), sheet = form?.querySelector('.tr-sheet');
const num = value => Number(value) || 0;
const fmt = (value, digits = 2) => num(value).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const dmy = value => value ? value.slice(0, 10).split('-').reverse().join('-') : '—';
const option = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });
// The same site however it is spelt: "OC" and "OB" are one pit, and brackets and case do not matter.
const same = value => String(value ?? '').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\boc\b/g, 'ob').trim().replace(/\s+/g, ' ');

// The oldest lots that make up a quantity, drawn into the "Stock taken" table.
function showLots(box, lots, need, empty) {
  let left = need; const taken = [];
  for (const lot of lots ?? []) { const take = Math.min(lot.qty, Math.max(left, 0)); left -= take; if (take > 0) taken.push({ ...lot, take }); }
  const body = box.querySelector('[data-tr-lots]');
  body.replaceChildren(...(taken.length ? taken.map(lot => {
    const row = document.createElement('tr');
    for (const [text, right, bold] of [[lot.ref], [dmy(lot.date)], [fmt(lot.take), true, true], [fmt(lot.rate), true], [fmt(lot.take * lot.rate), true]]) {
      const cell = document.createElement('td'); if (right) cell.className = 'n';
      if (bold) cell.append(Object.assign(document.createElement('b'), { textContent: text })); else cell.textContent = text;
      row.append(cell);
    }
    return row;
  }) : [(() => { const row = Object.assign(document.createElement('tr'), { className: 'empty' }); row.append(Object.assign(document.createElement('td'), { colSpan: 5, textContent: empty })); return row; })()]));
  const quantity = taken.reduce((sum, lot) => sum + lot.take, 0), value = taken.reduce((sum, lot) => sum + lot.take * lot.rate, 0);
  box.querySelector('[data-tr-lot-qty]').textContent = fmt(quantity);
  box.querySelector('[data-tr-lot-rate]').textContent = fmt(quantity ? value / quantity : 0);
  box.querySelector('[data-tr-lot-value]').textContent = fmt(value);
  return { short: Math.max(0, left), stock: (lots ?? []).reduce((sum, lot) => sum + lot.qty, 0) };
}

if (sheet) {
  // Date-and-time boxes open at the present moment.
  const now = new Date(); now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  for (const box of sheet.querySelectorAll('[data-tr-now]')) if (!box.value) box.value = now.toISOString().slice(0, 16);

  // People of the Employee Master, for the site each box belongs to.
  const crew = JSON.parse(sheet.dataset.crew || '{}');
  // A site with nobody listed against it offers everyone, so the entry is never stuck for want of a name.
  const everyone = [...new Set(Object.values(crew).flat())].sort((a, b) => a.localeCompare(b));
  const people = site => { const names = [...new Set(Object.keys(crew).filter(name => same(name) === same(site)).flatMap(name => crew[name]))].sort((a, b) => a.localeCompare(b)); return names.length || !site ? names : everyone; };
  const fillCrew = (list, site) => {
    if (list.tagName !== 'SELECT' || list.disabled) return;
    const kept = list.value, names = people(site);
    list.replaceChildren(option('', !site ? 'Select a site first' : names.length ? 'Select employee' : 'No employees listed for this site'), ...names.map(name => option(name, name)));
    if (names.includes(kept)) list.value = kept;
  };
  for (const list of sheet.querySelectorAll('select[data-tr-crew]')) {
    if (list.disabled) continue;
    const source = sheet.querySelector({ to: '[data-tr-to]', from: '[data-tr-from]', place: '[data-tr-place]' }[list.dataset.trCrew]);
    const saved = list.value;
    fillCrew(list, source?.value ?? '');
    if (saved && ![...list.options].some(item => item.value === saved)) { list.append(option(saved, saved)); list.value = saved; }
    if (source && !source.disabled) source.addEventListener('change', () => fillCrew(list, source.value));
  }
}

// ---- Inter Unit Transfer
if (sheet?.hasAttribute('data-tr-sheet')) {
  const panes = [...sheet.querySelectorAll('[data-tr-pane]')], steps = [...sheet.querySelectorAll('[data-tr-step]')];
  for (const step of steps) step.addEventListener('click', () => {
    panes.forEach(pane => pane.classList.toggle('on', pane.dataset.trPane === step.dataset.trStep));
    steps.forEach(other => other.classList.toggle('on', other === step));
  });

  // Approve or reject: only the boxes of the chosen decision show, and only its button.
  const decisions = [...sheet.querySelectorAll('[data-tr-decision]')], approve = form.querySelector('[data-tr-approve]'), reject = form.querySelector('[data-tr-reject]');
  const decide = () => {
    const choice = decisions.find(box => box.checked)?.value ?? 'approve';
    for (const part of sheet.querySelectorAll('[data-tr-when]')) part.hidden = part.dataset.trWhen !== choice;
    if (approve) approve.hidden = choice !== 'approve';
    if (reject) reject.hidden = choice !== 'reject';
  };
  for (const box of decisions) box.addEventListener('change', () => { decisions.forEach(other => { other.checked = other === box; }); decide(); });
  if (decisions.length) decide();

  const lotBox = sheet.querySelector('[data-tr-stores]');
  if (lotBox) {
    const places = JSON.parse(lotBox.dataset.trStores || '[]'), store = sheet.querySelector('[data-tr-store]'), approved = sheet.querySelector('[data-tr-approved]'), note = lotBox.querySelector('[data-tr-stock-note]');
    const draw = () => {
      const place = places.find(row => row.code === store.value);
      if (!place) { showLots(lotBox, [], 0, 'Select a storage location'); note.textContent = ''; return; }
      const { short, stock } = showLots(lotBox, place.lots, num(approved.value), place.lots.length ? 'Enter approved qty' : 'No stock at this location');
      note.textContent = short > 0.0001 ? 'Not enough stock at this location: ' + fmt(stock) + ' L is available.' : '';
    };
    store.addEventListener('change', draw); approved.addEventListener('input', draw); draw();
  }

  const receive = sheet.querySelector('[data-tr-receive]');
  if (receive) {
    const dispatched = num(receive.dataset.dispatched), rate = num(receive.dataset.rate), tolerance = num(receive.dataset.tolerance);
    // FIFO: the oldest dispatched lots arrive first, so a shortage is valued at the newest lot's rate; excess at the newest rate.
    let sentLots = []; try { sentLots = JSON.parse(receive.dataset.lots || '[]'); } catch {}
    sentLots.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.ref).localeCompare(String(b.ref), 'en', { numeric: true }));
    const sentValue = receive.dataset.value ? num(receive.dataset.value) : dispatched * rate;
    const arrivedValue = got => {
      if (!sentLots.length) return got * rate;
      let left = got, value = 0;
      for (const lot of sentLots) { const take = Math.min(num(lot.take ?? lot.qty), Math.max(left, 0)); value += take * num(lot.rate); left -= take; }
      return value + Math.max(left, 0) * num(sentLots[sentLots.length - 1].rate);
    };
    const box = sheet.querySelector('[data-tr-received]'), tag = sheet.querySelector('[data-tr-tag]'), reason = sheet.querySelector('[data-tr-reason]');
    const rows = sheet.querySelector('[data-tr-alloc]'), template = sheet.querySelector('[data-tr-alloc-row]'), hidden = form.elements.namedItem('allocations');
    const work = () => {
      const got = num(box.value), difference = got - dispatched, percent = dispatched ? difference / dispatched * 100 : 0, beyond = box.value !== '' && Math.abs(percent) > tolerance;
      const amount = arrivedValue(got);
      sheet.querySelector('[data-tr-amount]').textContent = fmt(amount);
      sheet.querySelector('[data-tr-diff-value]').textContent = fmt(Math.abs(amount - sentValue));
      if (box.value === '') { tag.className = 'tr-tag none'; tag.textContent = '—'; }
      else if (Math.abs(difference) < 0.005) { tag.className = 'tr-tag ok'; tag.textContent = 'No Discrepancy'; }
      else if (difference < 0) { tag.className = 'tr-tag ' + (beyond ? 'short' : 'ok'); tag.textContent = 'Shortage · ' + fmt(-difference) + ' L (' + fmt(-percent) + '%)'; }
      else { tag.className = 'tr-tag ' + (beyond ? 'excess' : 'ok'); tag.textContent = 'Excess · ' + fmt(difference) + ' L (' + fmt(percent) + '%)'; }
      reason.hidden = !beyond;
      const list = [...rows.rows].map(row => ({ storage: row.querySelector('[data-tr-alloc-store]').value, litres: num(row.querySelector('[data-tr-alloc-qty]').value) }));
      hidden.value = JSON.stringify(list.filter(row => row.storage || row.litres));
      const total = list.reduce((sum, row) => sum + row.litres, 0), state = sheet.querySelector('[data-tr-alloc-tag]');
      sheet.querySelector('[data-tr-alloc-total]').textContent = fmt(total); sheet.querySelector('[data-tr-alloc-need]').textContent = fmt(got);
      if (!got && !total) { state.className = 'tr-tag none'; state.textContent = '—'; }
      else if (Math.abs(got - total) < 0.005) { state.className = 'tr-tag ok'; state.textContent = 'Fully allocated'; }
      else { state.className = 'tr-tag short'; state.textContent = got > total ? fmt(got - total) + ' L pending' : fmt(total - got) + ' L over'; }
    };
    sheet.addEventListener('input', work); sheet.addEventListener('change', work);
    sheet.querySelector('[data-tr-add]').addEventListener('click', () => { rows.append(template.content.cloneNode(true)); work(); });
    rows.addEventListener('click', event => { if (event.target.closest('[data-tr-del]') && rows.rows.length > 1) { event.target.closest('tr').remove(); work(); } });
    work();
  }
}

// ---- Internal Transfer
if (sheet?.hasAttribute('data-tr-internal') && !form.elements.namedItem('place')?.disabled) {
  const all = JSON.parse(sheet.dataset.stores || '{}'), place = sheet.querySelector('[data-tr-place]'), from = sheet.querySelector('[data-tr-from-store]');
  const rows = sheet.querySelector('[data-tr-to]'), template = sheet.querySelector('[data-tr-to-row]'), hidden = form.elements.namedItem('transfers'), lotBox = sheet.querySelector('.tr-lotbox');
  const stores = () => all[place.value] ?? [];
  const fill = (list, skip, first) => {
    const kept = list.value;
    list.replaceChildren(option('', first), ...stores().filter(row => row.code !== skip).map(row => option(row.code, row.name)));
    list.value = [...list.options].some(item => item.value === kept) ? kept : '';
  };
  const work = () => {
    const source = stores().find(row => row.code === from.value);
    const list = [...rows.rows].map(row => ({ to: row.querySelector('[data-tr-to-store]').value, litres: num(row.querySelector('[data-tr-to-qty]').value) }));
    hidden.value = JSON.stringify(list.filter(row => row.to || row.litres));
    const total = list.reduce((sum, row) => sum + row.litres, 0);
    sheet.querySelector('[data-tr-to-total]').textContent = fmt(total);
    sheet.querySelector('[data-tr-from-name]').textContent = source?.name ?? '—';
    const { short, stock } = showLots(lotBox, source?.lots, total, source ? (source.lots.length ? 'Enter qty in Transfer To' : 'No stock in this bowser / tanker') : 'Select From and enter qty');
    sheet.querySelector('[data-tr-available]').textContent = fmt(stock);
    lotBox.querySelector('[data-tr-stock-note]').textContent = source && short > 0.0001 ? 'Not enough stock in ' + source.name + ': ' + fmt(stock) + ' L is available.' : '';
  };
  const refill = () => { for (const list of rows.querySelectorAll('[data-tr-to-store]')) fill(list, from.value, 'Select bowser / tanker'); work(); };
  place.addEventListener('change', () => { fill(from, '', place.value ? 'Select bowser / tanker' : 'Select a location first'); refill(); });
  from.addEventListener('change', refill);
  rows.addEventListener('input', work); rows.addEventListener('change', work);
  sheet.querySelector('[data-tr-add]').addEventListener('click', () => { rows.append(template.content.cloneNode(true)); refill(); });
  rows.addEventListener('click', event => { if (event.target.closest('[data-tr-del]') && rows.rows.length > 1) { event.target.closest('tr').remove(); work(); } });
  work();
}

// Inter Unit Transfer: To Site offers only the sites under From Site's GST No.; a transfer between GST numbers is not allowed.
{
  const from = sheet?.querySelector('select[data-tr-from]'), to = sheet?.querySelector('select[data-tr-to]');
  if (from && to && !from.disabled) {
    const note = Object.assign(document.createElement('small'), { className: 'tr-note tr-gst-note' });
    to.closest('.tr-field').append(note);
    const limit = () => {
      const chosen = from.selectedOptions[0], gst = chosen?.dataset.gst ?? '', office = chosen?.dataset.office ?? '';
      for (const option of to.options) if (option.value) option.disabled = Boolean(from.value) && (!gst || option.dataset.gst !== gst || option.value === from.value);
      if (to.selectedOptions[0]?.disabled) to.value = '';
      note.textContent = !from.value ? '' : gst ? 'Only sites under ' + office + ' (GST No. ' + gst + ') can be chosen.'
        : from.value + ' is not under an office with a GST No., so it cannot make an Inter Unit Transfer.';
    };
    from.addEventListener('change', limit); limit();
  }
}
