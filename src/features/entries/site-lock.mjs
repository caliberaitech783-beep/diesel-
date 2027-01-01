// A supervisor works only at the site assigned to them in Pulse (Users & employees, else the Employee Master): every
// Location and Site box, records list and saved entry is held to it. A supervisor is a login whose entry rights are the
// Vehicle fuel issue alone, or whose designation in the Employee Master says so. Diesel administrators are never held.
import { canonicalSite } from '../pulse-masters/site-names.mjs';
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
export const fuelOfficeSite = profile => Object.hasOwn(siteOffice, loginOf(profile)) ? siteOffice[loginOf(profile)] : undefined;
export const isSupervisor = (profile, employee) => !fuelOfficeSite(profile) && (fuelIssueOnly(profile) || /\bsupervisor\b/i.test(String(employee?.designation ?? '').replace(/_/g, ' ')));

// The directory rows this person is held to, or null when they are not held: not a supervisor, an administrator, or no
// assigned site that Diesel knows.
// People the owner holds to one site (26 December 2026), whatever their rights or designation.
const heldSites = { gottapuravikumar: 'Sasti OC', rameshyadav: 'Sasti OC', rahuldubey: 'Sasti OC', akhileshsingh: 'Majri OC', rajukumarsingh: 'Majri OC', sonukumarsharma: 'Majri OC' };
export function siteLock(profile, directory, { admin = false, employee } = {}) {
  if (admin) return null;
  const fixed = Object.hasOwn(heldSites, loginOf(profile)) ? heldSites[loginOf(profile)] : '';
  if (fixed) { const rows = directory.filter(row => canonicalSite(row.name) === canonicalSite(fixed)); if (rows.length) return rows; }
  if (!isSupervisor(profile, employee)) return null;
  const ticked = (Array.isArray(profile?.pulseSites) ? profile.pulseSites : []).map(canonicalSite).filter(Boolean);
  for (const keys of [ticked, [canonicalSite(profile?.employeeSite ?? '')].filter(Boolean)]) {
    const rows = directory.filter(row => keys.includes(canonicalSite(row.name)));
    if (rows.length) return rows;
  }
  return null;
}
