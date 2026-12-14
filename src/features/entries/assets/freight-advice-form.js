// Live behaviour for the Freight Advice form (Debit note and freight bill): Get Record loads the transporter's
// pending GRNs, the trip grid and its totals, the footer and the narration. The trips are sent as one hidden box.
import { freightFigures, toleranceModes } from './freight-advice-figures.js';

{
  const form = document.querySelector('#entry-form'), sheet = form?.querySelector('[data-fa-sheet]');
  if (sheet) {
    const locked = Boolean(sheet.closest('[data-locked]'));
    const read = selector => { try { return JSON.parse(sheet.querySelector(selector)?.textContent || 'null'); } catch { return null; } };
    const pending = read('[data-fa-pending]') ?? [], pans = read('[data-fa-pans]') ?? {};
    let trips = (read('[data-fa-saved]') ?? []).map(trip => ({ toleranceMode: 'NONE', tolerance: 0, unit: 'LITRE', ...trip }));
    const box = name => form.elements.namedItem(name);
    const body = sheet.querySelector('[data-fa-rows]'), total = sheet.querySelector('[data-fa-total]'), add = sheet.querySelector('[data-fa-add]');
    const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    const two = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const three = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    const dmy = day => !day ? '—' : /^\d{4}-/.test(day) ? String(day).split('-').reverse().join('-') : String(day);
    const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
    const put = (name, text) => { for (const node of sheet.querySelectorAll('[data-fa="' + name + '"]')) node.textContent = text; };
    const options = () => Object.fromEntries(['gstMode', 'tdsRate', 'tdsOn', 'passOn', 'rateRule', 'transType', 'roundTds'].map(key => [key, box(key)?.value]));
    const party = box('party');

    const place = box('location');
    // Trips of the chosen location; once a trip is on the advice, only trips of that same site (one advice, one site).
    const ofParty = () => pending.filter(trip => same(trip.transporter, party.value) && !trips.some(row => row.grn === trip.grn)
      && (!place.value || trip.location === place.value) && (!trips.length || !trips[0].site || trip.site === trips[0].site));
    function fillAdd() {
      if (!add) return;
      const list = ofParty();
      add.innerHTML = '<option value="">+ Add Trip</option>' + list.map(trip => `<option value="${esc(trip.grn)}">${esc(trip.grnNo)} · ${esc(trip.vehicle)} · ${esc(dmy(trip.reachedDate))}</option>`).join('');
      add.disabled = locked || !list.length;
    }
    function draw() {
      if (!trips.length) {
        body.innerHTML = `<tr><td colspan="26" class="pb-empty">${party.value.trim() ? 'No trips yet. Press Get Record or pick one under + Add Trip.' : 'Pick the transporter and press Get Record to load its pending GRNs'}</td></tr>`;
      } else {
        const off = locked ? ' disabled' : '';
        body.innerHTML = trips.map((trip, index) => `<tr data-i="${index}">
          <td class="n" data-c="sn">${index + 1}</td><td><a href="/entries/record/${esc(trip.grn)}" data-doc-link>${esc(trip.grnNo)}</a></td><td>${esc(trip.lrNo || '—')}</td><td>${esc(dmy(trip.lrDate))}</td><td>${esc(trip.vehicle || '—')}</td>
          <td class="n">${three(trip.chalan)}</td><td class="n">${three(trip.reached)}</td><td class="n b" data-c="pass"></td><td>${esc(dmy(trip.reachedDate))}</td>
          <td class="n" data-c="shortage"></td>
          <td class="fa-tol"><select data-k="toleranceMode" aria-label="Tolerance"${off}>${toleranceModes.map(mode => `<option${mode === trip.toleranceMode ? ' selected' : ''}>${mode}</option>`).join('')}</select><input data-k="tolerance" type="number" min="0" step="any" inputmode="decimal" aria-label="Tolerance value" value="${esc(trip.tolerance ?? 0)}"${off}></td>
          <td class="n" data-c="dedQty"></td>
          <td><input data-k="dedRate" type="number" min="0" step="any" inputmode="decimal" aria-label="Deduction rate" value="${esc(trip.dedRate ?? 0)}"${off}></td>
          <td><input data-k="billRate" type="number" min="0" step="any" inputmode="decimal" aria-label="Rate" title="PO freight rate ${esc(trip.contractRate)}" value="${esc(trip.billRate ?? 0)}"${off}></td>
          <td>${esc(trip.unit || 'LITRE')}</td>
          ${['billed', 'passAmt', 'freightDed', 'gst', 'gross', 'tdsOn', 'tds', 'shortageDed', 'net'].map(key => `<td class="n${key === 'passAmt' || key === 'net' ? ' b' : ''}${key === 'shortageDed' ? ' neg' : ''}" data-c="${key}"></td>`).join('')}
          <td class="fa-x">${locked ? '' : '<button type="button" class="fa-del" data-del aria-label="Remove trip">×</button>'}</td></tr>`).join('');
      }
      fillAdd(); calc();
    }
    function calc() {
      const f = freightFigures(trips, options());
      f.rows.forEach((row, index) => {
        const tr = body.querySelector(`tr[data-i="${index}"]`);
        if (!tr) return;
        tr.classList.toggle('fa-short', row.shortage > 0);
        for (const key of ['pass', 'shortage', 'dedQty']) tr.querySelector(`[data-c="${key}"]`).textContent = three(row[key]);
        for (const key of ['billed', 'passAmt', 'freightDed', 'gst', 'gross', 'tdsOn', 'tds', 'shortageDed', 'net']) tr.querySelector(`[data-c="${key}"]`).textContent = two(row[key]);
        const rate = tr.querySelector('[data-k="billRate"]');
        if (rate) rate.classList.toggle('fa-capped', row.rate < Number(trips[index].billRate));
      });
      const t = f.total;
      total.innerHTML = trips.length ? `<td colspan="5">TOTAL</td><td class="n">${three(t.chalan)}</td><td class="n">${three(t.reached)}</td><td class="n">${three(t.pass)}</td><td></td>
        <td class="n">${three(t.shortage)}</td><td></td><td class="n">${three(t.dedQty)}</td><td></td><td></td><td></td>
        ${['billed', 'passAmt', 'freightDed', 'gst', 'gross', 'tdsOn', 'tds'].map(key => `<td class="n">${two(t[key])}</td>`).join('')}<td class="n neg">${two(t.shortageDed)}</td><td class="n">${two(t.net)}</td><td></td>` : '';
      sheet.querySelector('[data-fa-count]').textContent = trips.length + (trips.length === 1 ? ' trip' : ' trips');
      // Footer: GST on the billed and pass freight, as IGST across states and CGST + SGST within the state.
      put('billed', two(t.billed)); put('passAmt', two(t.passAmt));
      const g1 = sheet.querySelector('[data-fa-g1]'), g2 = sheet.querySelector('[data-fa-g2]');
      g1.hidden = !f.mode.charged; g2.hidden = !(f.mode.charged && f.intra);
      const pct = f.intra ? f.mode.percent / 2 + '%' : f.mode.percent + '%';
      put('g1l', f.intra ? 'CGST' : 'IGST'); put('g1p', pct); put('g2p', pct);
      put('g1b', two(f.gstBilledSplit[0])); put('g1v', two(f.gstSplit[0]));
      put('g2b', two(f.gstBilledSplit[1] ?? 0)); put('g2v', two(f.gstSplit[1] ?? 0));
      put('grossBilled', two(f.grossBilled)); put('gross', two(t.gross));
      put('tdsP', f.tdsPercent + '%'); put('tds', two(t.tds));
      put('dedQty', three(t.dedQty) + ' Ltr'); put('shortageDed', two(t.shortageDed));
      sheet.querySelector('[data-fa-rcm]').hidden = !f.mode.reverse; put('rcmP', f.mode.percent + '%'); put('rcm', two(f.rcm));
      put('net', two(t.net));
      const narration = sheet.querySelector('[data-fa-narration]');
      narration.value = 'Being amount credited towards Freight. Party bill no. ' + (box('bill').value || '—') + ' party bill date ' + dmy(box('billDate').value)
        + ' total quantity ' + t.pass.toLocaleString('en-IN') + (box('fromDate').value && box('toDate').value ? ' from ' + dmy(box('fromDate').value) + ' to ' + dmy(box('toDate').value) : '') + '.';
      if (!locked) box('trips').value = JSON.stringify(trips.map(trip => ({ grn: trip.grn, billRate: Number(trip.billRate) || 0, toleranceMode: trip.toleranceMode || 'NONE',
        tolerance: Number(trip.tolerance) || 0, dedRate: Number(trip.dedRate) || 0, unit: trip.unit || 'LITRE' })));
    }
    function panNote() {
      const pan = pans[party.value.trim()] ?? Object.entries(pans).find(([name]) => same(name, party.value))?.[1];
      const note = sheet.querySelector('[data-fa-pan]');
      if (note) note.innerHTML = pan ? 'PAN: <b>' + esc(pan) + '</b>' : party.value.trim() && !locked ? ofParty().length + ' pending trip(s)' : '';
    }

    if (!locked) {
      // A different transporter starts the grid afresh: its trips belong to another bill.
      party.addEventListener('change', () => { trips = trips.filter(trip => same(trip.transporter, party.value)); panNote(); draw(); });
      party.addEventListener('input', () => { panNote(); fillAdd(); });
      // Another location starts the grid afresh: the trips of one location are not billed under another.
      place.addEventListener('change', () => { trips = trips.filter(trip => !trip.location || trip.location === place.value); panNote(); draw(); });
      sheet.querySelector('[data-fa-get]').addEventListener('click', () => {
        if (!place.value) { place.focus(); place.setCustomValidity('Choose the location first, then press Get Record.'); place.reportValidity(); place.setCustomValidity(''); return; }
        if (!party.value.trim()) { party.focus(); party.setCustomValidity('Pick the transporter first, then press Get Record.'); party.reportValidity(); party.setCustomValidity(''); return; }
        const from = box('fromDate').value, to = box('toDate').value;
        let found = ofParty().filter(trip => (!from || trip.reachedDate >= from) && (!to || trip.reachedDate <= to));
        // A transporter's trips at two sites of the location become two advices: this one takes the first site's.
        const site = trips[0]?.site ?? found[0]?.site, other = found.filter(trip => trip.site !== site);
        found = found.filter(trip => trip.site === site);
        trips.push(...found.map(trip => ({ ...trip, toleranceMode: 'NONE', tolerance: 0 })));
        const status = document.querySelector('#entry-message');
        if (status) status.textContent = found.length ? found.length + ' trip(s) of ' + party.value.trim() + ' loaded' + (other.length ? '. ' + other.length + ' more are at ' + [...new Set(other.map(trip => trip.siteName || trip.site))].join(', ') + ': make a separate advice for them.' : '.') : 'No pending GRNs of ' + party.value.trim() + (from || to ? ' reached between ' + dmy(from) + ' and ' + dmy(to) : '') + '. Change the dates or check the transporter on the GRNs.';
        draw();
      });
      add?.addEventListener('change', () => {
        const trip = pending.find(row => row.grn === add.value);
        if (trip) trips.push({ ...trip, toleranceMode: 'NONE', tolerance: 0 });
        draw();
      });
      body.addEventListener('input', event => {
        const key = event.target.dataset?.k, tr = event.target.closest('tr[data-i]');
        if (!key || !tr) return;
        trips[Number(tr.dataset.i)][key] = event.target.value; calc();
      });
      body.addEventListener('change', event => { if (event.target.dataset?.k) { trips[Number(event.target.closest('tr').dataset.i)][event.target.dataset.k] = event.target.value; calc(); } });
      body.addEventListener('click', event => {
        const del = event.target.closest('[data-del]');
        if (del) { trips.splice(Number(del.closest('tr').dataset.i), 1); draw(); }
      });
      for (const toggle of sheet.querySelectorAll('[data-fa-toggle]')) toggle.addEventListener('change', () => { box(toggle.dataset.faToggle).value = toggle.checked ? 'Yes' : 'No'; calc(); });
      sheet.addEventListener('change', event => { if (event.target.matches('[data-fa-calc]')) calc(); });
      sheet.addEventListener('input', event => { if (event.target.matches('[data-fa-calc]')) calc(); });
      // Lower Rate brings each typed rate down to its PO freight rate, as it will be passed.
      box('rateRule').addEventListener('change', () => {
        if (box('rateRule').value !== 'LOWER') return;
        for (const trip of trips) if (trip.contractRate > 0 && Number(trip.billRate) > trip.contractRate) trip.billRate = trip.contractRate;
        draw();
      });
    } else {
      for (const toggle of sheet.querySelectorAll('[data-fa-toggle]')) toggle.disabled = true;
      for (const control of sheet.querySelectorAll('[data-fa-add], [data-fa-get]')) control.hidden = true;
    }
    panNote(); draw();
  }
}

// Delete on a saved Freight Advice: asks first, then removes it with its freight voucher and debit note.
{
  const button = document.querySelector('[data-fa-delete]');
  button?.addEventListener('click', async () => {
    const number = document.querySelector('.record-number')?.textContent.trim() || 'this entry';
    const sure = globalThis.confirmSave ? await globalThis.confirmSave('Delete ' + number + (document.querySelector('[data-fa-sheet]') ? ' and the freight voucher and debit note made for it' : '') + '? This cannot be undone')
      : confirm('Delete ' + number + '? This cannot be undone.');
    if (!sure) return;
    button.disabled = true;
    try {
      const response = await fetch('/entries/freight-advice/' + encodeURIComponent(button.dataset.faDelete) + '/delete', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ actor: document.body.dataset.actor }) });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(answer.error || 'The entry was not deleted. Refresh the page and try again.');
      location.href = answer.url;
    } catch (error) {
      button.disabled = false;
      const status = document.querySelector('#entry-message');
      if (status) { status.dataset.error = 'true'; status.textContent = error.message; } else alert(error.message);
    }
  });
}
