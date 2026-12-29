// Payment advice › To pay: the advance purchase orders and the passed bills still to be paid, across every site this
// person prepares payments for. Rows of one vendor, at any of its sites, are ticked together and open a new payment advice
// with them already chosen. What can be paid, and how much, comes from the same rules the advice itself uses.
import { paymentActor, paymentSites } from './payment-sites.mjs';
import { paymentAllocations } from './payment-references.mjs';
import { formatIndentNumber } from '../entries/indent-details.mjs';
import { accountVendor } from '../entries/account-vendors.mjs';
import { bankWarning } from './bank-check.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const litres = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '—';
const dmy = day => /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') ? day.split('-').reverse().join('-') : '—';
const open = doc => doc.type === 'E3' && !['Draft', 'Returned', 'Superseded', 'Posted'].includes(doc.status);
const vendorName = code => accountVendor(code)?.name ?? code ?? '';

// Days between two YYYY-MM-DD dates.
const age = (from, to) => Math.max(0, Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 864e5)) || 0;

// What is payable at each site: advance POs (payment terms not Credit) and passed bills, with their balance, and the open
// advice an item already sits in. listFor(site) gives the site's entries; referencesFor(writer, day) the payable references.
export function toPayRows(actor, { listFor, referencesFor, dayFor, places = paymentSites(actor) }) {
  const rows = [];
  // An advice filed under one site may hold the vendor's items of another, so open advices are read across every site.
  const openAdvices = [...new Map(places.flatMap(place => listFor(place.site)).filter(open).map(doc => [doc.id, doc])).values()];
  for (const place of places) {
    const writer = place.writer ?? paymentActor(actor, place.site);
    if (!writer) continue;
    const day = dayFor(place.site), entries = listFor(place.site);
    let references;
    try { references = referencesFor(writer, day); } catch { continue; }
    const byId = new Map(entries.map(row => [row.id, row]));
    for (const ref of references) {
      const order = byId.get(ref.po), source = byId.get(ref.id);
      const terms = order?.data?.terms ?? '';
      if (ref.kind === 'Order' && terms === 'Credit') continue;
      const advice = openAdvices.find(doc => paymentAllocations(doc).some(row => row.reference === ref.id) || (doc.data?.references ?? []).some?.(row => row.reference === ref.id));
      if (!(ref.balance > 0) && !advice) continue;
      const receipt = byId.get(ref.receipt);
      rows.push({ tab: ref.kind === 'Order' ? 'advance' : 'bills', id: ref.id, kind: ref.kind, site: place.site, siteName: place.name, location: place.location,
        number: formatIndentNumber(ref.kind === 'Order' ? ref.number : source?.number ?? ref.number), bill: ref.kind === 'Bill' ? ref.number : '',
        order: order ? formatIndentNumber(order.number) : '', grn: receipt ? formatIndentNumber(receipt.number) : '',
        supplier: ref.supplier, vendor: vendorName(ref.supplier), day: ref.day, age: age(ref.day, day),
        litres: ref.kind === 'Order' ? order?.result?.litres ?? order?.data?.litres : receipt?.result?.accepted ?? receipt?.result?.received,
        total: ref.total, paid: ref.paid, balance: ref.balance, advice: advice ? formatIndentNumber(advice.number || 'Draft') + ' (' + advice.status + ')' : '' });
    }
  }
  // A vendor whose bank details changed since its last payment carries a warning on every row.
  const everything = paymentSites(actor).flatMap(place => listFor(place.site)), warned = new Map();
  for (const row of rows) {
    if (!warned.has(row.supplier)) warned.set(row.supplier, bankWarning(row.supplier, actor.accountBanks?.[row.supplier], everything));
    row.bankWarning = warned.get(row.supplier);
  }
  return rows.sort((a, b) => b.day.localeCompare(a.day) || a.number.localeCompare(b.number));
}

const vendorCell = row => esc(row.vendor) + (row.bankWarning ? `<small class="to-pay-bank" title="${esc(row.bankWarning)}">⚠ Bank details changed</small>` : '');

// `view` shows the list to someone who only looks: nothing can be ticked and no advice can be started from it.
export function toPayPage(rows, { tab = 'advance', advices = 0, view = false } = {}) {
  const shown = rows.filter(row => row.tab === tab), count = name => rows.filter(row => row.tab === name).length;
  const vendors = [...new Map(shown.map(row => [row.supplier, row.vendor])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const places = [...new Set(shown.map(row => row.location))].sort();
  const head = tab === 'advance'
    ? '<th>PO document</th><th>Vendor</th><th>Location · Site</th><th class="number">Qty (L)</th><th class="number">PO amount (₹)</th><th class="number">Paid (₹)</th><th class="number">Balance (₹)</th><th>Posting date</th><th class="number">Age</th>'
    : '<th>Purchase bill</th><th>PO</th><th>GRN</th><th>Vendor</th><th>Location · Site</th><th class="number">Qty recd (L)</th><th class="number">Bill amount (₹)</th><th class="number">Paid (₹)</th><th class="number">Balance (₹)</th><th>Bill date</th><th class="number">Age</th>';
  const body = shown.map(row => {
    const tick = row.advice ? `<span class="to-pay-lock">In advice ${esc(row.advice)}</span>` : view ? '<span class="to-pay-lock">No advice yet</span>'
      : `<input type="checkbox" data-pick aria-label="Pay ${esc(row.number)}" data-ref="${esc(row.id)}" data-kind="${esc(row.kind)}" data-site="${esc(row.site)}" data-supplier="${esc(row.supplier)}" data-vendor="${esc(row.vendor)}" data-balance="${esc(row.balance)}"><span class="to-pay-lock" data-lock hidden></span>`;
    const where = `${esc(row.location)} · ${esc(row.siteName)}`;
    const cells = tab === 'advance'
      ? `<td class="doc-number">${esc(row.number)}</td><td>${vendorCell(row)}</td><td>${where}</td><td class="number">${litres(row.litres)}</td><td class="number">${money(row.total)}</td><td class="number">${money(row.paid)}</td><td class="number"><b>${money(row.balance)}</b></td><td>${dmy(row.day)}</td><td class="number">${row.age} d</td>`
      : `<td class="doc-number">${esc(row.bill || row.number)}</td><td>${esc(row.order || '—')}</td><td>${esc(row.grn || '—')}</td><td>${vendorCell(row)}</td><td>${where}</td><td class="number">${litres(row.litres)}</td><td class="number">${money(row.total)}</td><td class="number">${money(row.paid)}</td><td class="number"><b>${money(row.balance)}</b></td><td>${dmy(row.day)}</td><td class="number">${row.age} d</td>`;
    return `<tr data-row data-search="${esc([row.number, row.bill, row.order, row.grn, row.vendor, row.siteName, row.location].join(' ').toLowerCase())}" data-vendor-key="${esc(row.supplier)}" data-location="${esc(row.location)}"${row.advice ? ' class="in-advice"' : ''}><td class="to-pay-tick">${tick}</td>${cells}</tr>`;
  }).join('');
  const tabs = `<nav class="entry-tabs to-pay-tabs" aria-label="Payment advice">
    <a href="/entries/payment-advice/to-pay?tab=advance"${tab === 'advance' ? ' aria-current="page"' : ''}>Advance POs to pay<small>${count('advance')}</small></a>
    <a href="/entries/payment-advice/to-pay?tab=bills"${tab === 'bills' ? ' aria-current="page"' : ''}>Passed bills to pay<small>${count('bills')}</small></a>
    <a href="/entries/type/E3">Payment advices<small>${advices}</small></a></nav>`;
  const note = tab === 'advance' ? 'Approved purchase orders paid in advance, with a balance to pay. Credit POs are paid against their Purchase Bill in the next tab.'
    : 'Passed Purchase Bills with a balance to pay. An advance already paid on the PO is taken off; shortage is already deducted on the bill.';
  return `<section class="register-panel to-pay" data-to-pay>
    ${tabs}<p class="to-pay-note">${note}</p>
    <div class="filters to-pay-filters"><label class="search-field"><span>Search</span><input type="search" data-to-pay-search placeholder="${tab === 'advance' ? 'PO number, vendor or site' : 'Bill, PO, GRN, vendor or site'}"></label>
      <label><span>Vendor</span><select data-to-pay-vendor><option value="">All vendors</option>${vendors.map(([key, name]) => `<option value="${esc(key)}">${esc(name)}</option>`).join('')}</select></label>
      <label><span>Location</span><select data-to-pay-location><option value="">All locations</option>${places.map(place => `<option>${esc(place)}</option>`).join('')}</select></label></div>
    <div class="scroll" role="region" aria-label="Items to pay" tabindex="0">${shown.length ? `<table class="register-table to-pay-table" data-own-ticks><thead><tr><th class="to-pay-tick"><span class="sr-only">Select</span></th>${head}</tr></thead><tbody>${body}</tbody></table>`
      : `<p class="empty">${tab === 'advance' ? 'No advance purchase order is waiting for payment.' : 'No passed bill is waiting for payment.'}</p>`}</div>
    <p class="to-pay-message" data-to-pay-message role="status"></p>
    ${view ? '' : `<div class="to-pay-bar" data-to-pay-bar hidden><span data-to-pay-summary></span><button type="button" class="secondary" data-to-pay-clear>Clear</button><a class="primary" data-to-pay-create href="#">Create payment advice →</a></div>`}
  </section>`;
}

// The references a new advice opens with, from the To pay screen: at most 50, each a bill or an order with an amount.
export function startingReferences(text) {
  let list;
  try { list = JSON.parse(String(text ?? '')); } catch { return null; }
  if (!Array.isArray(list) || !list.length || list.length > 50) return null;
  const clean = list.map(row => ({ reference: String(row?.reference ?? ''), kind: row?.kind, amount: Math.round(Number(row?.amount) * 100) / 100 }));
  return clean.every(row => /^[\w-]{1,64}$/.test(row.reference) && ['Bill', 'Order'].includes(row.kind) && row.amount > 0) ? clean : null;
}
