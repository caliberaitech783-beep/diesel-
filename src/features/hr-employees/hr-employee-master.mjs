// The Employee Master (HR): HR's own list of working people, shown read only. It is a separate list from the Employee
// Master that Pulse sends; nothing here is added, changed or removed in Diesel.
import { filterParam, forSite, matching, quickFilters } from '../pulse-masters/pulse-master-rules.mjs';

export const hrEmployeeMasterPath = '/hr-employee-master';
export const hrEmployeeMaster = { slug: 'hr-employee', name: 'Employee Master (HR)', siteColumn: 'site', filters: [['department', 'departments'], ['category', 'categories']],
  columns: [['empId', 'Emp ID'], ['name', 'Employee name'], ['site', 'Site'], ['designation', 'Designation'], ['department', 'Department'], ['category', 'Category']] };

// The people a person may see: everyone for a listed login, the people of their own sites for a site role.
export const hrEmployeesForSites = (people, sites) => forSite(hrEmployeeMaster, people, sites);

// The list a page shows and a download gives: one site, department or category, then the search. Without a search the
// list is in name order; a search puts the best match first.
export function narrowHrEmployees(people, query = {}) {
  const search = typeof query.q === 'string' ? query.q.slice(0, 256).trim() : '';
  const filters = quickFilters(hrEmployeeMaster).map(([key, plural]) => {
    const values = [...new Set(people.map(person => person[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    const asked = query[filterParam(key)];
    return { key, plural, label: hrEmployeeMaster.columns.find(([column]) => column === key)[1], values, chosen: typeof asked === 'string' && values.includes(asked) ? asked : '' };
  });
  const narrowed = people.filter(person => filters.every(filter => !filter.chosen || person[filter.key] === filter.chosen));
  const found = search ? matching(hrEmployeeMaster, narrowed, search) : narrowed.toSorted((a, b) => a.name.localeCompare(b.name, 'en') || a.empId.localeCompare(b.empId, 'en', { numeric: true }));
  return { search, filters, found };
}

// What to tell the person when HR's list is missing or old, in plain words: what happened, why, and what to do.
export function hrEmployeeNotice({ configured, problem, readAt, count, when }) {
  if (!configured) return 'The employee list is not being read from HR, because the HR key (DIESEL_HR_SYNC_KEY) is not set on the Diesel server. Ask the Diesel administrator to set it; the list appears here within a minute after that.';
  if (problem && !count) return 'The employee list could not be read from HR: ' + problem + '. Diesel tries again every minute, so open this page again shortly. If it keeps failing, tell the HR Pulse administrator this reason.';
  if (problem) return 'HR could not be reached just now (' + problem + '). Showing the list read ' + when(readAt) + '.';
  return '';
}
