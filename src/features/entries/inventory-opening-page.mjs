// Inventory opening page: diesel in each storage location when it moved from the old software, entered on screen or
// from Excel. Every field stays editable; saving needs no approval.
import { page } from './entry-shell.mjs';
import { statementStorages } from './stock-statement.mjs';
import { openingItem, openingUnits } from './inventory-opening.mjs';

export const inventoryOpeningPath = '/entries/inventory-opening';
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');

export function inventoryOpeningPage(actor, openings, storages = statementStorages()) {
  const data = { storages, openings, units: openingUnits, item: openingItem, today: actor.businessDay ?? new Date(Date.now() + 19800000).toISOString().slice(0, 10) };
  // The form's own header takes the place of the page heading.
  const heading = `<header class="io-head"><div class="io-title"><span class="io-mark" aria-hidden="true">OPN</span><div><p class="io-eyebrow">Stores · Opening from the old software</p><h1>Inventory opening</h1>
  <p class="io-sub">Diesel (HSD BS VI) only · one opening per storage location · saved straight into the stock book, no approval needed.</p></div></div>
  <div class="io-actions"><button type="button" class="io-btn" id="io-template">Download Excel template</button>
  <label class="io-btn" for="io-file">Upload Excel</label><input type="file" id="io-file" accept=".xlsx,.xls,.csv" hidden></div></header>`;
  return page('Inventory opening', actor, 'inventory-opening', inventoryOpeningPath, `<div class="io" id="io">
<script type="application/json" id="io-data">${json(data)}</script>
<section class="io-panel"><div class="io-panel-head"><h2>Enter openings</h2><span class="io-note" id="io-status">Add a line for each storage location, or upload the Excel template.</span></div>
  <div class="io-wrap"><table class="io-table" id="io-grid"><thead><tr><th class="io-n">#</th><th>Location<b>*</b></th><th>Storage location<b>*</b></th><th>Item</th><th>Opening as on<b>*</b></th>
    <th class="io-r">Quantity<b>*</b></th><th>Unit</th><th class="io-r">Rate (₹/unit)<b>*</b></th><th class="io-r">Amount (₹)</th><th>Remarks</th><th></th></tr></thead><tbody></tbody>
    <tfoot><tr><td colspan="5" class="io-r">Total</td><td class="io-r" id="io-tq"></td><td>L</td><td class="io-r" id="io-tr"></td><td class="io-r" id="io-ta"></td><td colspan="2"></td></tr></tfoot></table></div>
  <div class="io-bar"><button type="button" class="io-btn" id="io-add">+ Add line</button><span class="io-flex"></span>
    <p class="io-error" id="io-error" role="alert" hidden></p><button type="button" class="io-btn io-primary" id="io-save">Save openings</button></div></section>
<section class="io-panel"><div class="io-panel-head"><h2>Saved openings</h2><input type="search" id="io-search" placeholder="Search location or storage" aria-label="Search saved openings"></div>
  <div class="io-wrap"><table class="io-table"><thead><tr><th>Location</th><th>Storage location</th><th>Opening as on</th><th class="io-r">Quantity</th><th>Unit</th><th class="io-r">Rate (₹/unit)</th><th class="io-r">Amount (₹)</th><th>Remarks</th><th>Entered by</th><th></th></tr></thead>
  <tbody id="io-saved"></tbody></table></div></section></div>`, heading);
}
