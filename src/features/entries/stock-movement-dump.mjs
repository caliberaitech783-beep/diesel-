// Report Stock Movement Dump: every movement in the stock book, one line each, filtered by company (location), item,
// date and doctype, with the voucher Pulse made for its document. Downloads as Excel.
import { everything, narrowBy, multiSelect, picks, picked } from '../diesel-reports/report-choices.mjs';
import { page } from './entry-shell.mjs';
import { statementStorages } from './stock-statement.mjs';
import { formatIndentNumber } from './indent-details.mjs';

export const stockMovementDumpPath = '/entries/stock-movement-dump';
export const dumpItem = 'Diesel (HSD BS VI)';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
// Each movement of the stock book: the module it comes from and the doctype it counts as.
const kinds = {
  Opening: ['Inventory opening', 'Opening'], GRN: ['GRN', 'Receipt'], 'Diesel Issue': ['Vehicle fuel issue', 'Issue'], 'Chargeable Issue': ['Diesel Chargeable Issue', 'Issue'],
  'Internal Transfer Out': ['Internal Transfer', 'Transfer'], 'Internal Transfer In': ['Internal Transfer', 'Transfer'],
  'Inter Unit Transfer Out': ['Inter Unit Transfer', 'Transfer'], 'Inter Unit Transfer In': ['Inter Unit Transfer', 'Transfer'],
  'Stock Journal Increase': ['Stock Journal', 'Adjustment'], 'Stock Journal Decrease': ['Stock Journal', 'Adjustment'],
};
export const dumpDoctypes = ['Opening', 'Receipt', 'Issue', 'Transfer', 'Adjustment'];
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// The report's lines, oldest first. A quantity out of stock is negative, and so is its amount.
export function dumpRows(movements, docs, storages = statementStorages()) {
  const vouchers = new Map(docs.filter(doc => doc.type === 'E21' && doc.status === 'Posted' && doc.data?.autoRef).map(doc => [formatIndentNumber(doc.data.autoRef), formatIndentNumber(doc.number)]));
  const place = new Map(storages.map(row => [row.site + '\u0000' + row.code, row])), siteLocation = new Map(storages.map(row => [row.site, row.loc]));
  return movements.map(move => {
    const [module, doctype] = kinds[move.type] ?? [move.type, 'General'];
    const storage = place.get(move.site + '\u0000' + move.storage);
    const qty = Number(move.qty) || 0, out = /Out$|Issue$|Decrease$/.test(move.type) ? -1 : 1, quantity = Math.round(Math.abs(qty) * out * 1e4) / 1e4, amount = money(Math.abs(Number(move.value) || 0) * out);
    return { date: move.date, document: move.doc ?? '', doctype, voucher: vouchers.get(move.doc) ?? '', module, movement: move.type,
      location: storage?.loc ?? siteLocation.get(move.site) ?? move.site, storage: storage ? storage.code + (storage.name ? ' - ' + storage.name : '') : move.storage,
      item: dumpItem, quantity, amount, rate: quantity ? Math.round(Math.abs(amount / quantity) * 1e5) / 1e5 : 0 };
  }).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.document).localeCompare(String(b.document)));
}

export function dumpFilter(rows, { company = '', storage = '', item = '', from = '', to = '', doctype = '' } = {}) {
  return rows.filter(row => picked(company, row.location) && picked(storage, row.storage) && picked(item, row.item) && (!from || row.date >= from) && (!to || row.date <= to) && picked(doctype, row.doctype));
}

const dmy = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('-') : iso;
const figure = (value, digits = 2) => Number(value).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function stockMovementDumpPage(actor, all, query = {}, storages = statementStorages()) {
  const filters = { company: picks(query.company), storage: picks(query.storage), item: picks(query.item), from: String(query.from ?? ''), to: String(query.to ?? ''), doctype: picks(query.doctype) };
  // Nothing is listed until Show report is pressed.
  const shown = String(query.show ?? '') === '1';
  const rows = shown ? dumpFilter(all, filters) : [], places = storages.map(row => [row.code + (row.name ? ' - ' + row.name : ''), row.loc]),
    companies = [...new Set([...all.map(row => row.location), ...places.map(([, where]) => where)])].sort(), stores = [...new Set([...all.map(row => row.storage), ...places.map(([value]) => value)].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const totalQty = rows.reduce((sum, row) => sum + row.quantity, 0), totalAmount = rows.reduce((sum, row) => sum + row.amount, 0);
  const heading = `<header class="smd-head"><div><p class="smd-eyebrow">Reports · Stock</p><h1>Stock Movement Dump</h1>
    <p class="smd-sub">Every movement in the stock book: receipts, issues, transfers, adjustments and openings, with the voucher of each document.</p></div>
    <button type="button" class="smd-btn smd-primary" id="smd-excel"${rows.length ? '' : ' disabled'}>Download Excel</button></header>`;
  return page('Stock Movement Dump', actor, 'stock-movement-dump', stockMovementDumpPath, `<div class="smd" id="smd">
<script type="application/json" id="smd-data">${json({ rows, filters })}</script>
<form class="smd-panel smd-filters" method="get" action="${stockMovementDumpPath}"><h2>Filters</h2>
  <div class="smd-grid">
    <label><span>Company</span>${multiSelect('company', companies, filters.company, { all: everything })}</label>
    <label><span>Storage Location</span>${multiSelect('storage', stores, filters.storage, { narrow: { ...narrowBy('company', all, 'storage', 'location', places), waits: 'Select company first' } })}</label>
    <label><span>Item</span>${multiSelect('item', [dumpItem], filters.item)}</label>
    <label><span>From Date</span><input type="date" name="from" value="${esc(filters.from)}"></label>
    <label><span>Doctype</span>${multiSelect('doctype', dumpDoctypes, filters.doctype)}</label>
    <label><span>To Date</span><input type="date" name="to" value="${esc(filters.to)}"></label>
    <div class="smd-actions"><button type="submit" class="smd-btn smd-primary" name="show" value="1">Show report</button><a class="smd-btn" href="${stockMovementDumpPath}">Clear filters</a></div>
  </div></form>
${shown ? '' : '<section class="smd-panel smd-waiting"><p class="smd-empty">Choose the filters and press Show report.</p></section>'}${shown ? `<section class="smd-panel"><div class="smd-panel-head"><h2>${rows.length.toLocaleString('en-IN')} movement${rows.length === 1 ? '' : 's'}</h2><input type="search" id="smd-search" placeholder="Search document, voucher, storage…" aria-label="Search the report"></div>
  <div class="smd-wrap"><table class="smd-table"><thead><tr><th>Stock Date</th><th>Document No</th><th>Doctype</th><th>Voucher No</th><th>Module</th><th>Location</th><th>Storage Location</th><th>Item</th><th class="r">Quantity (L)</th><th class="r">Amount (₹)</th><th class="c">Rate (₹/L)</th></tr></thead>
  <tbody>${rows.map(row => `<tr><td>${esc(dmy(row.date))}</td><td>${esc(row.document)}</td><td>${esc(row.doctype)}</td><td>${esc(row.voucher || '—')}</td><td>${esc(row.module)}</td><td>${esc(row.location)}</td><td>${esc(row.storage)}</td><td>${esc(row.item)}</td>
    <td class="r${row.quantity < 0 ? ' neg' : ''}">${figure(row.quantity)}</td><td class="r${row.amount < 0 ? ' neg' : ''}">${figure(row.amount)}</td><td class="c">${figure(row.rate, 5)}</td></tr>`).join('') || '<tr><td colspan="11" class="smd-empty">No stock movement matches these filters.</td></tr>'}</tbody>
  ${rows.length ? `<tfoot><tr><th colspan="8" class="r">Total</th><th class="r">${figure(totalQty)}</th><th class="r">${figure(totalAmount)}</th><th></th></tr></tfoot>` : ''}</table></div></section>` : ''}</div>`, heading);
}
