// HR Pulse's Employee Master, read only, so a person who joined through HR is found in Diesel by employee ID before any
// ERP logbook names them. HR already gives this list to Pulse-II (GET /api/integrations/mis/employees, its own key in
// X-MIS-Sync-Key); Diesel reads the same list with DIESEL_HR_SYNC_KEY. Without the key nothing is read or changed.
// Only the ID, name, site, designation, department and category are kept: no phone, bank or salary detail.
import { idKey, looksLikeId } from '../entries/assets/driver-ids.js';

export const hrOrigin = 'https://hr-api-cmll-783.azurewebsites.net';
const path = '/api/integrations/mis/employees';
const staleAfter = 15 * 60_000, retryAfter = 60_000, maximum = 50_000;
const text = value => (typeof value === 'string' || typeof value === 'number' ? String(value) : '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200);
const gone = new Set(['LEFT', 'INACTIVE', 'RESIGNED', 'TERMINATED', 'RETIRED', 'DELETED']);
// HR's names of the mines, as Diesel's own Driver Master writes them.
const siteNames = { 'Dudhichua OB East': 'Dudhichua East OC', 'Dudhichua OB West': 'Dudhichua OC', 'Jayant OB': 'Jayant OC', 'Dhoptala OB 2nd': 'Dhoptala OC (2nd)',
  'Gauri Pauni OB 2nd': 'Gauri Pauni OC (2nd)', 'Majri OB': 'Majri OC', 'Sasti OB': 'Sasti OC' };
const nameKey = value => value.toUpperCase().replace(/[^A-Z]/g, '');

// One line for each working person. A number HR holds for two different people is left out until HR corrects it.
export function readHrEmployees(payload) {
  if (!Array.isArray(payload?.employees) || !payload.employees.length || payload.employees.length > maximum) throw new Error('HR did not send its employee list.');
  const found = new Map(), doubtful = new Set();
  for (const row of payload.employees) {
    const empId = text(row?.employeeId), name = text(row?.name), key = idKey(empId);
    if (!name || !looksLikeId(empId) || gone.has(text(row.status).toUpperCase())) continue;
    const earlier = found.get(key);
    if (earlier && nameKey(earlier.name) !== nameKey(name)) doubtful.add(key);
    if (!earlier) found.set(key, { empId, name, site: siteNames[text(row.site)] ?? text(row.site), designation: text(row.designation), department: text(row.department), category: text(row.category) });
  }
  for (const key of doubtful) found.delete(key);
  return [...found.values()];
}

// Who belongs in the Driver Master: drivers and operators, and people whose work HR has not filled in yet.
const drives = person => /driver|operator|\bopr\b|\boptr\b/i.test(person.designation + ' ' + person.category) || (!person.designation && !person.category);
// The people HR adds to a list: those whose employee number the list does not hold.
export function notListed(people, ...lists) {
  const held = new Set(lists.flat().map(row => idKey(row?.empId)).filter(Boolean));
  return people.filter(person => !held.has(idKey(person.empId)));
}

export function createHrEmployees({ db, key, origin = hrOrigin, fetcher = fetch, now = Date.now }) {
  const configured = Boolean(db) && typeof key === 'string' && key.length >= 32;
  if (!configured) return { configured, people: () => [], drivers: () => [], ensure: async () => {}, readAt: () => 0, problem: () => '', state: () => (key ? 'key too short' : 'no key') };
  if (new URL(origin).protocol !== 'https:') throw new Error('The HR address must use HTTPS.');
  // The kept copy only bridges a restart: Diesel starts and reads HR without it when the file cannot be used.
  let row, kept = false;
  try {
    db.exec('CREATE TABLE IF NOT EXISTS hr_employee_copy(id INTEGER PRIMARY KEY CHECK(id=1), records TEXT NOT NULL, synced_at INTEGER NOT NULL)');
    row = db.prepare('SELECT records, synced_at FROM hr_employee_copy WHERE id=1').get(); kept = true;
  } catch (error) { console.error('The kept HR list cannot be used:', error.message); }
  let people = row ? JSON.parse(row.records) : [], syncedAt = row?.synced_at ?? 0, retryAt = 0, problem = '', pending;
  async function read() {
    try {
      const response = await fetcher(new URL(path, origin), { headers: { 'X-MIS-Sync-Key': key, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(response.status === 401 ? 'HR refused the key' : 'HR answered ' + response.status);
      people = readHrEmployees(await response.json());
      syncedAt = now(); problem = '';
      if (kept) db.prepare('INSERT INTO hr_employee_copy(id,records,synced_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET records=excluded.records, synced_at=excluded.synced_at').run(JSON.stringify(people), syncedAt);
    } catch (error) {
      problem = error.name === 'TimeoutError' ? 'HR did not answer in 20 seconds' : error.message; retryAt = now() + retryAfter;
      console.error('The HR employee list could not be read:', problem);
    }
  }
  return {
    configured, people: () => people,
    drivers: listed => notListed(people.filter(drives), listed).map(person => ({ empId: person.empId, name: person.name, site: person.site, vehicle: '', lastDate: '', source: 'HR',
      designation: person.designation, department: person.department, status: 'ACTIVE', phone: '' })),
    // The first list is waited for; an older one answers at once and is read again behind the page.
    async ensure() {
      if (now() - syncedAt >= staleAfter && now() >= retryAt) pending ??= read().finally(() => { pending = undefined; });
      if (pending && !people.length) await pending;
    },
    // When the list held was read from HR, and why the latest read failed ('' when it did not).
    readAt: () => syncedAt, problem: () => problem,
    state: () => (problem ? problem : people.length ? 'ready' : 'not read yet'),
  };
}
