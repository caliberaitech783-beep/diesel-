import { canChooseRole } from '../entries/entry-access.mjs';
import { entrySiteDirectory } from '../entries/entry-sites.mjs';
import { locationName } from '../entries/site-locations.mjs';
import { roleKey } from '../entries/review-masters.mjs';

const accounts = roleKey('Accounts Executive');
export const paymentLocation = site => locationName(site) || site;

// The same person working as Accounts at another site they may open.
export function paymentActor(actor, site) {
  if (site === actor.site && actor.profile === accounts) return actor;
  if (!canChooseRole(actor, site, accounts)) return null;
  return { ...actor, site, profile: accounts, id: actor.assignments ? actor.id : site + '-' + accounts };
}

// Every site where this person may prepare a payment advice, with the name shown for it and its location;
// only the sites under one location when a location is given.
export function paymentSites(actor, location) {
  const seen = new Set();
  return entrySiteDirectory(actor).filter(row => row.allowed !== false && (location === undefined || paymentLocation(row.site) === location) && paymentActor(actor, row.site))
    .filter(row => !seen.has(row.site) && seen.add(row.site)).map(row => ({ site: row.site, name: row.name, location: paymentLocation(row.site) }));
}

// An advice pays one vendor and may hold its references at several sites, each a site this person prepares payments
// for. It is filed under one of them: the site it was saved under, else the site of its first reference. With no
// reference (a payment on account) it is filed under the first site of the location chosen on the form.
export function paymentWriter(actor, { location, references, siteOf, saved }) {
  let chosen = references;
  if (typeof chosen === 'string') { try { chosen = JSON.parse(chosen); } catch { chosen = []; } }
  const sites = [...new Set((Array.isArray(chosen) ? chosen : []).map(row => siteOf(row?.reference)).filter(Boolean))];
  for (const site of sites) if (!paymentActor(actor, site)) throw Error('You do not prepare payments at ' + site + ', so its references cannot go on this advice. Remove them, or ask for the Accounts role there.');
  const site = (saved && (sites.includes(saved) || !sites.length) ? saved : sites[0]) ?? (location ? paymentSites(actor, location)[0]?.site : undefined) ?? actor.site;
  const writer = paymentActor(actor, site);
  if (!writer) throw Error('Choose references from a site you may prepare payments for.');
  return { writer, location: sites.length ? paymentLocation(site) : location, sites };
}

// Every site, for someone who only views what is to be paid (the Treasury people): each with a stand-in Accounts
// reader, so the same rules say what is payable. Nothing can be saved through it.
export function viewedPaymentSites(actor) {
  const seen = new Set();
  return entrySiteDirectory(actor).filter(row => !seen.has(row.site) && seen.add(row.site))
    .map(row => ({ site: row.site, name: row.name, location: paymentLocation(row.site), writer: { ...actor, site: row.site, profile: accounts, id: row.site + '-' + accounts } }));
}
