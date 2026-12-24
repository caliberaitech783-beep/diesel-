import '../theme/assets/smart-search.js';
import { hrEmployeeMaster, hrEmployeeMasterPath, hrEmployeeNotice, hrEmployeesForSites, narrowHrEmployees } from './hr-employee-master.mjs';
import { hrEmployeeMasterPage } from './hr-employee-master-page.mjs';
import { pulseMasterExport } from '../pulse-masters/pulse-master-export.mjs';
import { fetchedAt } from '../pulse-masters/pulse-master-routes.mjs';

const pageSize = 50;
const when = time => fetchedAt(new Date(time).toISOString());

// hr: createHrEmployees(...). getAccess(request) → { actor, sites, masterDataPath } for a person who may open Master Data.
export function registerHrEmployeeMaster(app, { hr, getAccess, startSignIn }) {
  const route = handler => async (request, response, next) => {
    try {
      const access = await getAccess(request);
      if (!access) {
        if (request.accepts('html') && !request.path.endsWith('/records')) return startSignIn(response);
        return response.status(401).json({ error: 'Sign in to Diesel.' });
      }
      response.set('Cache-Control', 'no-store');
      await hr.ensure();
      const people = hrEmployeesForSites(hr.people(), access.sites);
      const notice = hrEmployeeNotice({ configured: hr.configured, problem: hr.problem(), readAt: hr.readAt(), count: hr.people().length, when });
      await handler(request, response, { access, people, notice });
    } catch (error) {
      next(error);
    }
  };

  app.get(hrEmployeeMasterPath, route((request, response, { access, people, notice }) => {
    const offset = Number(request.query.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) return response.status(400).send('That page of the Employee Master (HR) does not exist. Open the list again from Master Data.');
    const { search, filters, found } = narrowHrEmployees(people, request.query);
    response.type('html').send(hrEmployeeMasterPage({ actor: access.actor, masterDataPath: access.masterDataPath, rows: found.slice(offset, offset + pageSize),
      total: found.length, all: people.length, filters, search, offset, pageSize, notice, readAt: hr.readAt() ? when(hr.readAt()) : '',
      site: access.sites?.filter(Boolean)[0] }));
  }));

  // A download gives what the page shows, every page of it.
  app.get(hrEmployeeMasterPath + '/records', route((request, response, { people, notice }) => {
    if (!people.length) return response.status(503).json({ error: notice || 'There are no employees to download: HR lists no working employee at your site.' });
    response.json({ ...pulseMasterExport(hrEmployeeMaster, narrowHrEmployees(people, request.query).found), ...(notice ? { note: notice } : {}) });
  }));

  // The card on the Master Data page: how many people this person may see, or why there are none to count.
  return { async card(access) {
    await hr.ensure();
    const card = { name: hrEmployeeMaster.name, slug: hrEmployeeMaster.slug, href: hrEmployeeMasterPath, from: 'HR', fields: hrEmployeeMaster.columns.map(([, label]) => label).join(' ') };
    if (!hr.configured) return { ...card, note: 'Not connected to HR yet' };
    if (!hr.people().length) return { ...card, note: 'Could not be read from HR' };
    return { ...card, count: hrEmployeesForSites(hr.people(), access.sites).length };
  } };
}
