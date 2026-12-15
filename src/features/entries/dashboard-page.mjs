// Diesel Dashboard, laid out as the Diesel Department prototype: a filter bar (period, dates, site), section tabs,
// a row of figure cards and chart cards beneath. Figures come from saved entries and the stock book.
import { statusTone } from './status-tone.mjs';
import { byId } from './catalog.mjs';
import { esc, option, page } from './entry-shell.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { dashboardFigures, period, presets, previousPeriod } from './dashboard-figures.mjs';
import { icons } from './workspace-map.mjs';
import { icon } from './dashboard-icons.mjs';

const tabs = [['overview', 'Overview', 'dashboard'], ['buy', 'Buy', 'buy'], ['receive', 'Receive', 'receive'], ['stock', 'Stock Storage', 'stock'],
  ['issue', 'Fuel Issued', 'fuel'], ['accounts', 'Accounts & Billing', 'accounts']];

const whole = value => Math.round(value).toLocaleString('en-IN');
const two = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const one = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
// Quantities show in kilolitres and money in crore or lakh, as the prototype shows them.
const kl = value => value === null || value === undefined ? null : one(value / 1000);
const money = value => value >= 1e7 ? ['₹ ' + two(value / 1e7), 'Cr'] : ['₹ ' + two(value / 1e5), 'lakh'];
const lakh = value => two(value / 1e5) + ' lakh';
const dayText = day => String(day ?? '').slice(0, 10).split('-').reverse().join('-');

// The change against the period just before, on a card.
function change(now, was) {
  if (typeof now !== 'number' || typeof was !== 'number' || now === was) return '';
  if (!was) return `<span class="kpi-change up" title="Nothing in the previous period">▲ new</span>`;
  const percent = Math.round((now - was) / was * 100);
  return `<span class="kpi-change ${percent >= 0 ? 'up' : 'down'}" title="Against the period just before">${percent >= 0 ? '▲' : '▼'} ${Math.abs(percent)}%</span>`;
}
// A figure card: label and its own icon, value and unit, a one-line note, amber when something needs a look; it opens its records.
const card = link => ({ label, icon: name, value, unit = '', note, warn, type, now, was }) => {
  const inside = `<span class="kpi-top"><span class="kpi-label">${esc(label)}</span><span class="kpi-ic">${icon(name)}</span></span>
  <strong class="kpi-value">${value === null ? '—' : esc(value)}${value !== null && unit ? `<small>${esc(unit)}</small>` : ''}</strong><span class="kpi-note">${warn && value !== null ? icon('alert', 13) : ''}${esc(value === null ? 'No data yet' : note)}${value === null ? '' : change(now, was)}</span>`;
  return type ? `<a class="kpi${warn ? ' warn' : ''}" href="${esc(link(type))}" title="Open these records">${inside}</a>` : `<div class="kpi${warn ? ' warn' : ''}">${inside}</div>`;
};
const moneyCard = (value, rest) => { const [shown, unit] = money(value); return { value: shown, unit, ...rest }; };

// Needs attention: the exceptions of the period, ahead of the cards and charts on the Overview, each opening what is behind it.
// Only what is actually wrong is listed; with nothing wrong the strip says so.
function attention(f, register, tabLink) {
  const o = f.overview, a = f.accounts, v = f.issue, items = [];
  if (o.shortagePercent > 0.3) items.push(['alert', 'Shortage ' + whole(o.shortage) + ' L', two(o.shortagePercent) + '% of invoice quantity, above 0.30%', register('E7')]);
  if (o.daysOfCover !== null && o.daysOfCover < 5) items.push(['gauge', 'Only ' + one(o.daysOfCover) + ' days of stock', 'Closing stock ÷ average daily issue; raise an indent', register('E1')]);
  if (v.secondFills) items.push(['repeat', whole(v.secondFills) + ' second filling' + (v.secondFills === 1 ? '' : 's') + ' in a shift', 'Same vehicle filled again in one shift', tabLink('issue')]);
  if (a.pending) items.push(['hourglass', whole(a.pending) + ' GRN' + (a.pending === 1 ? '' : 's') + ' not billed', '₹ ' + lakh(a.pendingValue) + ' waiting for a purchase bill', tabLink('accounts')]);
  if (!items.length) return '<section class="attention calm" aria-label="Needs attention"><h2>Needs attention</h2><p>Nothing needs attention for this period and site.</p></section>';
  return `<section class="attention" aria-label="Needs attention"><h2>Needs attention <small>${items.length}</small></h2><ul>${items.map(([name, title, note, href]) =>
    `<li><a href="${esc(href)}">${icon(name, 18)}<span><b>${esc(title)}</b><small>${esc(note)}</small></span></a></li>`).join('')}</ul></section>`;
}
function cards(tab, f, p, link) {
  const o = f.overview, b = f.buy, r = f.receive, s = f.stock, v = f.issue, a = f.accounts;
  const cover = { label: 'Days of Cover', icon: 'gauge', value: o.daysOfCover === null ? null : one(o.daysOfCover), unit: 'days', note: 'Closing stock ÷ avg daily issue', warn: o.daysOfCover !== null && o.daysOfCover < 5 };
  const closing = { label: 'Closing Stock', icon: 'warehouse', value: kl(o.closing), unit: 'KL', note: 'All storage locations · as on ' + dayText(f.to) };
  const shortage = { label: 'Shortage', icon: 'alert', value: o.shortage === null ? null : whole(o.shortage), unit: 'L', note: o.shortagePercent === null ? 'Against invoice qty' : two(o.shortagePercent) + '% of invoice qty',
    warn: o.shortagePercent > 0.3, type: 'E7', now: o.shortage, was: p.overview.shortage };
  const list = {
    overview: [{ label: 'Diesel Received', icon: 'droplets', value: kl(o.received), unit: 'KL', note: o.grns + ' GRNs posted', type: 'E7', now: o.received, was: p.overview.received },
      { label: 'Diesel Issued', icon: 'activity', value: kl(o.issued), unit: 'KL', note: whole(o.fuelEntries) + ' fuel entries', type: 'E11', now: o.issued, was: p.overview.issued },
      closing,
      moneyCard(o.purchaseValue, { label: 'Purchase Value', icon: 'rupee', note: o.averageRate === null ? 'Diesel received' : 'Avg rate ₹ ' + two(o.averageRate) + ' / L', type: 'E7', now: o.purchaseValue, was: p.overview.purchaseValue }),
      shortage, cover],
    buy: [{ label: 'Indents Raised', icon: 'file', value: whole(b.indents), note: 'Requirements from sites', type: 'E1', now: b.indents, was: p.buy.indents },
      { label: 'Purchase Orders', icon: 'clipboard', value: whole(b.orders), note: f.poBySupplier.length + ' supplier' + (f.poBySupplier.length === 1 ? '' : 's') + ' used', type: 'E2', now: b.orders, was: p.buy.orders },
      { label: 'Ordered Qty', icon: 'droplets', value: kl(b.ordered), unit: 'KL', note: 'Total quantity on POs', type: 'E2', now: b.ordered, was: p.buy.ordered },
      moneyCard(b.orderValue, { label: 'PO Value', icon: 'rupee', note: 'Total value of POs', type: 'E2', now: b.orderValue, was: p.buy.orderValue }),
      { label: 'Average Rate', icon: 'trend', value: b.averageRate === null ? null : '₹ ' + two(b.averageRate), unit: '/ L', note: 'Weighted by quantity' },
      { label: 'Payment Advices', icon: 'wallet', value: whole(b.payments), note: money(b.paid).join(' ') + ' posted', type: 'E3', now: b.payments, was: p.buy.payments }],
    receive: [{ label: 'GRNs Made', icon: 'package', value: whole(r.grns), note: 'One GRN per tanker', type: 'E7', now: r.grns, was: p.receive.grns },
      { label: 'Qty Received', icon: 'droplets', value: kl(r.received), unit: 'KL', note: r.grns ? one(r.received / r.grns / 1000) + ' KL per GRN' : 'Net received quantity', type: 'E7', now: r.received, was: p.receive.received },
      { label: 'Invoice Qty', icon: 'file', value: kl(r.invoiced), unit: 'KL', note: 'On supplier invoices', type: 'E7', now: r.invoiced, was: p.receive.invoiced },
      shortage, moneyCard(r.value, { label: 'Received Value', icon: 'rupee', note: 'Received quantity × rate', type: 'E7', now: r.value, was: p.receive.value })],
    stock: [closing, { ...cover, note: 'At the current issue rate' },
      { label: 'Site to Site Transfers', icon: 'truck', value: whole(s.siteTransfers), note: 'In selected period', type: 'E19', now: s.siteTransfers, was: p.stock.siteTransfers },
      { label: 'Internal Transfers', icon: 'repeat', value: whole(s.internalTransfers), note: 'Tank ↔ bowser movements', type: 'E20', now: s.internalTransfers, was: p.stock.internalTransfers }],
    issue: [{ label: 'Diesel Issued', icon: 'fuel', value: kl(v.issued), unit: 'KL', note: 'To vehicles & equipment', type: 'E11', now: v.issued, was: p.issue.issued },
      { label: 'Fuel Entries', icon: 'list', value: whole(v.fuelEntries), note: 'Individual fillings', type: 'E11', now: v.fuelEntries, was: p.issue.fuelEntries },
      { label: 'Average Daily Issue', icon: 'calendar', value: kl(v.perDay), unit: 'KL', note: 'Over ' + f.days + ' day' + (f.days > 1 ? 's' : '') },
      { label: 'Second Fillings', icon: 'alert', value: whole(v.secondFills), note: v.secondFills ? 'Same vehicle twice in a shift · review' : 'None in this period', warn: v.secondFills > 0 }],
    accounts: [{ label: 'Purchase Bills Booked', icon: 'receipt', value: whole(a.bills), note: 'Purchase bills entered', type: 'E8', now: a.bills, was: p.accounts.bills },
      moneyCard(a.billValue, { label: 'Bills Value', icon: 'rupee', note: 'Booked in period', type: 'E8', now: a.billValue, was: p.accounts.billValue }),
      { label: 'Pending Bills', icon: 'hourglass', value: whole(a.pending), note: 'Receipts awaiting bill', warn: a.pending > 15, type: 'E7' },
      { ...moneyCard(a.pendingValue, { label: 'Pending Value', icon: 'rupee', note: 'Not yet billed' }) },
      { label: 'Payment Advices', icon: 'wallet', value: whole(a.payments), note: 'In selected period', type: 'E3', now: a.payments, was: p.accounts.payments }],
  }[tab];
  return `<div class="kpi-grid n${list.length}">${list.map(card(link)).join('')}</div>`;
}

// Charts are SVG drawn on the server, as the prototype draws them: bars, a line over bars, smooth lines, labelled horizontal bars.
const empty = '<p class="chart-empty">No data for this period</p>';
// Charts in a wide card are drawn 720 wide; in a one-column card 380 wide, so their text stays the same size.
let W = 720; const H = 270, LEFT = 52, BOTTOM = 30, TOP = 12;
const niceTop = value => { if (value <= 0) return 1; const step = 10 ** Math.floor(Math.log10(value)), n = value / step; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * step; };
const tick = value => Math.abs(value) >= 100 ? whole(value) : Number(value.toFixed(2)).toLocaleString('en-IN');
function frame(points, low, high, digits) {
  const plot = H - BOTTOM - TOP, y = value => TOP + plot - (value - low) / (high - low || 1) * plot;
  const grid = [0, .25, .5, .75, 1].map(part => { const value = low + (high - low) * part;
    return `<line class="chart-grid" x1="${LEFT}" x2="${W}" y1="${y(value).toFixed(1)}" y2="${y(value).toFixed(1)}"/><text class="chart-axis" x="${LEFT - 10}" y="${(y(value) + 4).toFixed(1)}" text-anchor="end">${digits ? two(value) : tick(value)}</text>`; }).join('');
  const slot = (W - LEFT - 8) / points.length, every = Math.ceil(points.length / (W > 500 ? 11 : 5)), x = index => LEFT + index * slot + slot / 2;
  const labels = points.map((point, index) => index % every ? '' : `<text class="chart-axis" x="${x(index).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(point.label)}</text>`).join('');
  return { y, x, slot, grid, labels };
}
// A smooth line through the points (Catmull-Rom curves), as the prototype's trend lines.
const smooth = dots => dots.length < 2 ? '' : dots.map(([px, py], index) => {
  if (!index) return `M${px.toFixed(1)},${py.toFixed(1)}`;
  const [x0, y0] = dots[Math.max(0, index - 2)], [x1, y1] = dots[index - 1], [x3, y3] = dots[Math.min(dots.length - 1, index + 1)];
  return `C${(x1 + (px - x0) / 6).toFixed(1)},${(y1 + (py - y0) / 6).toFixed(1)} ${(px - (x3 - x1) / 6).toFixed(1)},${(py - (y3 - y1) / 6).toFixed(1)} ${px.toFixed(1)},${py.toFixed(1)}`;
}).join(' ');
const legend = items => `<p class="chart-legend">${items.map(([name, kind]) => `<span class="${kind}">${esc(name)}</span>`).join('')}</p>`;
// Bars for one series, and optionally a line for a second one drawn over them (Received bars, Issued line).
// The hover box: for each point its place on the chart, its date and each series' figure. assets/dashboard.js draws
// the guide line, the highlighted dot and the box from it, as the prototype's charts do.
const hover = (tips, top) => ` data-tip="${esc(JSON.stringify(tips))}" data-top="${top}"`;
const marks = `<line class="chart-cursor" x1="0" x2="0" y1="${TOP}" y2="${H - BOTTOM}" hidden/><circle class="chart-focus" r="5" hidden/>`;
function barChart(points, [key, name, unit], line) {
  const values = points.flatMap(point => [point[key] ?? 0, line ? point[line[0]] ?? 0 : 0]);
  if (!values.some(Boolean)) return empty;
  const high = niceTop(Math.max(...values)), { y, x, slot, grid, labels } = frame(points, 0, high);
  const bar = Math.max(2, Math.min(18, slot * .62));
  const bars = points.map((point, index) => { const value = point[key] ?? 0;
    return `<rect class="chart-bar series-0" x="${(x(index) - bar / 2).toFixed(1)}" y="${y(value).toFixed(1)}" width="${bar.toFixed(1)}" height="${(y(0) - y(value)).toFixed(1)}" rx="3"/>`; }).join('');
  const over = line ? `<path class="chart-line accent" d="${smooth(points.map((point, index) => [x(index), y(point[line[0]] ?? 0)]))}"/>` : '';
  const tips = points.map((point, index) => ({ x: +x(index).toFixed(1), y: line ? +y(point[line[0]] ?? 0).toFixed(1) : null, l: point.label,
    v: [[name, tick(point[key] ?? 0) + ' ' + unit, 'series-0'], ...(line ? [[line[1], tick(point[line[0]] ?? 0) + ' ' + unit, 'accent']] : [])] }));
  return `<svg class="chart"${hover(tips, TOP)} viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(name + (line ? ' and ' + line[1] : ''))}">${grid}${bars}${over}${labels}${marks}</svg>${line ? legend([[line[1], 'accent'], [name, 'series-0']]) : ''}`;
}
function lineChart(points, [key, name, unit], digits = 0) {
  const values = points.map(point => point[key]).filter(value => typeof value === 'number');
  if (!values.length || !values.some(Boolean)) return empty;
  let low = Math.min(...values), high = Math.max(...values);
  if (high === low) { high += Math.max(1, high * .02); low = Math.max(0, low - Math.max(1, low * .02)); }
  const pad = (high - low) * .12; low = Math.max(0, low - pad); high += pad;
  const { y, x, grid, labels } = frame(points, low, high, digits);
  const dots = points.map((point, index) => typeof point[key] === 'number' ? [x(index), y(point[key]), point] : null).filter(Boolean);
  const area = dots.length > 1 ? `<path class="chart-area" d="${smooth(dots)} L${dots.at(-1)[0].toFixed(1)},${y(low).toFixed(1)} L${dots[0][0].toFixed(1)},${y(low).toFixed(1)} Z"/>` : '';
  const tips = dots.map(([px, py, point]) => ({ x: +px.toFixed(1), y: +py.toFixed(1), l: point.label, v: [[name, (digits ? two(point[key]) : tick(point[key])) + ' ' + unit, 'series-0']] }));
  return `<svg class="chart"${hover(tips, TOP)} viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(name)}">${grid}${area}<path class="chart-line series-0" d="${smooth(dots)}"/>${labels}${marks}</svg>`;
}
// Horizontal bars with the name on the left and the figure at the end, as the prototype's supplier charts.
// Drawn as page elements, not a scaled picture, so the text stays full size in a narrow card.
function hbarChart(rows, valueOf, shownOf) {
  const list = rows.slice(0, 8).filter(row => valueOf(row) > 0), top = Math.max(0, ...list.map(valueOf));
  if (!list.length) return empty;
  return `<ul class="hbars">${list.map(item => `<li title="${esc(item.name + ': ' + shownOf(item))}"><span class="hbar-name">${esc(item.name)}</span>
    <progress max="${top}" value="${valueOf(item)}">${esc(shownOf(item))}</progress><b>${esc(shownOf(item))}</b></li>`).join('')}</ul>`;
}
// Closing stock by site: each site's total of its storage locations, with its share of all stock.
function stockSites(rows) {
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.litres), 0);
  if (!rows.length || !total) return '<p class="chart-empty">No stock for this period</p>';
  return `<ul class="site-stock">${rows.map(row => { const share = Math.round(Math.max(0, row.litres) / total * 100);
    return `<li><b>${esc(row.name)}</b><progress max="100" value="${share}">${share}%</progress><span><strong>${one(row.litres / 1000)}</strong> KL · all storage locations</span><em>${share}%</em></li>`; }).join('')}</ul>`;
}

// A recent-records table: number (opens the record), then the columns that matter for that kind of record.
function recentTable(rows, columns) {
  if (!rows.length) return '<p class="chart-empty">No records in this period</p>';
  return `<div class="scroll"><table class="dash-table"><thead><tr><th>Number</th>${columns.map(([name, , right]) => `<th${right ? ' class="number"' : ''}>${esc(name)}</th>`).join('')}<th>Status</th></tr></thead><tbody>${rows.map(row =>
    `<tr><td><a class="record-link" href="/entries/record/${esc(row.id)}">${esc(formatIndentNumber(row.number ?? '') || 'Draft')}</a></td>${columns.map(([, pick, right]) => `<td${right ? ' class="number"' : ''}>${esc(pick(row) ?? '—')}</td>`).join('')}
      <td><span class="status-pill ${statusTone(row.status)}">${esc(row.status)}</span></td></tr>`).join('')}</tbody></table></div>`;
}
const narrow = draw => { W = 380; try { return draw(); } finally { W = 720; } };
const panel = (title, note, body, wide = '') => `<section class="dash-card${wide}"><header><h2>${esc(title)}</h2><p class="dash-note">${esc(note)}</p></header>${body}</section>`;
const amount = value => typeof value === 'number' ? whole(value) : '—';

function charts(tab, f, range, siteNameOf) {
  const per = f.per, asOn = 'As on ' + dayText(range.to);
  const trendKl = f.trend.map(point => ({ ...point, received: point.received / 1000, issued: point.issued / 1000, ordered: point.ordered / 1000, closing: point.closing === null ? null : point.closing / 1000, valueLakh: point.purchaseValue / 1e5 }));
  const siteCol = ['Site', row => siteNameOf(row.site)], dayCol = ['Date', row => dayText(row.day)], supplierCol = ['Supplier', row => row.result?.supplier ?? row.data?.supplier ?? row.data?.party];
  const stockBySite = stockSites(f.stockBySite);
  return {
    overview: () => panel('Diesel Received vs Issued', 'KL, ' + per, barChart(trendKl, ['received', 'Received', 'KL'], ['issued', 'Issued']), ' span-2')
      + panel('Closing Stock by Site', asOn + ' · total of all storage locations', stockBySite)
      + panel('Average Purchase Rate', '₹ per litre, ' + per, lineChart(f.trend, ['purchaseRate', 'Avg rate', '₹/L'], 2), ' span-2')
      + panel('Purchase Value', '₹ lakh, ' + per, narrow(() => barChart(trendKl, ['valueLakh', 'Value', 'lakh']))),
    buy: () => panel('Ordered Quantity', 'KL, ' + per, barChart(trendKl, ['ordered', 'Ordered', 'KL']), ' span-2')
      + panel('PO Qty and Value by Supplier', '₹ lakh · KL ordered', hbarChart(f.poBySupplier, row => row.value, row => lakh(row.value) + ' · ' + one(row.litres / 1000) + ' KL'))
      + panel('Average Rate by Supplier', '₹ per litre', hbarChart(f.poBySupplier.filter(row => row.rate !== null), row => row.rate, row => two(row.rate) + ' ₹/L'))
      + panel('Average Purchase Rate Trend', '₹ per litre, ' + per, lineChart(f.trend, ['orderRate', 'Avg rate', '₹/L'], 2), ' span-2')
      + panel('Recent PO Records', 'Latest 7 in selected period', recentTable(f.recent('E2'), [siteCol, dayCol, supplierCol,
        ['Qty (L)', row => amount(row.result?.litres), true], ['Value (₹)', row => amount(row.result?.value), true]]), ' span-3'),
    receive: () => panel('Diesel Received', 'KL, ' + per, barChart(trendKl, ['received', 'Received', 'KL']), ' span-2')
      + panel('Shortage % by Supplier', 'Shortage ÷ invoice quantity', hbarChart(f.shortageBySupplier, row => row.percent, row => two(row.percent) + '%'))
      + panel('GRNs Made by Site', 'Count', hbarChart(f.grnsBySite, row => row.count, row => whole(row.count)))
      + panel('Recent GRNs', 'Latest 7 in selected period', recentTable(f.recent('E7'), [siteCol, dayCol, supplierCol,
        ['Received (L)', row => amount(row.result?.accepted), true], ['Shortage (L)', row => amount(row.result?.shortage), true], ['Value (₹)', row => amount(row.result?.value), true]]), ' span-2'),
    stock: () => panel('Closing Stock by Site', asOn + ' · total of all storage locations', stockBySite)
      + panel('Closing Stock Trend', 'KL, end of each ' + (per === 'daily' ? 'day' : per === 'weekly' ? 'week' : 'month'), lineChart(trendKl, ['closing', 'Closing stock', 'KL']), ' span-2')
      + panel('Recent Transfers', 'Site to site and internal · latest 7', recentTable(f.recent('E19', 'E20', 'E12', 'E10A', 'E10B'), [
        ['Transfer', row => row.type === 'E19' || row.type === 'E12' ? 'Site to site' : 'Internal'], dayCol,
        ['From → To', row => row.type === 'E19' ? row.data?.toSite + ' → ' + row.data?.fromSite : row.type === 'E20' ? row.data?.place + ' · ' + row.data?.fromStorage : byId[row.type]?.name],
        ['Qty (L)', row => amount(row.type === 'E19' ? row.result?.dispatch?.qty ?? row.data?.litres : row.result?.litres ?? row.data?.litres), true]]), ' span-3'),
    issue: () => panel('Issue by Equipment Type', 'KL', hbarChart(f.issueByType, row => row.litres, row => one(row.litres / 1000) + ' KL'))
      + panel('Issue by Shift', 'KL', narrow(() => barChart(f.issueByShift.map(row => ({ label: row.name, issued: row.litres / 1000 })), ['issued', 'Issued', 'KL'])))
      + panel('Diesel Issue Trend', 'KL, ' + per, narrow(() => lineChart(trendKl, ['issued', 'Issued', 'KL'])))
      + (f.secondFills.length ? panel('Second Fillings in a Shift', 'Same vehicle filled again in one shift · for the in-charge to review', recentTable(f.secondFills.slice(0, 10), [siteCol, dayCol, ['Shift', row => row.data?.shift],
        ['Vehicle', row => row.data?.vehicle], ['Litres', row => amount(row.result?.litres ?? row.data?.litres), true], ['Earlier filling', row => row.result.secondFill.earlier + ' · ' + amount(row.result.secondFill.earlierLitres) + ' L'],
        ['Reason', row => row.result.secondFill.reason]]), ' span-3 exception') : '')
      + panel('Recent Fuel Issue Records', 'Latest 7 in selected period', recentTable(f.recent('E11'), [siteCol, dayCol, ['Shift', row => row.data?.shift],
        ['Vehicle', row => row.data?.vehicle], ['Storage', row => row.data?.storage], ['Litres', row => amount(row.result?.litres ?? row.data?.litres), true]]), ' span-3'),
    accounts: () => panel('Pending Bills by Site', '₹ lakh not yet billed', hbarChart(f.pendingBySite, row => row.value, row => lakh(row.value) + ' · ' + row.count))
      + panel('Bill Value by Supplier', '₹ lakh booked in period', hbarChart(f.billBySupplier, row => row.value, row => lakh(row.value)), ' span-2')
      + panel('Recent Purchase Bills', 'Latest 7 in selected period', recentTable(f.recent('E8'), [siteCol, dayCol, supplierCol, ['Bill No.', row => row.data?.bill],
        ['Amount (₹)', row => amount(row.result?.pbAmount ?? row.result?.payable), true]]), ' span-3'),
  }[tab]();
}

// sites: [[value, name]] this person may look at. rows hold the chosen sites' entries; movements the chosen sites' stock book.
export function dashboardPage(actor, rows, query, { sites, site, today, movements = [], names: keyNames = [], vehicleType }) {
  const range = period(query, today), tab = tabs.some(([id]) => id === query.tab) ? query.tab : query.tab === 'vehicle' ? 'issue' : 'overview';
  const all = !site || site === 'all', names = new Map([...keyNames, ...sites]), siteNameOf = value => names.get(value) ?? value;
  const ticked = all ? [] : String(site).split(','), shownSites = all ? 'All sites' : ticked.length > 2 ? ticked.length + ' sites' : ticked.map(siteNameOf).join(', ');
  const figures = { ...dashboardFigures(rows, range, { movements, siteName: siteNameOf, vehicleType }), to: range.to };
  const before = dashboardFigures(rows, previousPeriod(range), { movements, siteName: siteNameOf, vehicleType });
  // A card opens that entry's register for the same dates and the same site or sites the Dashboard is showing.
  const register = type => '/entries/type/' + type + '?' + new URLSearchParams({ from: range.from, to: range.to, ...(site === actor.site ? {} : { sites: site || 'all' }) });
  const link = change => '/entries/dashboard?' + new URLSearchParams({ tab, site, ...(range.preset ? { preset: range.preset } : { from: range.from, to: range.to }), ...change });
  const heading = `<div class="ws-heading dash-head"><h1>Diesel Dashboard</h1><p>${esc(dayText(range.from))} to ${esc(dayText(range.to))} · ${esc(shownSites)}</p></div>`;
  const body = `<form class="dash-filter" method="get" action="/entries/dashboard" data-dash-filter><input type="hidden" name="tab" value="${esc(tab)}">
      <div class="dash-presets" role="group" aria-label="Period">${presets(today).map(preset => `<a href="${esc(link({ preset: preset.id, from: '', to: '' }))}"${preset.id === range.preset ? ' aria-current="true"' : ''}>${esc(preset.label)}</a>`).join('')}</div>
      <span class="dash-range">${icon('calendar', 15)}<input type="date" name="from" value="${esc(range.from)}" max="${esc(today)}" aria-label="From date"><span>to</span><input type="date" name="to" value="${esc(range.to)}" max="${esc(today)}" aria-label="To date"></span>
      <label class="dash-site">${icon('pin', 15)}<span>Site</span><select name="site" multiple data-ticks="All sites" aria-label="Sites">${sites.map(([value, name]) => option(value, name, ticked.includes(value))).join('')}</select></label>
      <button class="primary dash-show">Show</button></form>
    <nav class="dash-tabs" aria-label="Dashboard sections">${tabs.map(([id, label, icon]) => `<a href="${esc(link({ tab: id }))}"${id === tab ? ' aria-current="page"' : ''}>${icons[icon]}<span>${esc(label)}</span></a>`).join('')}</nav>
    ${tab === 'overview' ? attention(figures, register, id => link({ tab: id })) : ''}${cards(tab, figures, before, register)}
    <div class="dash-grid">${charts(tab, figures, range, siteNameOf)}</div>`;
  return page('Diesel Dashboard', actor, 'dashboard', '/entries/dashboard', body, heading);
}
