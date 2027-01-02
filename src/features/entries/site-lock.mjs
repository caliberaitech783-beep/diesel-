// A supervisor works only at the site assigned to them in Pulse (Users & employees, else the Employee Master): every
// Location and Site box, records list and saved entry is held to it. A supervisor is a login whose entry rights are the
// Vehicle fuel issue alone, or whose designation in the Employee Master says so. Diesel administrators are never held.
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySites } from './entry-sites.mjs';
import { allowedParts, apiMenus, hasDieselPolicy } from '../application-access/menu-policy.mjs';

const fuelIssueOnly = profile => {
  if (!hasDieselPolicy(profile)) return false;
  const parts = allowedParts(apiMenus(profile), 'All entries');
  return parts.length === 1 && parts[0].endsWith(' › Vehicle fuel issue');
};
// Site people the owner lets do the office's part of Vehicle fuel issue (scan, correct and post), each for one site only.
// The Edit right in Pulse still decides; their other modules are not changed by this.
const siteOffice = { upendra: 'Dhoptala OC (2nd)', akhileshsingh: 'Majri OC', rajukumarsingh: 'Majri OC', sonukumarsharma: 'Majri OC',
  dineshsampatsahare: 'Gauri Pauni OC (2nd)', atulshrivastav: 'Gauri Pauni OC (2nd)', pramodanilraobokde: 'Gauri Pauni OC (2nd)', paragvijaytpoare: 'Gauri Pauni OC (2nd)' };
const loginOf = profile => String(profile?.login ?? '').trim().toLowerCase();
// The same, each for the sites assigned to them in Pulse (owner, 2 January 2027): the ticked ones, else the Employee Master's.
// With no site that Diesel knows they stay as they were, in Manual Entry, rather than posting for every site.
const ownSiteOffice = ['shubhampandey', 'abhishekchaturvedi', 'maheshwarsethi', 'sanjaykumarsharma'];
const assignedSites = profile => [(Array.isArray(profile?.pulseSites) ? profile.pulseSites : []), [profile?.employeeSite ?? '']]
  .map(names => names.map(canonicalSite).filter(Boolean));
// One site's name, or a list of them; undefined for everyone else.
export const fuelOfficeSite = profile => {
  const login = loginOf(profile);
  if (Object.hasOwn(siteOffice, login)) return siteOffice[login];
  if (!ownSiteOffice.includes(login)) return undefined;
  for (const keys of assignedSites(profile)) {
    const names = [...new Set(entrySites.filter(row => keys.includes(canonicalSite(row.name))).map(row => row.name))];
    if (names.length) return names.length === 1 ? names[0] : names;
  }
  return undefined;
};
const siteStaff = (profile, employee) => fuelIssueOnly(profile) || /\bsupervisor\b/i.test(String(employee?.designation ?? '').replace(/_/g, ' '));
export const isSupervisor = (profile, employee) => !fuelOfficeSite(profile) && siteStaff(profile, employee);

// The directory rows this person is held to, or null when they are not held: not a supervisor, an administrator, or no
// assigned site that Diesel knows.
// People the owner holds to one site (26 December 2026), whatever their rights or designation.
const heldSites = { gottapuravikumar: 'Sasti OC', rameshyadav: 'Sasti OC', rahuldubey: 'Sasti OC', akhileshsingh: 'Majri OC', rajukumarsingh: 'Majri OC', sonukumarsharma: 'Majri OC' };
export function siteLock(profile, directory, { admin = false, employee } = {}) {
  if (admin) return null;
  const fixed = Object.hasOwn(heldSites, loginOf(profile)) ? heldSites[loginOf(profile)] : '';
  if (fixed) { const rows = directory.filter(row => canonicalSite(row.name) === canonicalSite(fixed)); if (rows.length) return rows; }
  if (Object.hasOwn(siteOffice, loginOf(profile)) || !siteStaff(profile, employee)) return null;
  for (const keys of assignedSites(profile)) {
    const rows = directory.filter(row => keys.includes(canonicalSite(row.name)));
    if (rows.length) return rows;
  }
  return null;
}
