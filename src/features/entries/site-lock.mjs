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
export const isSupervisor = (profile, employee) => fuelIssueOnly(profile) || /\bsupervisor\b/i.test(String(employee?.designation ?? '').replace(/_/g, ' '));

// The directory rows this person is held to, or null when they are not held: not a supervisor, an administrator, or no
// assigned site that Diesel knows.
export function siteLock(profile, directory, { admin = false, employee } = {}) {
  if (admin || !isSupervisor(profile, employee)) return null;
  const ticked = (Array.isArray(profile?.pulseSites) ? profile.pulseSites : []).map(canonicalSite).filter(Boolean);
  for (const keys of [ticked, [canonicalSite(profile?.employeeSite ?? '')].filter(Boolean)]) {
    const rows = directory.filter(row => keys.includes(canonicalSite(row.name)));
    if (rows.length) return rows;
  }
  return null;
}
