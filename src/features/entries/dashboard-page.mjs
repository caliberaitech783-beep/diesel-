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
// The person chooses how figures read, at the top of the Dashboard: money in ₹, lakh or crore (auto: crore from ₹ 1 crore,
// else lakh), and litres in L or KL. Set for each page drawn by dashboardPage.
let units = { money: 'auto', litres: 'kl' }, opener = null, mayOpen = () => true;
const LU = () => units.litres === 'l' ? 'L' : 'KL', litDiv = () => units.litres === 'l' ? 1 : 1000;
const moneyDiv = () => ({ rs: 1, cr: 1e7 })[units.money] ?? 1e5, moneyName = () => ({ rs: '₹', cr: '₹ crore' })[units.money] ?? '₹ lakh';
const moneyUnit = () => ({ rs: '₹', cr: 'Cr' })[units.money] ?? 'lakh';
const kl = value => value === null || value === undefined ? null : units.litres === 'l' ? whole(value) : one(value / 1000);
const money = value => units.money === 'rs' ? ['₹ ' + whole(value), ''] : units.money === 'lakh' ? ['₹ ' + two(value / 1e5), 'lakh']
  : units.money === 'cr' || value >= 1e7 ? ['₹ ' + two(value / 1e7), 'Cr'] : ['₹ ' + two(value / 1e5), 'lakh'];
const lakh = value => units.money === 'rs' ? whole(value) : units.money === 'cr' ? two(value / 1e7) + ' Cr' : two(value / 1e5) + ' lakh';
const dayText = day => String(day ?? '').slice(0, 10).split('-').reverse().join('-');

// The change against the period just before, on a card.
function change(now, was) {
  if (typeof now !== 'number' || typeof was !== 'number' || now === was) return '';
  if (!was) return `<span class="kpi-change up" title="Nothing in the previous period">▲ new</span>`;
  const percent = Math.round((now - was) / was * 100);
  return `<span class="kpi-change ${percent >= 0 ? 'up' : 'down'}" title="Against the period just before">${percent >= 0 ? '▲' : '▼'} ${Math.abs(percent)}% vs last period</span>`;
}
// A figure card: label and its own icon, value and unit, a one-line note, amber when something needs a look; it opens its records.
// worth: the rupee value of the quantity on the card, in bold under it.
const card = link => ({ label, icon: name, value, unit = '', worth, note, warn, type, now, was }) => {
  const inside = `<span class="kpi-top"><span class="kpi-label">${esc(label)}</span><span class="kpi-ic">${icon(name)}</span></span>
  <strong class="kpi-value">${value === null ? '—' : esc(value)}${value !== null && unit ? `<small>${esc(unit)}</small>` : ''}</strong>${value !== null && typeof worth === 'number' ? `<b class="kpi-worth">${esc(money(worth).join(' ').trim())}</b>` : ''}<span class="kpi-note">${warn && value !== null ? icon('alert', 13) : ''}${esc(value === null ? 'No data yet' : note)}${value === null ? '' : change(now, was)}</span>`;
  const key = ` data-dash-item="${esc(label)}"`;
  const href = type && link(type);
  return href ? `<a class="kpi${warn ? ' warn' : ''}"${key} href="${esc(href)}" title="Open these records">${inside}</a>` : `<div class="kpi${warn ? ' warn' : ''}"${key}>${inside}</div>`;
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
    `<li>${href ? `<a href="${esc(href)}">` : '<div class="attention-row">'}${icon(name, 18)}<span><b>${esc(title)}</b><small>${esc(note)}</small></span>${href ? '</a>' : '</div>'}</li>`).join('')}</ul></section>`;
}
function cards(tab, f, p, link) {
  const o = f.overview, b = f.buy, r = f.receive, s = f.stock, v = f.issue, a = f.accounts;
  const cover = { label: 'Days of Cover', icon: 'gauge', value: o.daysOfCover === null ? null : one(o.daysOfCover), unit: 'days', note: 'Closing stock ÷ avg daily issue', warn: o.daysOfCover !== null && o.daysOfCover < 5 };
  const closing = { label: 'Closing Stock', icon: 'warehouse', value: kl(o.closing), unit: LU(), worth: o.closingValue, note: 'All storage locations · as on ' + dayText(f.to) };
  const opening = { label: 'Diesel Opening', icon: 'warehouse', value: kl(o.opening), unit: LU(), worth: o.openingValue,
    note: 'All storage locations · at start of ' + dayText(f.from) + (o.openingBroughtIn ? ', with the opening stock entered' : '') };
  const shortage = { label: 'Shortage', icon: 'alert', value: o.shortage === null ? null : whole(o.shortage), unit: 'L', note: o.shortagePercent === null ? 'Against invoice qty' : two(o.shortagePercent) + '% of invoice qty',
    warn: o.shortagePercent > 0.3, type: 'E7', now: o.shortage, was: p.overview.shortage };
  const list = {
    overview: [opening, { label: 'Diesel Received', icon: 'droplets', value: kl(o.received), unit: LU(), worth: o.receivedValue, note: o.grns + ' GRNs posted', type: 'E7', now: o.received, was: p.overview.received },
      { label: 'Diesel Issued', icon: 'activity', value: kl(o.issued), unit: LU(), worth: o.issuedValue, note: whole(o.fuelEntries) + ' fuel entries', type: 'E11', now: o.issued, was: p.overview.issued },
      closing,
      shortage, cover],
    buy: [{ label: 'Indents Raised', icon: 'file', value: whole(b.indents), note: 'Requirements from sites', type: 'E1', now: b.indents, was: p.buy.indents },
      { label: 'Purchase Orders', icon: 'clipboard', value: whole(b.orders), note: f.poBySupplier.length + ' supplier' + (f.poBySupplier.length === 1 ? '' : 's') + ' used', type: 'E2', now: b.orders, was: p.buy.orders },
      { label: 'Ordered Qty', icon: 'droplets', value: kl(b.ordered), unit: LU(), note: 'Total quantity on POs', type: 'E2', now: b.ordered, was: p.buy.ordered },
      moneyCard(b.orderValue, { label: 'PO Value', icon: 'rupee', note: 'Total value of POs', type: 'E2', now: b.orderValue, was: p.buy.orderValue }),
      { label: 'Average Rate', icon: 'trend', value: b.averageRate === null ? null : '₹ ' + two(b.averageRate), unit: '/ L', note: 'Weighted by quantity' },
      { label: 'Payment Advices', icon: 'wallet', value: whole(b.payments), note: money(b.paid).join(' ') + ' posted', type: 'E3', now: b.payments, was: p.buy.payments }],
    receive: [{ label: 'GRNs Made', icon: 'package', value: whole(r.grns), note: 'One GRN per tanker', type: 'E7', now: r.grns, was: p.receive.grns },
      { label: 'Qty Received', icon: 'droplets', value: kl(r.received), unit: LU(), note: r.grns ? kl(r.received / r.grns) + ' ' + LU() + ' per GRN' : 'Net received quantity', type: 'E7', now: r.received, was: p.receive.received },
      { label: 'Invoice Qty', icon: 'file', value: kl(r.invoiced), unit: LU(), note: 'On supplier invoices', type: 'E7', now: r.invoiced, was: p.receive.invoiced },
      shortage, moneyCard(r.value, { label: 'Received Value', icon: 'rupee', note: 'Received quantity × rate', type: 'E7', now: r.value, was: p.receive.value })],
    stock: [closing, { ...cover, note: 'At the current issue rate' },
      { label: 'Site to Site Transfers', icon: 'truck', value: whole(s.siteTransfers), note: 'In selected period', type: 'E19', now: s.siteTransfers, was: p.stock.siteTransfers },
      { label: 'Internal Transfers', icon: 'repeat', value: whole(s.internalTransfers), note: 'Tank ↔ bowser movements', type: 'E20', now: s.internalTransfers, was: p.stock.internalTransfers }],
    issue: [{ label: 'Diesel Issued', icon: 'fuel', value: kl(v.issued), unit: LU(), note: 'To vehicles & equipment', type: 'E11', now: v.issued, was: p.issue.issued },
      { label: 'Fuel Entries', icon: 'list', value: whole(v.fuelEntries), note: 'Individual fillings', type: 'E11', now: v.fuelEntries, was: p.issue.fuelEntries },
      { label: 'Average Daily Issue', icon: 'calendar', value: kl(v.perDay), unit: LU(), note: 'Over ' + v.issueDays + ' day' + (v.issueDays > 1 ? 's' : '') },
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
let W = 720; const H = 292, LEFT = 52, BOTTOM = 50, TOP = 22;
const niceTop = value => { if (value <= 0) return 1; const step = 10 ** Math.floor(Math.log10(value)), n = value / step; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * step; };
const tick = value => Math.abs(value) >= 100 ? whole(value) : Number(value.toFixed(2)).toLocaleString('en-IN');
function frame(points, low, high, digits) {
  const plot = H - BOTTOM - TOP, y = value => TOP + plot - (value - low) / (high - low || 1) * plot;
  const grid = [0, .25, .5, .75, 1].map(part => { const value = low + (high - low) * part;
    return `<line class="chart-grid" x1="${LEFT}" x2="${W}" y1="${y(value).toFixed(1)}" y2="${y(value).toFixed(1)}"/><text class="chart-axis" x="${LEFT - 10}" y="${(y(value) + 4).toFixed(1)}" text-anchor="end">${digits ? two(value) : tick(value)}</text>`; }).join('');
  const slot = (W - LEFT - 8) / points.length, every = Math.ceil(points.length / (W > 500 ? 11 : 5)), x = index => LEFT + index * slot + slot / 2;
  // Dates read bold as dd-mm; the month and year are written once underneath, so the labels never run into each other.
  const dated = points.filter(point => /^\d{2}-\d{2}-\d{4}$/.test(point.label ?? '')), month = label => { const [, mm, yyyy] = label.split('-'); return new Date(yyyy + '-' + mm + '-01T00:00:00Z').toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }); };
  const span = dated.length ? [...new Set([month(dated[0].label), month(dated.at(-1).label)])].join(' – ') : '';
  const labels = points.map((point, index) => index % every && index !== points.length - 1 ? '' : `<text class="chart-axis chart-date" x="${x(index).toFixed(1)}" y="${H - BOTTOM + 18}" text-anchor="middle">${esc(String(point.label ?? '').replace(/^(\d{2}-\d{2})-\d{4}$/, '$1'))}</text>`).join('')
    + (span ? `<text class="chart-axis chart-span" x="${LEFT}" y="${H - 6}">${esc(span)}</text>` : '');
  return { y, x, slot, grid, labels, every };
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
// Site shades for bars stacked by site (shade-0 … shade-7 in workspace.css), darkest first.
const shades = [0, 1, 2, 3, 4, 5, 6, 7];
// Labels above bars and points: each figure that is not zero. Where two would run into each other the bigger one is
// labelled; the hover box still gives both.
const valueLabels = (items, slot, kind = '') => {
  const gap = slot < 30 ? 1 : 0, taken = new Set();
  return items.filter(([, , , value]) => value).toSorted((a, b) => b[3] - a[3]).filter(([index]) => {
    for (let near = index - gap; near <= index + gap; near++) if (taken.has(near)) return false;
    taken.add(index); return true;
  }).map(([, px, py, value]) => `<text class="chart-value${kind}" x="${px.toFixed(1)}" y="${(py - 6).toFixed(1)}" text-anchor="middle">${esc(tick(value))}</text>`).join('');
};
// stack: { field } stacks each bar by site from point.sites[field] when the points hold more than one site.
// open: the entry type a bar opens, for that point's dates.
function barChart(points, [key, name, unit], line, { stack, open, scale = 1 } = {}) {
  const values = points.flatMap(point => [point[key] ?? 0, line ? point[line[0]] ?? 0 : 0]);
  if (!values.some(Boolean)) return empty;
  const high = niceTop(Math.max(...values)), { y, x, slot, grid, labels } = frame(points, 0, high);
  const bar = Math.max(2, Math.min(18, slot * .62));
  const siteNames = stack ? [...new Set(points.flatMap(point => (point.sites ?? []).filter(row => row[stack] > 0).map(row => row.name)))] : [];
  const stacked = siteNames.length > 1, shade = site => 'shade-' + (siteNames.indexOf(site) % shades.length);
  const bars = points.map((point, index) => { const value = point[key] ?? 0, left = (x(index) - bar / 2).toFixed(1);
    // A day with nothing shows a faint mark, so the eye goes to the days with activity.
    if (!value) return `<rect class="chart-bar empty" x="${left}" y="${(y(0) - 2).toFixed(1)}" width="${bar.toFixed(1)}" height="2" rx="1"/>`;
    let shape;
    if (stacked) { let base = 0; shape = siteNames.map(site => { const part = (point.sites.find(row => row.name === site)?.[stack] ?? 0) / scale; if (!part) return '';
      const top = y(base + part), rect = `<rect class="chart-bar ${shade(site)}" x="${left}" y="${top.toFixed(1)}" width="${bar.toFixed(1)}" height="${(y(base) - top).toFixed(1)}"/>`; base += part; return rect; }).join(''); }
    else shape = `<rect class="chart-bar series-0" x="${left}" y="${y(value).toFixed(1)}" width="${bar.toFixed(1)}" height="${(y(0) - y(value)).toFixed(1)}" rx="3"/>`;
    const href = open && opener && point.from ? opener(open, point.from, point.to) : null;
    return href ? `<a href="${esc(href)}" aria-label="${esc(point.label + ': open the records')}">${shape}</a>` : shape; }).join('');
  const over = line ? `<path class="chart-line accent" d="${smooth(points.map((point, index) => [x(index), y(point[line[0]] ?? 0)]))}"/>` : '';
  const numbers = valueLabels(points.map((point, index) => [index, x(index), y(point[key] ?? 0), point[key] ?? 0]), slot)
    + (line ? valueLabels(points.map((point, index) => [index, x(index), y(point[line[0]] ?? 0), (point[key] ?? 0) ? 0 : point[line[0]] ?? 0]), slot, ' accent') : '');
  const tips = points.map((point, index) => ({ x: +x(index).toFixed(1), y: line ? +y(point[line[0]] ?? 0).toFixed(1) : null, l: point.label,
    v: [[name, tick(point[key] ?? 0) + ' ' + unit, 'series-0'], ...(stacked ? (point.sites ?? []).filter(row => row[stack] > 0).map(row => ['· ' + row.name, tick(row[stack] / scale) + ' ' + unit, 'series-0']) : []),
      ...(line ? [[line[1], tick(point[line[0]] ?? 0) + ' ' + unit, 'accent']] : [])] }));
  const keys = [...(line ? [[line[1], 'accent']] : []), ...(stacked ? [] : line ? [[name, 'series-0']] : [])];
  const siteKey = stacked ? siteNames.map(site => `<span class="site ${shade(site)}">${esc(site)}</span>`).join('') : '';
  return `<svg class="chart${open ? ' opens' : ''}"${hover(tips, TOP)} viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(name + (line ? ' and ' + line[1] : ''))}">${grid}${bars}${over}${numbers}${labels}${marks}</svg>${keys.length || siteKey ? legend(keys).replace('</p>', siteKey + '</p>') : ''}`;
}
function lineChart(points, [key, name, unit], digits = 0) {
  const values = points.map(point => point[key]).filter(value => typeof value === 'number');
  if (!values.length || !values.some(Boolean)) return empty;
  let low = Math.min(...values), high = Math.max(...values);
  if (high === low) { high += Math.max(1, high * .02); low = Math.max(0, low - Math.max(1, low * .02)); }
  const pad = (high - low) * .12; low = Math.max(0, low - pad); high += pad;
  const { y, x, grid, labels, every } = frame(points, low, high, digits);
  const dots = points.map((point, index) => typeof point[key] === 'number' ? [x(index), y(point[key]), point, index] : null).filter(Boolean);
  // A figure above the line at each labelled date and at the end.
  const numbers = dots.filter(([, , , index]) => index % every === 0 || index === points.length - 1).map(([px, py, point]) =>
    `<text class="chart-value" x="${px.toFixed(1)}" y="${(py - 8).toFixed(1)}" text-anchor="middle">${esc(digits ? two(point[key]) : tick(point[key]))}</text>`).join('');
  const area = dots.length > 1 ? `<path class="chart-area" d="${smooth(dots)} L${dots.at(-1)[0].toFixed(1)},${y(low).toFixed(1)} L${dots[0][0].toFixed(1)},${y(low).toFixed(1)} Z"/>` : '';
  const tips = dots.map(([px, py, point]) => ({ x: +px.toFixed(1), y: +py.toFixed(1), l: point.label, v: [[name, (digits ? two(point[key]) : tick(point[key])) + ' ' + unit, 'series-0']] }));
  return `<svg class="chart"${hover(tips, TOP)} viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(name)}">${grid}${area}<path class="chart-line series-0" d="${smooth(dots)}"/>${numbers}${labels}${marks}</svg>`;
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
    return `<li><b>${esc(row.name)}</b><progress max="100" value="${share}">${share}%</progress><span><strong>${kl(row.litres)}</strong> ${LU()} · all storage locations</span><em>${share}%</em></li>`; }).join('')}</ul>`;
}

// A recent-records table: number (opens the record), then the columns that matter for that kind of record.
function recentTable(rows, columns) {
  if (!rows.length) return '<p class="chart-empty">No records in this period</p>';
  return `<div class="scroll"><table class="dash-table"><thead><tr><th>Number</th>${columns.map(([name, , right]) => `<th${right ? ' class="number"' : ''}>${esc(name)}</th>`).join('')}<th>Status</th></tr></thead><tbody>${rows.map(row =>
    `<tr><td>${mayOpen(row) ? `<a class="record-link" href="/entries/record/${esc(row.id)}">${esc(formatIndentNumber(row.number ?? '') || 'Draft')}</a>` : esc(formatIndentNumber(row.number ?? '') || 'Draft')}</td>${columns.map(([, pick, right]) => `<td${right ? ' class="number"' : ''}>${esc(pick(row) ?? '—')}</td>`).join('')}
      <td><span class="status-pill ${statusTone(row.status)}">${esc(row.status)}</span></td></tr>`).join('')}</tbody></table></div>`;
}
const narrow = draw => { W = 380; try { return draw(); } finally { W = 720; } };
const panel = (title, note, body, wide = '') => `<section class="dash-card${wide}" data-dash-item="${esc(title)}"><header><h2>${esc(title)}</h2><p class="dash-note">${esc(note)}</p></header>${body}</section>`;
const amount = value => typeof value === 'number' ? whole(value) : '—';

function charts(tab, f, range, siteNameOf) {
  const per = f.per, asOn = 'As on ' + dayText(range.to);
  const d = litDiv(), m = moneyDiv();
  const trendKl = f.trend.map(point => ({ ...point, received: point.received / d, issued: point.issued / d, ordered: point.ordered / d, closing: point.closing === null ? null : point.closing / d, valueLakh: point.purchaseValue / m }));
  const siteCol = ['Site', row => siteNameOf(row.site)], dayCol = ['Date', row => dayText(row.day)], supplierCol = ['Supplier', row => row.result?.supplier ?? row.data?.supplier ?? row.data?.party];
  const stockBySite = stockSites(f.stockBySite);
  return {
    overview: () => panel('Diesel Received vs Issued', LU() + ', ' + per + ' · click a bar for its GRNs', barChart(trendKl, ['received', 'Received', LU()], ['issued', 'Issued'], { stack: 'received', open: 'E7', scale: d }), ' span-2')
      + panel('Closing Stock by Site', asOn + ' · total of all storage locations', stockBySite)
      + panel('Average Purchase Rate', '₹ per litre, ' + per, lineChart(f.trend, ['purchaseRate', 'Avg rate', '₹/L'], 2), ' span-2')
      + panel('Purchase Value', moneyName() + ', ' + per, narrow(() => barChart(trendKl, ['valueLakh', 'Value', moneyUnit()], null, { stack: 'value', open: 'E7', scale: m }))),
    buy: () => panel('Ordered Quantity', LU() + ', ' + per, barChart(trendKl, ['ordered', 'Ordered', LU()], null, { open: 'E2' }), ' span-2')
      + panel('PO Qty and Value by Supplier', moneyName() + ' · ' + LU() + ' ordered', hbarChart(f.poBySupplier, row => row.value, row => lakh(row.value) + ' · ' + kl(row.litres) + ' ' + LU()))
      + panel('Average Rate by Supplier', '₹ per litre', hbarChart(f.poBySupplier.filter(row => row.rate !== null), row => row.rate, row => two(row.rate) + ' ₹/L'))
      + panel('Average Purchase Rate Trend', '₹ per litre, ' + per, lineChart(f.trend, ['orderRate', 'Avg rate', '₹/L'], 2), ' span-2')
      + panel('Recent PO Records', 'Latest 7 in selected period', recentTable(f.recent('E2'), [siteCol, dayCol, supplierCol,
        ['Qty (L)', row => amount(row.result?.litres), true], ['Value (₹)', row => amount(row.result?.value), true]]), ' span-3'),
    receive: () => panel('Diesel Received', LU() + ', ' + per, barChart(trendKl, ['received', 'Received', LU()], null, { stack: 'received', open: 'E7', scale: d }), ' span-2')
      + panel('Shortage % by Supplier', 'Shortage ÷ invoice quantity', hbarChart(f.shortageBySupplier, row => row.percent, row => two(row.percent) + '%'))
      + panel('GRNs Made by Site', 'Count', hbarChart(f.grnsBySite, row => row.count, row => whole(row.count)))
      + panel('Recent GRNs', 'Latest 7 in selected period', recentTable(f.recent('E7'), [siteCol, dayCol, supplierCol,
        ['Received (L)', row => amount(row.result?.accepted), true], ['Shortage (L)', row => amount(row.result?.shortage), true], ['Value (₹)', row => amount(row.result?.value), true]]), ' span-2'),
    stock: () => panel('Closing Stock by Site', asOn + ' · total of all storage locations', stockBySite)
      + panel('Closing Stock Trend', 'KL, end of each ' + (per === 'daily' ? 'day' : per === 'weekly' ? 'week' : 'month'), lineChart(trendKl, ['closing', 'Closing stock', LU()]), ' span-2')
      + panel('Recent Transfers', 'Site to site and internal · latest 7', recentTable(f.recent('E19', 'E20', 'E12', 'E10A', 'E10B'), [
        ['Transfer', row => row.type === 'E19' || row.type === 'E12' ? 'Site to site' : 'Internal'], dayCol,
        ['From → To', row => row.type === 'E19' ? row.data?.toSite + ' → ' + row.data?.fromSite : row.type === 'E20' ? row.data?.place + ' · ' + row.data?.fromStorage : byId[row.type]?.name],
        ['Qty (L)', row => amount(row.type === 'E19' ? row.result?.dispatch?.qty ?? row.data?.litres : row.result?.litres ?? row.data?.litres), true]]), ' span-3'),
    issue: () => panel('Issue by Equipment Type', LU(), hbarChart(f.issueByType, row => row.litres, row => kl(row.litres) + ' ' + LU()))
      + panel('Issue by Shift', LU(), narrow(() => barChart(f.issueByShift.map(row => ({ label: row.name, issued: row.litres / d })), ['issued', 'Issued', LU()])))
      + panel('Diesel Issue Trend', LU() + ', ' + per, narrow(() => lineChart(trendKl, ['issued', 'Issued', LU()])))
      + (f.secondFills.length ? panel('Second Fillings in a Shift', 'Same vehicle filled again in one shift · for the in-charge to review', recentTable(f.secondFills.slice(0, 10), [siteCol, dayCol, ['Shift', row => row.data?.shift],
        ['Vehicle', row => row.data?.vehicle], ['Litres', row => amount(row.result?.litres ?? row.data?.litres), true], ['Earlier filling', row => row.result.secondFill.earlier + ' · ' + amount(row.result.secondFill.earlierLitres) + ' L'],
        ['Reason', row => row.result.secondFill.reason]]), ' span-3 exception') : '')
      + panel('Recent Fuel Issue Records', 'Latest 7 in selected period', recentTable(f.recent('E11'), [siteCol, dayCol, ['Shift', row => row.data?.shift],
        ['Vehicle', row => row.data?.vehicle], ['Storage', row => row.data?.storage], ['Litres', row => amount(row.result?.litres ?? row.data?.litres), true]]), ' span-3'),
    accounts: () => panel('Pending Bills by Site', moneyName() + ' not yet billed', hbarChart(f.pendingBySite, row => row.value, row => lakh(row.value) + ' · ' + row.count))
      + panel('Bill Value by Supplier', moneyName() + ' booked in period', hbarChart(f.billBySupplier, row => row.value, row => lakh(row.value)), ' span-2')
      + panel('Recent Purchase Bills', 'Latest 7 in selected period', recentTable(f.recent('E8'), [siteCol, dayCol, supplierCol, ['Bill No.', row => row.data?.bill],
        ['Amount (₹)', row => amount(row.result?.pbAmount ?? row.result?.payable), true]]), ' span-3'),
  }[tab]();
}

// Every role sees the same figures, for the sites it works in. mayOpenType and mayOpenEntry say which registers and records
// this person may open: a figure or number that leads to any other is shown without a link.
// sites: [[value, name]] this person may look at. rows hold the chosen sites' entries; movements the chosen sites' stock book.
export function dashboardPage(actor, rows, query, options) {
  const chosen = { money: ['rs', 'lakh', 'cr'].includes(query.money) ? query.money : 'auto', litres: query.lit === 'l' ? 'l' : 'kl' };
  const saved = units, savedOpener = opener, savedMayOpen = mayOpen;
  units = chosen; mayOpen = options.mayOpenEntry ?? (() => true);
  try { return drawDashboard(actor, rows, query, options, chosen); } finally { units = saved; opener = savedOpener; mayOpen = savedMayOpen; }
}
function drawDashboard(actor, rows, query, { sites, site, today, movements = [], names: keyNames = [], vehicleType, mayOpenType = () => true }, chosen) {
  const range = period(query, today), tab = tabs.some(([id]) => id === query.tab) ? query.tab : query.tab === 'vehicle' ? 'issue' : 'overview';
  const all = !site || site === 'all', names = new Map([...keyNames, ...sites]), siteNameOf = value => names.get(value) ?? value;
  const ticked = all ? [] : String(site).split(','), shownSites = all ? 'All sites' : ticked.length > 2 ? ticked.length + ' sites' : ticked.map(siteNameOf).join(', ');
  const figures = { ...dashboardFigures(rows, range, { movements, siteName: siteNameOf, vehicleType }), from: range.from, to: range.to };
  const before = dashboardFigures(rows, previousPeriod(range), { movements, siteName: siteNameOf, vehicleType });
  // A card opens that entry's register for the same dates and the same site or sites the Dashboard is showing.
  const register = (type, from = range.from, to = range.to) => !mayOpenType(type) ? null : '/entries/type/' + type + '?' + new URLSearchParams({ from, to, ...(site === actor.site ? {} : { sites: site || 'all' }) });
  opener = register;
  // Every link keeps the period, sites, units and grouping chosen.
  const kept = { ...(chosen.money !== 'auto' ? { money: chosen.money } : {}), ...(chosen.litres === 'l' ? { lit: 'l' } : {}), ...(range.group ? { group: range.group } : {}) };
  const link = change => '/entries/dashboard?' + new URLSearchParams(Object.fromEntries(Object.entries({ tab, site, ...(range.preset ? { preset: range.preset } : { from: range.from, to: range.to }), ...kept, ...change }).filter(([, value]) => value !== '')));
  const per = figures.per, segment = (label, items) => `<span class="dash-seg" role="group" aria-label="${esc(label)}"><span>${esc(label)}</span>${items.map(([text, href, on]) => `<a href="${esc(href)}"${on ? ' aria-current="true"' : ''}>${esc(text)}</a>`).join('')}</span>`;
  const controls = `<div class="dash-units"><button type="button" class="dash-customise" data-dash-customise aria-pressed="false" title="Move or remove the cards on this page; your layout is kept on this computer">${icon('swap', 14)}Customise</button>${segment('Money', [['₹', link({ money: 'rs' }), chosen.money === 'rs'], ['Lakh', link({ money: 'lakh' }), chosen.money === 'lakh' || chosen.money === 'auto'], ['Crore', link({ money: 'cr' }), chosen.money === 'cr']])}
    ${segment('Litres', [['L', link({ lit: 'l' }), chosen.litres === 'l'], ['KL', link({ lit: '' }), chosen.litres === 'kl']])}</div>`;
  const heading = `<div class="ws-heading dash-head"><h1>Diesel Dashboard</h1><p>${esc(dayText(range.from))} to ${esc(dayText(range.to))} · ${esc(shownSites)}</p></div>`;
  const body = `<form class="dash-filter" method="get" action="/entries/dashboard" data-dash-filter><input type="hidden" name="tab" value="${esc(tab)}">
      <div class="dash-presets" role="group" aria-label="Period">${presets(today).map(preset => `<a href="${esc(link({ preset: preset.id, from: '', to: '' }))}"${preset.id === range.preset ? ' aria-current="true"' : ''}>${esc(preset.label)}</a>`).join('')}</div>
      <span class="dash-range">${icon('calendar', 15)}<input type="date" name="from" value="${esc(range.from)}" max="${esc(today)}" aria-label="From date"><span>to</span><input type="date" name="to" value="${esc(range.to)}" max="${esc(today)}" aria-label="To date"></span>
      <label class="dash-site">${icon('pin', 15)}<span>Site</span><select name="site" multiple data-ticks="All sites" aria-label="Sites">${sites.map(([value, name]) => option(value, name, ticked.includes(value))).join('')}</select></label>
      ${Object.entries(kept).map(([name, value]) => `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`).join('')}<button class="primary dash-show">Show</button></form>${controls}
    <div class="dash-custom-bar" data-dash-custom-bar hidden><span class="dash-hidden" data-dash-hidden></span><button type="button" class="secondary" data-dash-reset>Reset layout</button><button type="button" class="primary" data-dash-done>Done</button></div>
    <nav class="dash-tabs" aria-label="Dashboard sections">${tabs.map(([id, label, icon]) => `<a href="${esc(link({ tab: id }))}"${id === tab ? ' aria-current="page"' : ''}>${icons[icon]}<span>${esc(label)}</span></a>`).join('')}</nav>
    ${tab === 'overview' ? attention(figures, register, id => link({ tab: id })) : ''}${cards(tab, figures, before, register)}
    <div class="dash-grid">${charts(tab, figures, range, siteNameOf)}</div>`;
  return page('Diesel Dashboard', actor, 'dashboard', '/entries/dashboard', body, heading);
}
