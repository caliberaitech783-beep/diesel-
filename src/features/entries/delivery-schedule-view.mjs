// The Delivery / Diversion Schedule Pulse makes from an approved PO: its details, its route, Update Route and the route history.
import { esc } from './entry-shell.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { dmy, istDateTime } from '../date-format/date-format.mjs';
import { withDocStrip } from './doc-strip.mjs';
import { diversionSites, diversionRefusal } from './delivery-schedule-auto.mjs';

const truck = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>';
const litres = value => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export const scheduleHeading = doc => withDocStrip(
  `<div class="ds-auto-head"><span class="ds-auto-icon">${truck}</span><div><h1>Delivery / Diversion Schedule</h1><p>Made by Pulse when the purchase order was approved</p></div></div>`, doc, {});

export function scheduleView(doc, { po, mayRoute, routeRefusal, sites }) {
  const d = doc.data ?? {}, r = doc.result ?? {}, diverted = Boolean(r.route), current = d.deliveryLocation, from = d.orderSite ?? current;
  const field = (label, value, note = '', cls = '') => `<div class="ds-f"><span>${esc(label)}</span><b${cls ? ` class="${cls}"` : ''}>${value}</b><small>${note ? esc(note) : '&nbsp;'}</small></div>`;
  const poLink = d.po ? `<a href="/entries/record/${esc(d.po)}" title="Open the purchase order">${esc(r.order || 'Purchase order')}</a>` : esc(r.order || '—');
  const history = r.routeHistory ?? [];
  const status = doc.status === 'Superseded' ? '<span class="ds-tag old">Replaced</span>' : diverted ? '<span class="ds-tag div">Diverted</span>' : '<span class="ds-tag auto">Auto-generated</span>';
  const choices = diversionSites(doc), nowhere = diversionRefusal(doc);
  const button = doc.status !== 'Posted' ? ''
    : mayRoute && nowhere ? `<span class="ds-route-note">${esc(nowhere)}</span>`
    : mayRoute ? `<button type="button" class="primary ds-route-open" data-route-open>⇄ ${diverted ? 'Change Route' : 'Update Route'} <kbd>Alt+R</kbd></button>`
    : routeRefusal ? `<span class="ds-route-note">${esc(routeRefusal)}</span>` : '';
  return `<div class="ds-auto" data-schedule="${esc(doc.id)}">
  <p class="ds-sub"><a href="/entries/type/E4">← All Delivery / Diversion Schedules</a>${status}</p>
  <section class="ds-card">
    <div class="ds-ch"><span class="ds-n">01</span><h2>Schedule Details</h2><span class="ds-sp"></span>
      <button type="button" class="ds-print" data-print>Print</button>${button}</div>
    <div class="ds-grid">
      ${field('Site', esc(current || '—'), diverted ? 'PO site ' + from : 'From purchase order')}
      ${field('Posting Date', esc(dmy(doc.day) || '—'))}
      ${field('Purchase Order No.', poLink, po?.data?.supplier ?? r.supplier ?? '', 'ds-link')}
      ${field('Expected Delivery Date', esc(dmy(d.deliveryDate) || '—'))}
      ${field('Item Name', esc(d.item || '—'))}
      ${field('Diesel Qty (L)', esc(litres(r.litres ?? d.litres)))}
    </div>
    <div class="ds-route"><span class="ds-lb">Route</span>${diverted
      ? `<span class="ds-pt old">${esc(from)}</span><span class="ds-arr" aria-hidden="true">→</span><span class="ds-pt to">${esc(current)}</span><span class="ds-meta">Updated by <b>${esc(r.route.by)}</b> · ${esc(istDateTime(r.route.at))}</span>`
      : `<span class="ds-pt">${esc(current || '—')}</span>`}</div>
  </section>
  <section class="ds-card ds-hist">
    <div class="ds-ch"><span class="ds-n">02</span><h2>Route History</h2></div>
    <div class="ds-table"><table><thead><tr><th>Date &amp; Time</th><th>From</th><th>To</th><th>Updated By</th></tr></thead><tbody>${history.length
      ? history.slice().reverse().map(h => `<tr><td>${esc(istDateTime(h.at))}</td><td>${esc(h.from)}</td><td><b>${esc(h.to)}</b></td><td>${esc(h.by)}</td></tr>`).join('')
      : '<tr><td colspan="4" class="ds-empty">No route changes yet</td></tr>'}</tbody></table></div>
  </section>
  ${mayRoute ? `<dialog class="ds-route-dialog" data-route-dialog aria-labelledby="ds-route-title">
    <form method="dialog" data-route-form>
      <div class="ds-mh"><div><h3 id="ds-route-title">Update Route</h3><small>${esc(r.order || formatIndentNumber(doc.number || ''))}</small></div><button type="button" class="ds-x" data-route-close title="Close (Esc)" aria-label="Close">×</button></div>
      <div class="ds-mb">
        <label><span>Purchase Order Site</span><input class="ds-in" value="${esc(from)}" readonly tabindex="-1"></label>
        <span class="ds-marr" aria-hidden="true">→</span>
        <label><span>Diversion Site *</span><select class="ds-in" name="to" data-route-to><option value="">Select diversion site</option>${
          choices.map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join('')}${diverted && from !== current ? '' : ''}</select></label>
        <output class="ds-err" data-route-error role="alert"></output>
      </div>
      <div class="ds-mf"><button type="button" data-route-close>Cancel</button><button type="submit" class="primary" data-route-save>Update Route</button></div>
    </form>
  </dialog>` : ''}
</div>`;
}
