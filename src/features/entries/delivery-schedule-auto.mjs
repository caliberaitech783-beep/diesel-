// A Delivery Schedule is no longer typed: Pulse makes one when a purchase order is approved, for the whole PO quantity,
// to the PO's site, with the PO's expected delivery date, item, vehicle and transporter. The buyer may then divert it
// (Update Route) to another site; Material In receives it at the site it is routed to.
import { entrySites } from './entry-sites.mjs';
import { formatIndentNumber } from './indent-details.mjs';

export const autoScheduleTypes = ['E4'];
// The site name a PO delivers to: its site as named in the site directory.
export const orderSiteName = site => entrySites.find(row => row.site === site || row.name === site)?.name ?? site;

export function scheduleFromOrder(po) {
  const d = po.data ?? {}, r = po.result ?? {};
  const litres = Number(r.litres ?? d.litres ?? Number(d.kl) * 1000) || 0, to = orderSiteName(po.site);
  return {
    site: po.site, day: po.day,
    data: { po: po.id, location: d.location ?? '', deliveryDate: d.deliveryDate || po.day, deliveryLocation: to, orderSite: to,
      item: d.item ?? '', litres, vehicleNo: d.vehicleNo ?? '', transporter: d.transporter ?? '' },
    result: { auto: true, litres, order: formatIndentNumber(po.number), supplier: d.supplier ?? '', vehicle: String(d.vehicleNo ?? '').toUpperCase().replace(/[\s-]/g, ''),
      balance: 0, approvals: [], routeHistory: [] },
  };
}

// The sites a schedule may be routed to: every site of the directory other than where it now goes.
export const diversionSites = (doc, sites = entrySites.map(row => row.name)) => [...new Set(sites)].filter(name => name && name !== doc.data?.deliveryLocation);
