// The purchase entry of a GRN & Department Inspection, posted as a Journal voucher as soon as the GRN is posted
// (as in the ERP's GRN voucher):
//   INVENTORY DIESEL        Dr  net received qty × (cost landed rate + freight landed rate)
//   GR/IR ACCOUNT COST      Cr  net received qty × cost landed rate
//   GR/IR ACCOUNT FREIGHT   Cr  net received qty × freight landed rate — only when freight is To Pay
// The cost landed rate is the GRN's diesel amount per litre received; the freight landed rate is its To Pay freight per
// litre received (nil under FOR and To Bill).
import { inventoryAccount, storeSite } from './branch-vouchers.mjs';
import { entrySites } from './entry-sites.mjs';
import { formatIndentNumber } from './indent-details.mjs';

export const grirCostAccount = 'GR/IR ACCOUNT COST', grirFreightAccount = 'GR/IR ACCOUNT FREIGHT';
const money = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// The end of a GRN voucher's narration: the dispatched (invoice) quantity and the quantity received at site.
const litres = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' L';
export function quantityNote(grn) {
  const g = grn?.result ?? {};
  return [Number(g.invoiceLitres) > 0 ? 'Dispatched Qty ' + litres(g.invoiceLitres) : '', Number(g.received) > 0 ? 'Received Qty ' + litres(g.received) : '']
    .filter(Boolean).join(' · ');
}
// A narration with the quantities at its end, once.
export const withQuantities = (narration, grn) => {
  const note = quantityNote(grn), text = String(narration ?? '');
  return !note || text.includes('Dispatched Qty') || text.includes('Received Qty') ? text : (text ? text + ' · ' : '') + note;
};

export function grnVoucher(grn) {
  const d = grn.data ?? {}, g = grn.result ?? {};
  const received = Number(g.received), net = Number(g.accepted ?? g.received);
  if (!(received > 0) || !(net > 0)) return { missing: 'the GRN has no received quantity' };
  const costRate = Number(g.value) / received, freightRate = Number(g.freightCost ?? 0) / received;
  const cost = money(net * costRate), freight = money(net * freightRate), inventory = money(cost + freight);
  if (!(cost > 0)) return { missing: 'the GRN has no diesel amount' };
  const lines = [{ side: 'Dr', account: inventoryAccount, amount: inventory }, { side: 'Cr', account: grirCostAccount, amount: cost },
    ...(freight > 0 ? [{ side: 'Cr', account: grirFreightAccount, amount: freight }] : [])];
  const site = d.receivingSite || grn.site, location = entrySites.find(row => row.site === site)?.name ?? site;
  const narration = ['Being debit towards purchase from Supplier ' + (g.supplier ?? d.supplier ?? ''), d.refDocNo ? 'BILL No ' + d.refDocNo : '',
    'VehicleNo ' + (g.vehicle ?? d.vehicleNo ?? ''), d.transporter ? 'Transporter ' + d.transporter : ''].filter(Boolean).join(' ') + (quantityNote(grn) ? ' · ' + quantityNote(grn) : '');
  return { site: storeSite(site), day: grn.day,
    data: { location, voucherType: 'Journal', autoRef: formatIndentNumber(grn.number), narration, lines, grn: grn.id },
    result: { voucherType: 'Journal', location, lines, total: inventory, grn: grn.id, approvals: [] } };
}
