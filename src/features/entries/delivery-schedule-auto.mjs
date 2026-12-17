// A Delivery / Diversion Schedule is no longer typed: Pulse makes one when a purchase order is approved, for the whole PO quantity,
// to the PO's site, with the PO's expected delivery date, item, vehicle and transporter. The buyer may then divert it
// (Update Route) to another site; Material In receives it at the site it is routed to.
import { entrySites } from './entry-sites.mjs';
import { locationOf } from './site-locations.mjs';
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

// The sites a schedule may be routed to: the other sites of its purchase order's location, never a site of another
// location (its GST, billing and books belong to the PO's location) and never a location name itself.
export const scheduleLocation = doc => locationOf(doc.data?.orderSite ?? doc.data?.deliveryLocation ?? doc.site) ?? locationOf(doc.site);
export const diversionSites = doc => {
  const home = scheduleLocation(doc);
  return home ? home.sites.filter(name => name !== doc.data?.deliveryLocation) : [];
};
// Why a schedule cannot be routed elsewhere, or '' when it can.
export function diversionRefusal(doc) {
  const home = scheduleLocation(doc);
  if (!home) return 'Its site is not placed under a location, so there is no site to divert to. Ask an administrator to place it.';
  return diversionSites(doc).length ? '' : home.name + ' has no other site to divert to. Send it on with an Inter Unit Transfer after receiving it.';
}
