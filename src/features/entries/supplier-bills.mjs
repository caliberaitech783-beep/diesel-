// Supplier bill match (Purchase Bill & Pass): the bills waiting to be passed are the posted GRNs, one bill to a GRN.
// A bill is filed under the site of its GRN, and is made by the same person working as Accounts at that site.
import { paymentActor, paymentSites } from '../payment-advice/payment-sites.mjs';
import { locationName } from './site-locations.mjs';
import { accountVendor } from './account-vendors.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { breakupOf } from './assets/purchase-order-rates.js';
import { purchaseOrderTotals } from './assets/purchase-order-totals.js';

// The basic rate row of a breakup, however it is labelled (Basic rate, Basic Rate (₹/Ltr), Basic price) — never Basic Excise Duty.
const isBasic = label => /^\s*basic\b/i.test(label ?? '') && !/excise|duty/i.test(label ?? '');

// The supplier bills diesel at its basic rate; duty and VAT are added in the bill footer. The basic rate is the one in the
// purchase order's rate breakup (from the Rate Master). An order without a breakup bills at its typed rate before footer duties; only an order with no rate at all falls back to the GRN's rate.
// The excise and VAT the bill charges come from its purchase order's Rate Master breakup: Basic Excise Duty is the per-litre
// total of Excise, Additional Excise, Special Additional Excise and AID; VAT is the CST percent, worked back from the CST per
// litre on the basic (less discount) plus those duties. An older order that typed them keeps its own figures.
export function orderDuties(order) {
  const rows = breakupOf(order?.data?.rateBreakup), rate = pattern => Number(rows.find(item => pattern.test(item.label ?? ''))?.rate) || 0;
  const typedExcise = order?.data?.exciseRate, typedVat = order?.data?.vatPercent;
  if (!rows.some(item => isBasic(item.label))) return { bedRate: typedExcise ?? '', vatPercent: typedVat ?? '' };
  const duty = rate(/^excise duty$/i) + rate(/^additional excise duty$/i) + rate(/^special additional excise duty$/i) + rate(/^aid$/i);
  const before = (Number(rows.find(item => isBasic(item.label))?.rate) || 0) - rate(/discount/i) + duty, cst = rate(/^(vat|cst)$/i);
  const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;
  // The percent is not rounded (10 places only drop floating-point noise), so the bill's VAT equals the PO's CST:
  // 2.2 on 87.8 is 2.5056947608 %, not 2.51 %.
  return { bedRate: typedExcise ?? round(duty, 4), vatPercent: typedVat ?? (before > 0 ? round(cst / before * 100, 10) : 0) };
}
// The bill's material rate: the order's basic rate less its discount on the basic price. An order without a Rate Master
// breakup bills at the rate typed on it (after its discount), before the excise, VAT and round off of its footer.
export const basicRate = order => {
  const rows = breakupOf(order?.data?.rateBreakup), row = rows.find(item => isBasic(item.label));
  const discount = Number(rows.find(item => /discount/i.test(item.label ?? ''))?.rate) || 0;
  if (row && Number(row.rate) > 0) return Math.round((Number(row.rate) - discount) * 1e5) / 1e5;
  if (!order?.data) return undefined;
  const typed = Number(purchaseOrderTotals(order.data).netRate);
  return typed > 0 ? Math.round(typed * 1e5) / 1e5 : undefined;
};

const open = row => !['Draft','Returned','Superseded'].includes(row.status);
const rowsOf = value => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) { try { const rows = JSON.parse(value); return Array.isArray(rows) ? rows : []; } catch { return []; } }
  return [];
};
// Diesel (HSD) is billed under HSN 2710 19 30.
const hsnOf = material => /diesel|hsd/i.test(String(material ?? '')) ? '27101930' : '';
const materialName = value => String(value ?? '').replace(/^\d+\s*·\s*/, '');

export const supplierBillActor = paymentActor;

const filesOf = value => Array.isArray(value) ? value.filter(file => file?.id && file?.name) : [];
// The supplier invoice already attached earlier for this delivery: on the GRN, else on its Material In/Gate Entry.
// It is carried to the bill, so it is not uploaded again.
export function earlierInvoice(grn, rows) {
  const own = filesOf(grn?.data?.invoiceFile);
  if (own.length) return { files: own, from: 'GRN ' + formatIndentNumber(grn.number || '') };
  const inward = grn?.data?.materialIn ? rows.find(row => row.type === 'E18' && row.number === grn.data.materialIn) : null;
  const carried = filesOf(inward?.data?.invoiceFile);
  return carried.length ? { files: carried, from: 'Material In ' + formatIndentNumber(inward.number || '') } : { files: [], from: '' };
}

// What the bill takes from its GRN and the GRN's purchase order: party, bill number and date, and the material lines.
// The basic value of a purchase order already taxed on its advances and not yet used by its passed bills: the PO's
// Payment Advices paid in advance (each advance's Basic amount for TDS, shared by its PO allocations), less what its
// earlier bills used. A bill deducts TDS only on its basic above this, so TDS 194Q is deducted once per rupee.
const live = row => !['Draft', 'Returned', 'Rejected', 'Cancelled', 'Superseded'].includes(row.status);
// What the purchase order still allows to be billed: its amount less the P.B. amount of its other passed bills. A bill
// above it is refused until the PO is amended.
export function poLimit(order, rows, exceptBill) {
  if (!order?.result || !(Number(order.result.value) > 0)) return null;
  const number = formatIndentNumber(order.number || '');
  const billed = rows.filter(row => row.type === 'E8' && row.id !== exceptBill && live(row) && row.status !== 'Draft'
    && (row.result?.tdsPo === order.id || (row.result?.order && formatIndentNumber(row.result.order) === number))).reduce((sum, row) => sum + (Number(row.result?.pbAmount ?? row.result?.payable) || 0), 0);
  const value = Math.round(Number(order.result.value) * 100) / 100;
  return { value, billed: Math.round(billed * 100) / 100, left: Math.round((value - billed) * 100) / 100, amendment: Number(order.amendmentNo) || 0 };
}
export function advanceTaxed(order, rows, exceptBill) {
  if (!order) return { left: 0, advances: [] };
  const advances = rows.filter(row => row.type === 'E3' && live(row) && Number(row.result?.tdsBasic) > 0).flatMap(row => {
    const allocations = (row.result.allocations ?? []).filter(item => item.kind === 'Order'), whole = allocations.reduce((sum, item) => sum + Number(item.amount || 0), 0)
      || (row.data?.po === order.id ? Number(row.result.amount || 0) : 0);
    const share = allocations.length ? allocations.filter(item => item.po === order.id).reduce((sum, item) => sum + Number(item.amount || 0), 0) : row.data?.po === order.id ? whole : 0;
    return share > 0 && whole > 0 ? [{ number: formatIndentNumber(row.number || ''), basic: Math.round(Number(row.result.tdsBasic) * share / whole * 100) / 100 }] : [];
  });
  const used = rows.filter(row => row.type === 'E8' && row.id !== exceptBill && row.status === 'Posted' && row.result?.tdsPo === order.id)
    .reduce((sum, row) => sum + Number(row.result.taxedBefore || 0), 0);
  const total = advances.reduce((sum, item) => sum + item.basic, 0);
  return { left: Math.max(0, Math.round((total - used) * 100) / 100), advances };
}

// The GRN's purchase order may be filed under another site (an order raised at one location, received at another):
// orderOf finds it there, so the bill still takes the order's basic rate, duties and number.
export function grnBill(grn, rows, siteName = grn.site, exceptBill, orderOf) {
  const found = rows.find(row => row.id === grn.data?.po && row.type === 'E2'), other = !found && grn.data?.po ? orderOf?.(grn.data.po) : undefined;
  const order = found ?? (other?.type === 'E2' ? other : undefined);
  if (other?.type === 'E2') rows = [...rows, other];
  const d = grn.data ?? {}, party = d.supplier ?? grn.result?.supplier ?? '', vendor = accountVendor(party), basic = basicRate(order);
  return { id: grn.id, site: grn.site, siteName, location: locationName(grn.site) || grn.site, party,
    city: vendor?.city ?? '', gstin: vendor?.gstin ?? '', pan: vendor?.pan ?? '', tdsNature: vendor?.tdsNature ?? '', tdsPayee: vendor?.tdsPayee ?? '',
    bill: String(d.refDocNo ?? grn.result?.invoice ?? ''), billDate: d.refDocDate ?? '', day: grn.day,
    po: order ? formatIndentNumber(order.number) : formatIndentNumber(grn.result?.order ?? ''), transactionType: order?.data?.transactionType ?? '',
    ...orderDuties(order), invoice: earlierInvoice(grn, rows), orderId: order?.id ?? '', advanceTaxed: advanceTaxed(order, rows, exceptBill), poLimit: poLimit(order, rows, exceptBill),
    grn: { no: formatIndentNumber(grn.number || ''), day: grn.day, challan: String(d.refDocNo ?? ''), vehicle: d.vehicleNo ?? grn.result?.vehicle ?? '' },
    lines: rowsOf(d.materials).map(line => ({ po: order ? formatIndentNumber(order.number) : '', material: materialName(line.material), hsn: hsnOf(line.material), unit: 'Litre',
      rate: basic ?? (Number(line.rate) || 0), rateSource: basic ? 'Basic rate' : 'GRN rate', chq: Number(line.invoiceQty) || 0, rec: Number(line.receivedQty) || 0 })) };
}

// The opened bill (recordId) is left out of what its order has billed and taxed: it is not one of its own earlier bills.
// The posted GRNs of every site this person may pass bills for that have no bill yet, and the bills they saved but have not passed.
export function supplierBillChoices(actor, recordsOf, { recordId, savedGrn, orderOf } = {}) {
  const bills = [], drafts = [];
  for (const place of paymentSites(actor)) {
    const rows = recordsOf(place.site);
    const billed = new Set(rows.filter(row => row.type === 'E8' && row.id !== recordId && open(row)).map(row => row.data?.grn));
    for (const grn of rows.filter(row => row.type === 'E7' && row.site === place.site && row.status === 'Posted')) {
      if (!billed.has(grn.id) || grn.id === savedGrn) bills.push(grnBill(grn, rows, place.name, recordId, orderOf));
    }
    for (const draft of rows.filter(row => row.type === 'E8' && row.site === place.site && row.status === 'Draft' && row.rev > 0 && row.id !== recordId)) {
      drafts.push({ id: draft.id, party: draft.data?.party ?? '', bill: draft.data?.bill ?? '', day: draft.day, site: place.name });
    }
  }
  // Newest bill date first (owner, 01-01-2027); bills of one date by their GRN date, newest first.
  bills.sort((first, second) => String(second.billDate).localeCompare(String(first.billDate)) || String(second.day).localeCompare(String(first.day)) || first.bill.localeCompare(second.bill));
  return { bills, drafts };
}

// The site a bill is filed under: its GRN's site. A saved bill keeps the site it was saved under.
export function supplierBillWriter(actor, { grn, siteOf, savedSite }) {
  const site = siteOf(grn);
  if (!site) throw Error('Choose a pending bill (a posted GRN) to save this supplier bill.');
  if (savedSite && savedSite !== site) throw Error('A saved supplier bill keeps the GRN it was saved with. Start a new bill for another GRN.');
  const writer = paymentActor(actor, site);
  if (!writer) throw Error('You may not pass supplier bills at ' + site + '. Ask for the Accounts Executive role there.');
  return writer;
}
