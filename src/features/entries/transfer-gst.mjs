// Diesel may move between two sites by Inter Unit Transfer only when both come under the same GST number: the GST No. of
// the office (location) each site sits under in the Location Master. A move between two GST numbers is a taxable supply
// between registrations and is never made as a branch transfer, so it is refused at request and at dispatch.
import { locationOf } from './site-locations.mjs';

// The GST No. of each office, as in Pulse's Location Master.
export const officeGst = { 'CMPL Madhya Pradesh': '23AAFCC6938B2ZX', 'CMPL Nagpur': '27AAFCC6938B2ZP', 'CMPL Chandrapur': '27AAFCC6938B1ZQ' };

// { office, gst } for a site; gst is '' when the site is under no office with a GST No.
export function siteGst(site, live = {}) {
  const office = locationOf(site)?.name ?? '';
  return { office, gst: String(live[office] || officeGst[office] || '').trim().toUpperCase() };
}

// Undefined when the two sites may transfer; otherwise the reason, in plain words.
export function transferGstProblem(fromSite, toSite, live = {}) {
  const from = siteGst(fromSite, live), to = siteGst(toSite, live);
  const known = (site, row) => row.gst ? '' : site + ' is not under an office with a GST No. in the Location Master, so its GST registration is not known. ';
  const unknown = known(fromSite, from) + known(toSite, to);
  if (unknown) return unknown + 'An Inter Unit Transfer is allowed only between sites of the same GST No. Ask a Diesel administrator to place the site under its office.';
  if (from.gst !== to.gst) return `${fromSite} is under ${from.office} (GST No. ${from.gst}) and ${toSite} is under ${to.office} (GST No. ${to.gst}). `
    + 'An Inter Unit Transfer between different GST numbers is not allowed. Choose a To Site under ' + from.office + ', or buy the diesel through a purchase order.';
  return undefined;
}
