// Supplier bill match (E8) on the Purchase Bill & Pass form: a supplier's bill is entered against one posted GRN,
// saved, then passed with TDS. This module holds the form's fields and the data it works with.
import { byId } from './catalog.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { masterRows } from './live-masters.mjs';
import { accountVendors } from './account-vendors.mjs';
import { entrySiteDirectory } from './entry-sites.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';

export const billForm = 'Bill & Pass';
export const supplyNatures = ['Non-GST supplies', 'Taxable supplies', 'Exempt supplies', 'Nil rated supplies'];
const text = (key, label, optional = false) => ({ key, label, type: 'text', optional });
const number = (key, label, optional = false) => ({ key, label, type: 'number', optional });

let definition;
// Built when first asked for: the catalog and the entry rules import each other through this module.
export const purchaseBillDefinition = () => definition ??= Object.freeze({
  ...byId.E8,
  fields: [
    { key: 'form', label: 'Form', type: 'select', options: [billForm] }, text('location', 'Location'),
    { key: 'grn', label: 'GRN', type: 'link', source: 'E7' }, text('party', 'Party Name'),
    { key: 'nature', label: 'Nature of Supply', type: 'select', options: supplyNatures }, text('gstLast3', 'Last 3 Digit GSTIN'),
    text('remarks', 'Remark', true), number('bed', 'Basic Excise Duty (₹/L)', true), number('vat', 'VAT (%)', true),
    // Round off can be negative, so it is kept as text and checked by the rules.
    text('roundOff', 'Round Off (+/-)', true),
  ],
});
export const isBillPassData = (type, data) => type === 'E8' && data?.form === billForm;
export const isBillPass = doc => isBillPassData(doc?.type, doc?.data);

const clean = value => String(value ?? '').trim();
const one = value => clean(Array.isArray(value) ? value.find(item => clean(item)) : value);
// GSTIN and PAN of a party from its Account Master record: the registration number, when it reads as a GSTIN.
export function partyDetails(name) {
  const row = masterRows('account-master').find(account => one(account['A/C Name']).toLowerCase() === clean(name).toLowerCase());
  const gstin = one(row?.['Registration No.']).toUpperCase().replace(/\s/g, '');
  const valid = /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(gstin);
  const vendor = accountVendors.find(account => account.name.toLowerCase() === clean(name).toLowerCase());
  return { name: vendor?.name ?? clean(name), gstin: valid ? gstin : '', pan: valid ? gstin.slice(2, 12) : '', city: vendor?.address ?? '', tdsNature: vendor?.tdsNature ?? '' };
}
export const parties = () => accountVendors.map(vendor => ({ ...partyDetails(vendor.name), name: vendor.name }));
export const billLocations = actor => entrySiteDirectory(actor).map(row => row.name);

const rowsOf = value => { if (Array.isArray(value)) return value; try { const rows = JSON.parse(value || '[]'); return Array.isArray(rows) ? rows : []; } catch { return []; } };
const used = rows => new Set(rows.filter(row => isBillPass(row) && !['Draft', 'Returned', 'Superseded'].includes(row.status)).map(row => row.data.grn));
// Posted GRNs of these records not yet billed, each as the bill the form offers. One bill is one GRN; a GRN can carry several materials.
export function pendingBills(rows, { exceptId } = {}) {
  const taken = used(rows.filter(row => row.id !== exceptId));
  return rows.filter(row => row.type === 'E7' && row.status === 'Posted' && !taken.has(row.id)).map(grn => billFromGrn(grn, rows));
}
export function billFromGrn(grn, rows) {
  const d = grn.data, po = rows.find(row => row.id === d.po && row.type === 'E2');
  const lines = rowsOf(d.materials).map(line => ({ po: po ? formatIndentNumber(po.number) : '', mat: clean(line.material) || 'DIESEL (HSD)', hsn: po?.orderItem?.hsn ?? po?.data?.hsn ?? '27101930',
    unit: 'LITE', rate: Number(line.rate) || 0, chq: Number(line.invoiceQty) || 0, rec: Number(line.receivedQty) || 0 }));
  return { id: grn.id, party: clean(d.supplier), loc: clean(d.receivingSite) || grn.site, site: grn.site, bill: clean(d.refDocNo) || formatIndentNumber(grn.number),
    bdate: d.refDocDate || grn.day, po: po ? formatIndentNumber(po.number) : '', tt: po?.data?.transactionType ? 'GST ' + po.data.transactionType : '—', cur: 'Rs.', cv: 1,
    bed: Number(po?.data?.exciseRate) || 0, vat: Number(po?.data?.vatPercent) || 0,
    grn: { no: formatIndentNumber(grn.number), dt: grn.day, ch: clean(d.refDocNo) || '—', veh: clean(d.vehicleNo) || '—' }, lines };
}

const r2 = value => Math.round((value + Number.EPSILON) * 100) / 100;
// The bill's amounts, worked out the same way on the page and on saving.
export function billAmounts(lines, { bed = 0, vat = 0, roundOff } = {}) {
  const qty = lines.reduce((sum, line) => sum + line.chq, 0), base = r2(lines.reduce((sum, line) => sum + line.chq * line.rate, 0));
  const duty = r2(qty * bed), tax = Math.round((base + duty) * vat / 100), sub = r2(base + duty + tax), auto = r2(Math.round(sub) - sub);
  const round = roundOff === undefined || roundOff === '' || roundOff === null ? auto : r2(Number(roundOff));
  return { qty, base, bed: duty, vat: tax, auto, round, pb: r2(sub + round) };
}
export function passAmounts(bill, { tdsPercent = 0, surPercent = 0, cessPercent = 0 } = {}) {
  const tds = Math.round(bill.base * tdsPercent / 100), sur = Math.round(tds * surPercent / 100), cess = Math.round((tds + sur) * cessPercent / 100);
  return { pass: bill.pb, base: bill.base, tds, sur, cess, net: r2(bill.pb - tds - sur - cess) };
}
export const sameSite = (a, b) => canonicalSite(a) === canonicalSite(b);
