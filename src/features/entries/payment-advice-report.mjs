// Payment Advice Report: every payment advice by status — open, waiting for approval, waiting for Treasury, released (paid)
// and returned — with its amounts, TDS, payment details, who made, approved and paid it, and how long it has waited.
import { narrowBy, multiSelect, picks, picked } from '../diesel-reports/report-choices.mjs';
import { page } from './entry-shell.mjs';
import { istDateTime } from '../date-format/date-format.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { locationName } from './site-locations.mjs';
import { accountVendor } from './account-vendors.mjs';

export const paymentAdviceReportPath = '/entries/payment-advice-report';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
// The statuses the report counts, in the order the work goes, and how each is shown.
export const adviceStatuses = [['Draft', 'Draft (open)'], ['Awaiting approval', 'Awaiting approval'], ['Awaiting Treasury', 'Awaiting Treasury'], ['Posted', 'Released (paid)'], ['Returned', 'Returned'], ['Awaiting payment', 'Awaiting payment']];
const statusLabel = Object.fromEntries(adviceStatuses);
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const todayIso = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 864e5));

// One line per payment advice. An advice not yet paid counts the days since its date.
export function adviceRows(docs, today = todayIso()) {
  const byId = new Map(docs.map(doc => [doc.id, doc]));
  return docs.filter(doc => doc.type === 'E3' && statusLabel[doc.status]).map(doc => {
    const d = doc.data ?? {}, r = doc.result ?? {};
    const amount = money(r.amount ?? d.amount), tds = money(r.tds ?? d.tds ?? 0), net = money(r.net ?? amount - tds);
    const po = byId.get(d.po), party = String(r.supplier ?? d.party ?? po?.data?.supplier ?? '').trim();
    const bills = (Array.isArray(d.references) ? d.references : []).filter(row => row?.kind === 'Bill' && row.reference).map(row => formatIndentNumber(row.reference));
    const paid = doc.status === 'Posted';
    return { id: doc.id, no: formatIndentNumber(doc.number) || '(not numbered)', date: doc.day ?? '', site: locationName(doc.site) || doc.site || '', party,
      gstin: accountVendor(party)?.gstin ?? '', po: po ? formatIndentNumber(po.number) : '', poId: po?.id ?? '', bill: bills.join(', '),
      amount, tdsRate: number(r.tdsRate ?? d.tdsPercent), tds, net, mode: r.paymentMode ?? d.mode ?? '', bank: r.paymentBank ?? d.bank ?? '',
      utr: r.utr ?? '', paidOn: r.paymentDate ?? '', voucher: r.paymentVoucher?.number ? formatIndentNumber(r.paymentVoucher.number) : '', voucherId: r.paymentVoucher?.id ?? '',
      status: doc.status, statusLabel: statusLabel[doc.status], days: paid || doc.status === 'Draft' ? null : daysBetween(doc.day, today),
      maker: doc.createdBy ?? doc.maker ?? '', approver: [r.paymentApprovedBy, r.treasuryApprovedBy && 'Treasury: ' + r.treasuryApprovedBy].filter(Boolean).join(' · '), payer: r.confirmedBy ?? '', narration: d.narration ?? '',
      missing: paid && (!r.utr || !r.paymentVoucher?.number) };
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.no).localeCompare(String(a.no)));
}

const has = (text, part) => String(text ?? '').toLowerCase().includes(String(part).toLowerCase());
export function adviceFilter(rows, f = {}, { ignoreStatus = false } = {}) {
  const min = f.min === '' || f.min === undefined ? -Infinity : Number(f.min), max = f.max === '' || f.max === undefined ? Infinity : Number(f.max);
  return rows.filter(row => picked(f.company, row.site) && picked(f.party, row.party) && (ignoreStatus || picked(f.status, row.status))
    && picked(f.mode, row.mode) && picked(f.bank, row.bank) && (!f.from || row.date >= f.from) && (!f.to || row.date <= f.to)
    && (!f.ref || has(row.po + ' ' + row.bill, f.ref)) && row.amount >= min && row.amount <= max && (!f.user || has(row.maker + ' ' + row.approver + ' ' + row.payer, f.user)));
}

const dmy = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('-') : (iso || '—');
const figure = value => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = value => '₹ ' + (Math.abs(value) >= 1e7 ? (value / 1e7).toFixed(2) + ' cr' : (value / 1e5).toFixed(2) + ' L');
const link = (id, text) => text ? (id ? `<a href="/entries/record/${esc(id)}">${esc(text)}</a>` : esc(text)) : '—';

// Deleted payment advices, for administrators and the people who see every report.
const deletedList = deleted => `<section class="smd-panel" id="par-deleted"><div class="smd-panel-head"><h2>Deleted payment advices · ${deleted.length}</h2></div>
  ${deleted.length ? `<div class="smd-wrap"><table class="smd-table"><thead><tr><th>Advice No.</th><th>Advice date</th><th>Site</th><th>Party</th><th class="r">Amount (₹)</th><th>Status when deleted</th><th>Made by</th><th>Deleted by</th><th>Deleted on</th></tr></thead><tbody>${deleted.map(({ doc, deletedBy, at }) => { const r = doc.result ?? {}, d = doc.data ?? {};
    return `<tr><td>${esc(doc.number ? formatIndentNumber(doc.number) : 'Draft')}</td><td>${esc(dmy(doc.day))}</td><td>${esc(d.location ?? doc.site ?? '—')}</td><td>${esc(r.supplier ?? d.party ?? '—')}</td><td class="r">${figure(r.amount ?? d.amount ?? 0)}</td><td>${esc(statusLabel[doc.status] ?? doc.status)}</td><td>${esc(doc.createdBy ?? '—')}</td><td>${esc(deletedBy)}</td><td>${esc(istDateTime(at))}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="smd-sub">No payment advice has been deleted since 30-12-2026, when this record began.</p>'}</section>`;

export function paymentAdviceReportPage(actor, all, query = {}, { deleted = null } = {}) {
  const keys = ['company', 'party', 'status', 'mode', 'bank', 'from', 'to', 'ref', 'min', 'max', 'user'];
  const f = Object.fromEntries(keys.map(key => [key, ['company', 'party', 'status', 'mode', 'bank'].includes(key) ? picks(query[key]) : String(query[key] ?? '').trim()]));
  const shown = String(query.show ?? '') === '1';
  const base = adviceFilter(all, f, { ignoreStatus: true }), rows = shown ? adviceFilter(all, f) : [];
  const rowsOfAll = all;
  const distinct = key => [...new Set(all.map(row => row[key]).filter(Boolean))].sort();
  const select = (name, label, all, list, labels = {}) => `<label><span>${label}</span>${multiSelect(name, list.map(value => [value, labels[value] ?? value]), f[name], { placeholder: all + ' · type to search', narrow: ['party', 'mode', 'bank'].includes(name) ? narrowBy('company', rowsOfAll, name, 'site') : undefined })}</label>`;
  const params = status => '?' + new URLSearchParams(Object.entries({ ...f, status, show: '1' }).flatMap(([k, v]) => [v].flat().filter(Boolean).map(one => [k, one]))).toString();
  const card = (status, label) => { const list = status ? base.filter(row => row.status === status) : base;
    return `<a class="par-card${shown && (status ? f.status.length === 1 && f.status[0] === status : !f.status.length) ? ' on' : ''}" href="${paymentAdviceReportPath}${params(status)}"><small>${esc(label)}</small><b>${list.length}</b><span>${short(list.reduce((s, row) => s + row.amount, 0))}</span></a>`; };
  const unpaid = base.filter(row => row.days !== null), bucket = (a, b) => unpaid.filter(row => row.days >= a && row.days <= b);
  const age = (title, list, tone) => `<div class="par-age"><small>${title}</small><b class="${tone}">${list.length} advice${list.length === 1 ? '' : 's'}</b><span>${short(list.reduce((s, row) => s + row.amount, 0))}</span></div>`;
  const sum = key => rows.reduce((s, row) => s + row[key], 0);
  const heading = `<header class="smd-head"><div><p class="smd-eyebrow">Reports · Accounts</p><h1>Payment Advice Report</h1>
    <p class="smd-sub">Every payment advice by status: open, waiting for approval, waiting for Treasury, released and returned.</p></div>
    <button type="button" class="smd-btn smd-primary" id="par-excel"${rows.length ? '' : ' disabled'}>Download Excel</button></header>`;
  const line = row => `<tr data-party="${esc(row.party)}"><td>${link(row.id, row.no)}</td><td>${esc(dmy(row.date))}</td><td>${esc(row.site)}</td><td>${esc(row.party || '—')}</td><td>${esc(row.gstin || '—')}</td>
    <td>${link(row.poId, row.po)}</td><td>${esc(row.bill || '—')}</td><td class="r">${figure(row.amount)}</td><td class="c">${row.tdsRate ? esc(row.tdsRate) + '%' : '—'}</td><td class="r">${figure(row.tds)}</td><td class="r">${figure(row.net)}</td>
    <td>${esc(row.mode || '—')}</td><td>${esc(row.bank || '—')}</td><td>${row.utr ? esc(row.utr) : row.missing ? '<b class="par-flag">No UTR</b>' : '—'}</td><td>${esc(dmy(row.paidOn))}</td>
    <td>${row.voucher ? link(row.voucherId, row.voucher) : row.missing ? '<b class="par-flag">No voucher</b>' : '—'}</td><td><span class="par-pill par-s${adviceStatuses.findIndex(([s]) => s === row.status)}">${esc(row.statusLabel)}</span></td>
    <td class="r ${row.days > 5 ? 'par-bad' : row.days > 2 ? 'par-warn' : ''}">${row.days === null ? '—' : row.days + ' d'}</td><td>${esc(row.maker || '—')}</td><td>${esc(row.approver || '—')}</td><td>${esc(row.payer || '—')}</td><td class="par-narr" title="${esc(row.narration)}">${esc(row.narration || '—')}</td></tr>`;
  const parties = Object.values(rows.reduce((by, row) => { const p = by[row.party || '—'] ??= { party: row.party || '—', count: 0, advised: 0, paid: 0 };
    p.count++; p.advised += row.net; if (row.status === 'Posted') p.paid += row.net; return by; }, {})).sort((a, b) => b.advised - a.advised);
  return page('Payment Advice Report', actor, 'payment-advice-report', paymentAdviceReportPath, `<div class="smd par" id="par">
<script type="application/json" id="par-data">${json({ rows, filters: f })}</script>
<div class="par-cards">${card('', 'All')}${adviceStatuses.map(([status, label]) => card(status, label)).join('')}</div>
<form class="smd-panel smd-filters" method="get" action="${paymentAdviceReportPath}"><h2>Filters</h2>
  <div class="smd-grid par-grid">
    ${select('company', 'Company / site', 'All companies', distinct('site'))}
    ${select('party', 'Party (supplier)', 'All parties', distinct('party'))}
    ${select('status', 'Status', 'All statuses', adviceStatuses.map(([s]) => s), statusLabel)}
    ${select('mode', 'Payment mode', 'All modes', distinct('mode'))}
    <label><span>From date</span><input type="date" name="from" value="${esc(f.from)}"></label>
    <label><span>To date</span><input type="date" name="to" value="${esc(f.to)}"></label>
    <label><span>PO / bill no.</span><input type="text" name="ref" value="${esc(f.ref)}" placeholder="Type a PO or bill no."></label>
    ${select('bank', 'Paying bank', 'All banks', distinct('bank'))}
    <label><span>Amount from (₹)</span><input type="text" inputmode="decimal" name="min" value="${esc(f.min)}" placeholder="0"></label>
    <label><span>Amount to (₹)</span><input type="text" inputmode="decimal" name="max" value="${esc(f.max)}" placeholder="Any"></label>
    <label><span>Made / approved / paid by</span><input type="text" name="user" value="${esc(f.user)}" placeholder="Type a name"></label>
    <div class="smd-actions"><button type="submit" class="smd-btn smd-primary" name="show" value="1">Show report</button><a class="smd-btn" href="${paymentAdviceReportPath}">Clear filters</a></div>
  </div></form>
${shown ? `<section class="smd-panel"><div class="smd-panel-head"><h2>${rows.length.toLocaleString('en-IN')} payment advice${rows.length === 1 ? '' : 's'}</h2>
  <div class="par-switch"><button type="button" class="smd-btn on" data-view="lines">Each advice</button><button type="button" class="smd-btn" data-view="party">By party</button></div>
  <input type="search" id="par-search" placeholder="Search advice, party, UTR…" aria-label="Search the report"></div>
  <div class="smd-wrap" data-pane="lines"><table class="smd-table par-table"><thead><tr><th data-sort="no">Advice No</th><th data-sort="date">Date</th><th data-sort="site">Site</th><th data-sort="party">Party</th><th>GSTIN</th><th data-sort="po">PO No</th><th>Bill No</th>
    <th class="r" data-sort="amount">Amount (₹)</th><th class="c">TDS %</th><th class="r" data-sort="tds">TDS (₹)</th><th class="r" data-sort="net">Net paid (₹)</th><th data-sort="mode">Mode</th><th data-sort="bank">Paying bank</th><th>UTR No</th><th data-sort="paidOn">Payment date</th><th>Voucher No</th>
    <th data-sort="status">Status</th><th class="r" data-sort="days">Days waiting</th><th data-sort="maker">Made by</th><th>Approved by</th><th>Paid by</th><th>Narration</th></tr></thead>
  <tbody>${rows.map(line).join('') || '<tr><td colspan="22" class="smd-empty">No payment advice matches these filters.</td></tr>'}</tbody>
  ${rows.length ? `<tfoot><tr><th colspan="7" class="r">Total</th><th class="r">${figure(sum('amount'))}</th><th></th><th class="r">${figure(sum('tds'))}</th><th class="r">${figure(sum('net'))}</th><th colspan="11"></th></tr></tfoot>` : ''}</table></div>
  <div class="smd-wrap" data-pane="party" hidden><table class="smd-table"><thead><tr><th>Party</th><th class="r">Advices</th><th class="r">Net advised (₹)</th><th class="r">Paid (₹)</th><th class="r">Outstanding (₹)</th></tr></thead>
  <tbody>${parties.map(p => `<tr><td>${esc(p.party)}</td><td class="r">${p.count}</td><td class="r">${figure(p.advised)}</td><td class="r">${figure(p.paid)}</td><td class="r">${figure(p.advised - p.paid)}</td></tr>`).join('') || '<tr><td colspan="5" class="smd-empty">No payment advice matches these filters.</td></tr>'}</tbody></table></div>
  <p class="par-note">Click a column heading to sort. Days waiting turn amber after 2 days and red after 5. “No UTR” or “No voucher” marks a paid advice that is missing it.</p></section>`
  : '<section class="smd-panel smd-waiting"><p class="smd-empty">Choose the filters and press Show report.</p></section>'}
<section class="smd-panel"><h2>Unpaid advices by age</h2><div class="par-ages">${age('0–2 days', bucket(0, 2), '')}${age('3–7 days', bucket(3, 7), 'par-warn')}${age('Over 7 days', bucket(8, 1e6), 'par-bad')}</div></section>
${deleted ? deletedList(deleted) : ''}</div>`, heading);
}
