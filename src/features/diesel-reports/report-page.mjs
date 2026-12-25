// The page of any report: filters, summary cards, one table with its totals, Excel and print. Blank until Show report.
import { esc, page } from '../entries/entry-shell.mjs';
import { reportAreas, reportPath } from './report-catalog.mjs';
import { shiftDay, sum } from './report-sources.mjs';

const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && !Number.isNaN(Date.parse(value));
const dmy = value => isDay(value) ? value.split('-').reverse().join('-') : String(value ?? '');
const places = { n: 0, n1: 1, n2: 2, n5: 5 };
export const lineLimit = 2000;
const figure = (value, type) => Number(value).toLocaleString('en-IN', type === 'n' ? { maximumFractionDigits: 2 } : { minimumFractionDigits: places[type], maximumFractionDigits: places[type] });
export const isNumber = column => Object.hasOwn(places, column.type ?? '');

// The dates a report opens with: today, this month, this quarter or this financial year, up to today.
export function firstDay(range, today) {
  const [year, month] = today.split('-').map(Number), pad = value => String(value).padStart(2, '0');
  if (range === 'month') return today.slice(0, 8) + '01';
  if (range === 'quarter') return year + '-' + pad(Math.floor((month - 1) / 3) * 3 + 1) + '-01';
  if (range === 'year') return (month < 4 ? year - 1 : year) + '-04-01';
  return today;
}

export function reportFilters(report, query, today) {
  const asOn = report.range === 'asOn', typed = key => isDay(query[key]) ? query[key] : '';
  const f = { from: asOn ? '' : typed('from') || firstDay(report.range, today), to: typed('to') || today, flagged: query.flagged === '1' };
  if (f.from && f.from > f.to) [f.from, f.to] = [f.to, f.from];
  for (const key of report.filters) f[key] = typeof query[key] === 'string' ? query[key].trim().slice(0, 200) : '';
  return f;
}
export const pickRows = (report, rows, f) => rows.filter(row => report.filters.every(key => !f[key] || String(row[key] ?? '') === f[key]) && (!f.flagged || Boolean(row.note)));

export function dieselReportPage(actor, report, source, query = {}) {
  const f = reportFilters(report, query, source.today), all = report.build(source, f), shown = query.show === '1', rows = shown ? pickRows(report, all, f) : [];
  const path = reportPath(report.id), columns = report.columns, asOn = report.range === 'asOn', labelOf = key => columns.find(column => column.key === key)?.label ?? key;
  const option = (value, label, chosen) => `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(label)}</option>`;
  const select = key => { const values = [...new Set([...all.map(row => String(row[key] ?? '')), f[key]].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    return `<label><span>${esc(labelOf(key))}</span><select name="${key}" data-smart data-smart-placeholder="Type to search">${option('', 'All', f[key])}${values.map(value => option(value, value, f[key])).join('')}</select></label>`; };
  const cell = (row, column) => {
    const value = row[column.key];
    if (value === null || value === undefined || value === '') return column.flag ? '' : '—';
    if (isNumber(column)) return figure(value, column.type);
    if (column.type === 'date') return esc(dmy(value));
    if (column.type === 'doc') return row[column.id] ? `<a href="/entries/record/${esc(row[column.id])}">${esc(value)}</a>` : esc(value);
    return esc(value);
  };
  const cls = (column, row) => [isNumber(column) ? 'r' : '', column.flag && row?.note ? 'dr-flag' : '', isNumber(column) && row && Number(row[column.key]) < 0 ? 'neg' : '', column.edge ? 'dr-edge' : ''].filter(Boolean).join(' ');
  // Columns under a shared heading (Morning, Evening, Full day) get a second heading row.
  const groups = []; for (const column of columns) { const last = groups.at(-1); if (column.group && last?.name === column.group) last.list.push(column); else groups.push({ name: column.group ?? '', list: [column] }); }
  for (const item of groups) if (item.name) item.list[0].edge = true;
  const grouped = groups.some(item => item.name), th = column => `<th class="${cls(column)}" data-sort="${esc(column.key)}"${grouped && !column.group ? ' rowspan="2"' : ''} tabindex="0">${esc(column.label)}</th>`;
  const head = grouped ? `<tr>${groups.map(item => item.name ? `<th class="dr-group dr-edge" colspan="${item.list.length}">${esc(item.name)}</th>` : item.list.map(th).join('')).join('')}</tr><tr>${columns.filter(column => column.group).map(th).join('')}</tr>` : `<tr>${columns.map(th).join('')}</tr>`;
  const counted = rows.filter(row => !row.total), firstTotal = columns.findIndex(column => report.totals.includes(column.key));
  const foot = counted.length && firstTotal > 0 ? `<tfoot><tr><th colspan="${firstTotal}" class="r">Total</th>${columns.slice(firstTotal).map(column => `<th class="${cls(column)}">${report.totals.includes(column.key) ? figure(sum(counted, column.key), column.type) : ''}</th>`).join('')}</tr></tfoot>` : '';
  const card = ([label, value, unit]) => `<div class="dr-card"><small>${esc(label)}</small><b>${unit === '₹' ? '₹ ' : ''}${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}${unit && unit !== '₹' ? ' ' + unit : ''}</b></div>`;
  const chosen = [asOn ? 'As on ' + dmy(f.to) : dmy(f.from) + ' to ' + dmy(f.to), ...report.filters.filter(key => f[key]).map(key => labelOf(key) + ': ' + f[key]), ...(f.flagged ? ['Only lines to check'] : [])];
  const quick = asOn ? [] : [['Today', source.today, source.today], ['Yesterday', shiftDay(source.today, -1), shiftDay(source.today, -1)], ['Last 7 days', shiftDay(source.today, -6), source.today], ['This month', firstDay('month', source.today), source.today], ['This FY', firstDay('year', source.today), source.today]];
  const area = reportAreas[report.area][0], flags = columns.some(column => column.flag);
  const heading = `<header class="smd-head"><div><p class="smd-eyebrow">Reports · ${esc(area)}</p><h1>${esc(report.name)}</h1><p class="smd-sub">${esc(report.about)}</p></div>
    <div class="dr-tools"><button type="button" class="smd-btn" data-dr-print${rows.length ? '' : ' disabled'}>Print / PDF</button><button type="button" class="smd-btn smd-primary" data-dr-excel${rows.length ? '' : ' disabled'}>Download Excel</button></div></header>`;
  const data = { title: report.name, chosen, columns: columns.map(({ key, label, type, group }) => ({ key, label, type, group })), totals: report.totals, rows };
  return page(report.name, actor, 'diesel-report', path, `<div class="smd dr" id="diesel-report">
<script type="application/json" id="dr-data">${json(data)}</script>
<form class="smd-panel smd-filters" method="get" action="${path}"><h2>Filters</h2><div class="smd-grid dr-grid">
  ${asOn ? '' : `<label><span>From date</span><input type="date" name="from" value="${esc(f.from)}" max="${esc(source.today)}"></label>`}<label><span>${asOn ? 'As on date' : 'To date'}</span><input type="date" name="to" value="${esc(f.to)}" max="${esc(source.today)}"></label>
  ${report.filters.map(select).join('')}${flags ? `<label class="dr-check"><input type="checkbox" name="flagged" value="1"${f.flagged ? ' checked' : ''}><span>Only lines to check</span></label>` : ''}
  <div class="smd-actions"><button type="submit" class="smd-btn smd-primary" name="show" value="1">Show report</button><a class="smd-btn" href="${path}">Clear filters</a></div></div>
  ${quick.length ? `<p class="dr-quick">${quick.map(([label, from, to]) => `<button type="button" data-from="${from}" data-to="${to}">${label}</button>`).join('')}</p>` : ''}</form>
${shown ? `<p class="dr-chosen">${chosen.map(esc).join(' · ')}</p><div class="dr-cards">${report.cards(rows).map(card).join('')}</div>
<section class="smd-panel"><div class="smd-panel-head"><h2>${counted.length.toLocaleString('en-IN')} line${counted.length === 1 ? '' : 's'}</h2><input type="search" id="dr-search" placeholder="Search in this report" aria-label="Search in this report"></div>
  <div class="smd-wrap"><table class="smd-table dr-table"><thead>${head}</thead><tbody>${rows.slice(0, lineLimit).map((row, at) => `<tr data-at="${at}"${row.total ? ' class="dr-total"' : ''}>${columns.map(column => { const name = cls(column, row); return `<td${name ? ` class="${name}"` : ''}>${cell(row, column)}</td>`; }).join('')}</tr>`).join('') || `<tr><td colspan="${columns.length}" class="smd-empty">Nothing is recorded for these filters.</td></tr>`}</tbody>${foot}</table></div>
  ${rows.length > lineLimit ? `<p class="dr-note"><b>The first ${lineLimit.toLocaleString('en-IN')} lines are shown.</b> The totals and the Excel file have all ${rows.length.toLocaleString('en-IN')}.</p>` : ''}${report.note ? `<p class="dr-note">${esc(report.note)}</p>` : ''}</section>`
  : '<section class="smd-panel"><p class="smd-empty">Choose the filters and press Show report.</p></section>'}</div>`, heading, report.name);
}
