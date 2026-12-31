// The Stock Statement page (Stock Storage Management), laid out as the "Stock · Storage Location Wise" template:
// filters, a summary strip, the stock table and the movements of a row in a window.
import { multiSelect } from '../diesel-reports/report-choices.mjs';
import { page, esc } from './entry-shell.mjs';
import { statementStorages } from './stock-statement.mjs';

export const stockStatementPath = '/entries/stock-statement';
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');

export function stockStatementPage(actor, movements, storages = statementStorages()) {
  const sites = new Set(storages.map(row => row.site));
  const data = { storages, movements: movements.filter(move => sites.has(move.site)),
    me: { name: actor.employee?.name ?? actor.requestedBy ?? actor.name ?? '', role: actor.employee?.designation ?? '' }, today: actor.businessDay ?? '' };
  const locations = [...new Set(storages.map(row => row.loc))];
  // The template's header takes the place of the page heading.
  const heading = `<header class="ss-head ss"><div class="ss-title"><span class="ss-mark" aria-hidden="true">STK</span><div><p class="ss-eyebrow">Stores · Stock Report</p><h1>Stock Statement</h1></div></div>
  <div class="ss-docs" id="ss-docs"></div></header>`;
  return page('Stock Statement', actor, 'stock-statement', stockStatementPath, `<div class="ss" id="ss">
<script type="application/json" id="ss-data">${json(data)}</script>
<section class="ss-panel" id="ss-filters"><div class="ss-body"><div class="ss-grid">
  <div class="ss-field"><label for="ss-loc">Location</label>${multiSelect('', locations, [], { id: 'ss-loc', placeholder: 'All locations · type to search' })}<span class="ss-help">&nbsp;</span></div>
  <div class="ss-field"><label for="ss-from">From Date<b class="ss-req">*</b></label><input type="date" id="ss-from"${data.today ? ` max="${esc(data.today)}"` : ''}><span class="ss-help">&nbsp;</span></div>
  <div class="ss-field"><label for="ss-to">To Date<b class="ss-req">*</b></label><input type="date" id="ss-to"${data.today ? ` max="${esc(data.today)}"` : ''}><span class="ss-help">&nbsp;</span></div>
  <div class="ss-field ss-cb" id="ss-cb-sto"><label for="ss-sto">Storage Location<b class="ss-req">*</b></label><input id="ss-sto" placeholder="Tick one or more · type code e.g. B12" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="ss-sto-list"><button class="ss-x" type="button" tabindex="-1" aria-label="Clear">×</button><div class="ss-cbl" id="ss-sto-list" role="listbox" hidden></div><span class="ss-help">&nbsp;</span></div>
  <div class="ss-field"><label for="ss-item">Item</label><input id="ss-item" value="DIESEL (HSD BS VI)" disabled><span class="ss-help">IS 1460 · BS VI</span></div>
</div></div>
<div class="ss-bar"><span class="ss-lbl">Show</span><div class="ss-seg" id="ss-view"><button type="button" data-v="b" class="on">Quantity &amp; Value</button><button type="button" data-v="q">Quantity</button><button type="button" data-v="v">Value</button></div>
  <span class="ss-flex"></span><span class="ss-lbl">Click a row to see its transactions</span></div></section>
<div class="ss-strip" id="ss-strip" hidden></div>
<section class="ss-panel"><div class="ss-panel-head" id="ss-st-head"><h2>Stock</h2><span class="ss-sub" id="ss-st-sub"></span></div>
  <div class="ss-table-wrap"><table class="ss-table">
    <thead><tr><th rowspan="2">Item</th><th rowspan="2">Storage Location</th><th rowspan="2">Unit</th><th colspan="4" class="grp sep q">Quantity</th><th colspan="4" class="grp sep v">Value (Rs.)</th></tr>
      <tr><th class="n sep q">Opening</th><th class="n q">Stock In</th><th class="n q">Stock Out</th><th class="n q">Closing</th><th class="n sep v">Opening</th><th class="n v">Stock In</th><th class="n v">Stock Out</th><th class="n v">Closing</th></tr></thead>
    <tbody id="ss-rows"></tbody><tfoot id="ss-foot"></tfoot></table></div></section>
<div class="ss-footer"><span class="ss-fnote" id="ss-fnote"></span><span class="ss-flex"></span>
  <button class="secondary" type="button" id="ss-reset">Reset Filters</button><button class="secondary" type="button" id="ss-print">Print</button><button type="button" id="ss-xls">Export to Excel</button></div>
<div class="ss-modal" id="ss-modal" hidden><div class="ss-box" role="dialog" aria-modal="true" aria-labelledby="ss-m-title">
  <div class="ss-mh"><div><h3 id="ss-m-title"></h3><small id="ss-m-sub"></small></div><button type="button" id="ss-m-close" aria-label="Close">×</button></div>
  <div class="ss-mb"><div class="ss-strip four" id="ss-m-strip"></div>
    <table class="ss-table"><thead><tr><th>Date</th><th>Type</th><th>Document No.</th><th>Party / Vehicle</th><th class="n">In</th><th class="n">Out</th><th class="n">Balance</th><th class="n">Value (Rs.)</th></tr></thead><tbody id="ss-m-rows"></tbody></table></div></div></div>
<p class="ss-toast" id="ss-toast" role="status" hidden></p>
</div>`, heading);
}
