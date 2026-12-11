// Diesel Dashboard, laid out as the Diesel Department prototype: a filter bar (period, dates, site), section tabs,
// a row of figure cards and chart cards beneath. Figures come from saved entries and the stock book.
import { statusTone } from './status-tone.mjs';
import { byId } from './catalog.mjs';
import { esc, option, page } from './entry-shell.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { dashboardFigures, period, presets, previousPeriod } from './dashboard-figures.mjs';
import { icons } from './workspace-map.mjs';

const tabs = [['overview', 'Overview', 'dashboard'], ['buy', 'Buy', 'buy'], ['receive', 'Receive', 'receive'], ['stock', 'Stock Storage', 'stock'],
  ['issue', 'Fuel Issued', 'fuel'], ['accounts', 'Accounts & Billing', 'accounts']];

const whole = value => Math.round(value).toLocaleString('en-IN');
const two = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const litres = value => value === null || value === undefined ? null : whole(value);
const rupees = value => '₹ ' + whole(value);
const dayText = day => String(day ?? '').slice(0, 10).split('-').reverse().join('-');

// The change against the period just before, on a card.
function change(now, was) {
  if (typeof now !== 'number' || typeof was !== 'number' || now === was) return '';
  if (!was) return `<span class="kpi-change up" title="Nothing in the previous period">▲ new</span>`;
  const percent = Math.round((now - was) / was * 100);
  return `<span class="kpi-change ${percent >= 0 ? 'up' : 'down'}" title="Against the period just before">${percent >= 0 ? '▲' : '▼'} ${Math.abs(percent)}%</span>`;
}
// A figure card: label and icon, value and unit, a one-line note, amber when something needs a look; it opens its records.
const card = (link, icon) => ({ label, value, unit = '', note, warn, type, now, was }) => {
  const inside = `<span class="kpi-top"><span class="kpi-label">${esc(label)}</span><span class="kpi-ic" aria-hidden="true">${icons[icon] ?? ''}</span></span>
  <strong class="kpi-value">${value === null ? '—' : esc(value)}${value !== null && unit ? `<small>${esc(unit)}</small>` : ''}</strong><span class="kpi-note">${esc(value === null ? 'No data yet' : note)}${value === null ? '' : change(now, was)}</span>`;
  return type ? `<a class="kpi${warn ? ' warn' : ''}" href="${esc(link(type))}" title="Open these records">${inside}</a>` : `<div class="kpi${warn ? ' warn' : ''}">${inside}</div>`;
};

function cards(tab, f, p, link) {
  const o = f.overview, b = f.buy, r = f.receive, s = f.stock, v = f.issue, a = f.accounts;
  const cover = { label: 'Days of Cover', value: o.daysOfCover === null ? null : String(o.daysOfCover), unit: 'days', note: 'Closing stock ÷ avg daily issue', warn: o.daysOfCover !== null && o.daysOfCover < 5 };
  const closing = { label: 'Closing Stock', value: litres(o.closing), unit: 'L', note: 'All storage locations, as on the To date' };
  const shortage = { label: 'Shortage', value: litres(o.shortage), unit: 'L', note: o.shortagePercent === null ? 'Against invoice quantity' : two(o.shortagePercent) + '% of invoice quantity',
    warn: o.shortagePercent > 0.3, type: 'E7', now: o.shortage, was: p.overview.shortage };
  const list = {
    overview: [{ label: 'Diesel Received', value: litres(o.received), unit: 'L', note: o.grns + ' GRNs', type: 'E7', now: o.received, was: p.overview.received },
      { label: 'Diesel Issued', value: litres(o.issued), unit: 'L', note: o.fuelEntries + ' fuel entries', type: 'E11', now: o.issued, was: p.overview.issued },
      closing,
      { label: 'Purchase Value', value: rupees(o.purchaseValue), note: o.averageRate === null ? 'Diesel received' : 'Avg rate ₹ ' + two(o.averageRate) + ' / L', type: 'E7', now: o.purchaseValue, was: p.overview.purchaseValue },
      shortage, cover],
    buy: [{ label: 'Indents Raised', value: whole(b.indents), note: 'In the selected period', type: 'E1', now: b.indents, was: p.buy.indents },
      { label: 'Purchase Orders', value: whole(b.orders), note: 'Raised in the period', type: 'E2', now: b.orders, was: p.buy.orders },
      { label: 'Ordered Qty', value: litres(b.ordered), unit: 'L', note: 'Total quantity on POs', type: 'E2', now: b.ordered, was: p.buy.ordered },
      { label: 'PO Value', value: rupees(b.orderValue), note: 'Total value of POs', type: 'E2', now: b.orderValue, was: p.buy.orderValue },
      { label: 'Average Rate', value: b.averageRate === null ? null : '₹ ' + two(b.averageRate), unit: '/ L', note: 'Weighted by quantity' },
      { label: 'Payment Advices', value: whole(b.payments), note: rupees(b.paid) + ' posted', type: 'E3', now: b.payments, was: p.buy.payments }],
    receive: [{ label: 'GRNs Made', value: whole(r.grns), note: 'Posted GRNs', type: 'E7', now: r.grns, was: p.receive.grns },
      { label: 'Qty Received', value: litres(r.received), unit: 'L', note: 'Net received quantity', type: 'E7', now: r.received, was: p.receive.received },
      { label: 'Invoice Qty', value: litres(r.invoiced), unit: 'L', note: 'On supplier invoices', type: 'E7', now: r.invoiced, was: p.receive.invoiced },
      shortage, { label: 'Received Value', value: rupees(r.value), note: 'Received quantity × rate', type: 'E7', now: r.value, was: p.receive.value }],
    stock: [closing, { ...cover, note: 'At the current issue rate' },
      { label: 'Site to Site Transfers', value: whole(s.siteTransfers), note: 'Inter Unit Transfers in the period', type: 'E19', now: s.siteTransfers, was: p.stock.siteTransfers },
      { label: 'Internal Transfers', value: whole(s.internalTransfers), note: 'Tank and bowser movements', type: 'E20', now: s.internalTransfers, was: p.stock.internalTransfers }],
    issue: [{ label: 'Diesel Issued', value: litres(v.issued), unit: 'L', note: 'To vehicles and equipment', type: 'E11', now: v.issued, was: p.issue.issued },
      { label: 'Fuel Entries', value: whole(v.fuelEntries), note: 'Individual fillings', type: 'E11', now: v.fuelEntries, was: p.issue.fuelEntries },
      { label: 'Average Daily Issue', value: litres(v.perDay), unit: 'L', note: 'Over ' + f.days + ' day' + (f.days > 1 ? 's' : '') }],
    accounts: [{ label: 'Purchase Bills Booked', value: whole(a.bills), note: 'Posted purchase bills', type: 'E8', now: a.bills, was: p.accounts.bills },
      { label: 'Bills Value', value: rupees(a.billValue), note: 'Booked in the period', type: 'E8', now: a.billValue, was: p.accounts.billValue },
      { label: 'Pending Bills', value: whole(a.pending), note: 'GRNs awaiting a purchase bill', warn: a.pending > 15, type: 'E7' },
      { label: 'Pending Value', value: rupees(a.pendingValue), note: 'Not yet billed' },
      { label: 'Payment Advices', value: whole(a.payments), note: 'In the selected period', type: 'E3', now: a.payments, was: p.accounts.payments }],
  }[tab];
  const icon = tabs.find(([id]) => id === tab)[2];
  return `<div class="kpi-grid n${list.length}">${list.map(card(link, icon)).join('')}</div>`;
}

// Charts are SVG drawn on the server, so the page needs no script and no inline styling.
const empty = '<p class="chart-empty">No data for this period</p>';
function barChart(points, series, unit = '') {
  const top = Math.max(0, ...points.flatMap(point => series.map(([key]) => point[key] ?? 0)));
  if (!top) return empty;
  const width = 720, height = 250, left = 64, bottom = 32, plot = height - bottom - 12, slot = (width - left - 8) / points.length;
  const bar = Math.max(2, Math.min(26, (slot - 6) / series.length)), every = Math.ceil(points.length / 12);
  const y = value => 12 + plot - value / top * plot;
  const grid = [0, .25, .5, .75, 1].map(part => `<line class="chart-grid" x1="${left}" x2="${width}" y1="${y(top * part)}" y2="${y(top * part)}"/>
    <text class="chart-axis" x="${left - 8}" y="${y(top * part) + 4}" text-anchor="end">${whole(top * part)}</text>`).join('');
  const bars = points.map((point, index) => {
    const x = left + index * slot + (slot - bar * series.length) / 2;
    return series.map(([key, name], place) => `<rect class="chart-bar series-${place}" x="${(x + place * bar).toFixed(1)}" y="${y(point[key] ?? 0).toFixed(1)}" width="${(bar - 1).toFixed(1)}" height="${((point[key] ?? 0) / top * plot).toFixed(1)}" rx="3"><title>${esc(point.label)} · ${esc(name)}: ${whole(point[key] ?? 0)}${unit ? ' ' + esc(unit) : ''}</title></rect>`).join('')
      + (index % every ? '' : `<text class="chart-axis" x="${(left + index * slot + slot / 2).toFixed(1)}" y="${height - 10}" text-anchor="middle">${esc(point.label)}</text>`);
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(series.map(([, name]) => name).join(' and '))}">${grid}${bars}</svg>${legend(series)}`;
}
const legend = series => series.length > 1 ? `<p class="chart-legend">${series.map(([, name], place) => `<span class="series-${place}">${esc(name)}</span>`).join('')}</p>` : '';
function lineChart(points, series, digits = 0) {
  const values = points.flatMap(point => series.map(([key]) => point[key])).filter(value => typeof value === 'number');
  if (!values.length || !values.some(Boolean)) return empty;
  let low = Math.min(...values), high = Math.max(...values);
  if (high === low) { high += 1; low = Math.max(0, low - 1); }
  const pad = (high - low) * .1; low = Math.max(0, low - pad); high += pad;
  const width = 720, height = 250, left = 64, bottom = 32, plot = height - bottom - 12, step = points.length > 1 ? (width - left - 16) / (points.length - 1) : 0;
  const x = index => left + 8 + index * step, y = value => 12 + plot - (value - low) / (high - low) * plot, every = Math.ceil(points.length / 12);
  const shown = value => digits ? two(value) : whole(value);
  const grid = [0, .5, 1].map(part => { const value = low + (high - low) * part;
    return `<line class="chart-grid" x1="${left}" x2="${width}" y1="${y(value)}" y2="${y(value)}"/><text class="chart-axis" x="${left - 8}" y="${y(value) + 4}" text-anchor="end">${shown(value)}</text>`; }).join('');
  const lines = series.map(([key, name], place) => {
    const dots = points.map((point, index) => typeof point[key] === 'number' ? [x(index), y(point[key]), point] : null).filter(Boolean);
    return `<polyline class="chart-line series-${place}" points="${dots.map(([px, py]) => px.toFixed(1) + ',' + py.toFixed(1)).join(' ')}"/>`
      + dots.map(([px, py, point]) => `<circle class="chart-dot series-${place}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.5"><title>${esc(point.label)} · ${esc(name)}: ${shown(point[key])}</title></circle>`).join('');
  }).join('');
  const labels = points.map((point, index) => index % every ? '' : `<text class="chart-axis" x="${x(index).toFixed(1)}" y="${height - 10}" text-anchor="middle">${esc(point.label)}</text>`).join('');
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(series.map(([, name]) => name).join(' and '))}">${grid}${lines}${labels}</svg>${legend(series)}`;
}
// Horizontal bars, one per name, with the figure at the end and an optional second figure under the name.
function rankBars(rows, valueOf, shownOf, noteOf = () => '') {
  const list = rows.slice(0, 8), top = Math.max(0, ...list.map(valueOf));
  if (!list.length || !top) return empty;
  return `<ul class="rank-bars">${list.map(row => `<li><span class="rank-name">${esc(row.name)}${noteOf(row) ? `<small>${esc(noteOf(row))}</small>` : ''}</span>
    <b>${esc(shownOf(row))}</b><progress max="${top}" value="${Math.max(0, valueOf(row))}">${esc(shownOf(row))}</progress></li>`).join('')}</ul>`;
}

// A recent-records table: number (opens the record), then the columns that matter for that kind of record.
function recentTable(rows, columns) {
  if (!rows.length) return '<p class="chart-empty">No records in this period</p>';
  return `<div class="scroll"><table class="dash-table"><thead><tr><th>Number</th>${columns.map(([name, , right]) => `<th${right ? ' class="number"' : ''}>${esc(name)}</th>`).join('')}<th>Status</th></tr></thead><tbody>${rows.map(row =>
    `<tr><td><a class="record-link" href="/entries/record/${esc(row.id)}">${esc(formatIndentNumber(row.number ?? '') || 'Draft')}</a></td>${columns.map(([, pick, right]) => `<td${right ? ' class="number"' : ''}>${esc(pick(row) ?? '—')}</td>`).join('')}
      <td><span class="status-pill ${statusTone(row.status)}">${esc(row.status)}</span></td></tr>`).join('')}</tbody></table></div>`;
}
const panel = (title, note, body, wide = '') => `<section class="dash-card${wide}"><header><h2>${esc(title)}</h2><p class="dash-note">${esc(note)}</p></header>${body}</section>`;
const amount = value => typeof value === 'number' ? whole(value) : '—';

function charts(tab, f, range, siteNameOf) {
  const per = f.per, asOn = 'As on ' + dayText(range.to);
  const siteCol = ['Site', row => siteNameOf(row.site)], dayCol = ['Date', row => dayText(row.day)], supplierCol = ['Supplier', row => row.result?.supplier ?? row.data?.supplier ?? row.data?.party];
  const stockBySite = rankBars(f.stockBySite, row => row.litres, row => whole(row.litres) + ' L', () => 'Total of all storage locations');
  return {
    overview: () => panel('Diesel Received vs Issued', 'Litres, ' + per, barChart(f.trend, [['received', 'Received'], ['issued', 'Issued']], 'L'), ' span-2')
      + panel('Closing Stock', asOn + ' · by site', stockBySite)
      + panel('Average Purchase Rate', '₹ per litre, ' + per + ' · diesel received', lineChart(f.trend, [['purchaseRate', 'Avg rate']], 2), ' span-2')
      + panel('Purchase Value', '₹, ' + per + ' · diesel received', barChart(f.trend, [['purchaseValue', 'Purchase value']], '₹')),
    buy: () => panel('Ordered Qty', 'Litres, ' + per, barChart(f.trend, [['ordered', 'Ordered']], 'L'), ' span-2')
      + panel('PO Qty and Value by Supplier', '₹ value · litres ordered', rankBars(f.poBySupplier, row => row.value, row => rupees(row.value), row => whole(row.litres) + ' L ordered'))
      + panel('Average Rate by Supplier', '₹ per litre, weighted by quantity', rankBars(f.poBySupplier.filter(row => row.rate !== null).toSorted((a, b) => b.rate - a.rate), row => row.rate, row => '₹ ' + two(row.rate)))
      + panel('Average Purchase Rate Trend', '₹ per litre, ' + per + ' · purchase orders', lineChart(f.trend, [['orderRate', 'Avg rate']], 2), ' span-2')
      + panel('Recent PO Records', 'Latest 7 in the selected period', recentTable(f.recent('E2'), [siteCol, dayCol, supplierCol,
        ['Qty (L)', row => amount(row.result?.litres), true], ['Value (₹)', row => amount(row.result?.value), true]]), ' span-3'),
    receive: () => panel('Diesel Received', 'Litres, ' + per, barChart(f.trend, [['received', 'Received']], 'L'), ' span-2')
      + panel('Shortage % by Supplier', 'Shortage ÷ invoice quantity', rankBars(f.shortageBySupplier, row => row.percent, row => two(row.percent) + '%', row => whole(row.shortage) + ' L short'))
      + panel('GRNs Made by Site', 'Count', rankBars(f.grnsBySite, row => row.count, row => whole(row.count)))
      + panel('Recent GRNs', 'Latest 7 in the selected period', recentTable(f.recent('E7'), [siteCol, dayCol, supplierCol,
        ['Received (L)', row => amount(row.result?.accepted), true], ['Shortage (L)', row => amount(row.result?.shortage), true], ['Value (₹)', row => amount(row.result?.value), true]]), ' span-2'),
    stock: () => panel('Closing Stock by Site', asOn + ' · total of all storage locations', stockBySite)
      + panel('Closing Stock Trend', 'Litres, end of each ' + (per === 'daily' ? 'day' : per === 'weekly' ? 'week' : 'month'), lineChart(f.trend, [['closing', 'Closing stock']]), ' span-2')
      + panel('Recent Transfers', 'Site to site and internal · latest 7', recentTable(f.recent('E19', 'E20', 'E12', 'E10A', 'E10B'), [
        ['Transfer', row => row.type === 'E19' || row.type === 'E12' ? 'Site to site' : 'Internal'], dayCol,
        ['From → To', row => row.type === 'E19' ? row.data?.toSite + ' → ' + row.data?.fromSite : row.type === 'E20' ? row.data?.place + ' · ' + row.data?.fromStorage : byId[row.type]?.name],
        ['Qty (L)', row => amount(row.type === 'E19' ? row.result?.dispatch?.qty ?? row.data?.litres : row.result?.litres ?? row.data?.litres), true]]), ' span-3'),
    issue: () => panel('Issue by Equipment Type', 'Litres issued in the period', rankBars(f.issueByType, row => row.litres, row => whole(row.litres) + ' L', row => row.count + ' fillings'))
      + panel('Issue by Shift', 'Litres', rankBars(f.issueByShift, row => row.litres, row => whole(row.litres) + ' L', row => row.count + ' fillings'))
      + panel('Diesel Issue Trend', 'Litres, ' + per, lineChart(f.trend, [['issued', 'Issued']]))
      + panel('Recent Fuel Issue Records', 'Latest 7 in the selected period', recentTable(f.recent('E11'), [siteCol, dayCol, ['Shift', row => row.data?.shift],
        ['Vehicle', row => row.data?.vehicle], ['Storage', row => row.data?.storage], ['Litres', row => amount(row.result?.litres ?? row.data?.litres), true]]), ' span-3'),
    accounts: () => panel('Pending Bills by Site', '₹ not yet billed · GRNs awaiting a purchase bill', rankBars(f.pendingBySite, row => row.value, row => rupees(row.value), row => row.count + ' GRN' + (row.count > 1 ? 's' : '')))
      + panel('Bill Value by Supplier', '₹ booked in the period', rankBars(f.billBySupplier, row => row.value, row => rupees(row.value), row => row.count + ' bill' + (row.count > 1 ? 's' : '')), ' span-2')
      + panel('Recent Purchase Bills', 'Latest 7 in the selected period', recentTable(f.recent('E8'), [siteCol, dayCol, supplierCol, ['Bill No.', row => row.data?.bill],
        ['Amount (₹)', row => amount(row.result?.pbAmount ?? row.result?.payable), true]]), ' span-3'),
  }[tab]();
}

// sites: [[value, name]] this person may look at. rows hold the chosen sites' entries; movements the chosen sites' stock book.
export function dashboardPage(actor, rows, query, { sites, site, today, movements = [], names: keyNames = [], vehicleType }) {
  const range = period(query, today), tab = tabs.some(([id]) => id === query.tab) ? query.tab : query.tab === 'vehicle' ? 'issue' : 'overview';
  const all = !site || site === 'all', names = new Map([...keyNames, ...sites]), siteNameOf = value => names.get(value) ?? value;
  const figures = dashboardFigures(rows, range, { movements, siteName: siteNameOf, vehicleType });
  const before = dashboardFigures(rows, previousPeriod(range), { movements, siteName: siteNameOf, vehicleType });
  // A card opens that entry's register for the same dates and the same site or sites the Dashboard is showing.
  const register = type => '/entries/type/' + type + '?' + new URLSearchParams({ from: range.from, to: range.to, ...(site === actor.site ? {} : { sites: site || 'all' }) });
  const link = change => '/entries/dashboard?' + new URLSearchParams({ tab, site, ...(range.preset ? { preset: range.preset } : { from: range.from, to: range.to }), ...change });
  const heading = `<div class="ws-heading dash-head"><h1>Diesel Dashboard</h1><p>${esc(dayText(range.from))} to ${esc(dayText(range.to))} · ${esc(all ? 'All sites' : siteNameOf(site))}</p></div>`;
  const body = `<form class="dash-filter" method="get" action="/entries/dashboard"><input type="hidden" name="tab" value="${esc(tab)}">
      <div class="dash-presets" role="group" aria-label="Period">${presets(today).map(preset => `<a href="${esc(link({ preset: preset.id, from: '', to: '' }))}"${preset.id === range.preset ? ' aria-current="true"' : ''}>${esc(preset.label)}</a>`).join('')}</div>
      <span class="dash-range"><input type="date" name="from" value="${esc(range.from)}" max="${esc(today)}" aria-label="From date"><span>to</span><input type="date" name="to" value="${esc(range.to)}" max="${esc(today)}" aria-label="To date"></span>
      <label class="dash-site"><span class="visually-hidden">Site</span><select name="site">${option('', 'Select a site', !site)}${option('all', 'All sites', site === 'all')}${sites.map(([value, name]) => option(value, name, value === site)).join('')}</select></label>
      <button class="primary">Show</button></form>
    <nav class="dash-tabs" aria-label="Dashboard sections">${tabs.map(([id, label, icon]) => `<a href="${esc(link({ tab: id }))}"${id === tab ? ' aria-current="page"' : ''}>${icons[icon]}<span>${esc(label)}</span></a>`).join('')}</nav>
    ${cards(tab, figures, before, register)}
    <div class="dash-grid">${charts(tab, figures, range, siteNameOf)}</div>`;
  return page('Diesel Dashboard', actor, 'dashboard', '/entries/dashboard', body, heading);
}
