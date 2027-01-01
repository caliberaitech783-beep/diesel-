// The owner asked on 01-01-2027 for every entry of Gauri Pauni OC (2nd) to be deleted: all modules, GRNs, payments, transfers
// and the opening stock. This runs once in each workspace when it first opens after the release. A backup is saved first and
// every entry stays readable in Deleted Entries. Entries made after the cut-off, other sites and the masters stay.
import { copyEntries } from './entries-copy.mjs';

export const siteCleanup = { key: 'gauri-pauni-2027-01-01', site: 'Gauri Pauni OC (2nd)', until: '2027-01-01T07:40:00.000Z',
  by: 'Diesel (owner\'s request)', reason: 'All entries of Gauri Pauni OC (2nd) deleted at the owner\'s request on 01-01-2027' };

export function clearSiteOnce(db, store, { key, site, until, by, reason } = siteCleanup, log = console.log) {
  db.exec('CREATE TABLE IF NOT EXISTS site_cleanups(key TEXT PRIMARY KEY, at TEXT NOT NULL, result TEXT NOT NULL)');
  const before = db.prepare('SELECT result FROM site_cleanups WHERE key=?').get(key);
  if (before) return JSON.parse(before.result);
  copyEntries(db, 'before-site-cleanup');
  const { kept, ...done } = store.removeSite(site, { until, by, reason }), keptCounts = {};
  for (const row of kept) keptCounts[row.type] = (keptCounts[row.type] ?? 0) + 1;
  const result = { ...done, kept: kept.length, keptCounts };
  db.prepare('INSERT INTO site_cleanups VALUES(?,?,?)').run(key, new Date().toISOString(), JSON.stringify(result));
  log('Site clean-up ' + key + ': ' + JSON.stringify(result) + kept.map(row => '\nkept ' + row.type + ' ' + row.number).join(''));
  return result;
}
