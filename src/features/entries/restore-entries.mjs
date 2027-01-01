// The owner asked on 01-01-2027 for the 58 Vehicle fuel issues of Sasti that were deleted that day at 12:49 for "WRONG DATE"
// to be restored. This runs once when the shared workspace first opens after the release, by the same rule as the Restore
// button of Deleted Entries: each comes back as a draft with its number, so nothing moves stock until it is saved again.
import { copyEntries } from './entries-copy.mjs';
import { formatIndentNumber } from './indent-details.mjs';

const numbers = Array.from({ length: 59 }, (_, at) => 3115 + at).filter(n => n !== 3119).map(n => 'CMLL/VFI/SCO/26-27/' + String(n).padStart(5, '0'));
export const sastiRestore = { key: 'sasti-fuel-issues-2027-01-01', numbers, from: '2027-01-01T07:15:00.000Z', to: '2027-01-01T07:25:00.000Z' };

// Then asked for them to be posted again with the date they had, 01-01-2027. Each runs the checks of a normal save (stock,
// readings, locks) in the order they were made; one that fails stays a draft, and one changed by hand since is left alone.
export function postRestoredOnce(db, store, { key, numbers } = { ...sastiRestore, key: sastiRestore.key + '-posted' }, log = console.log) {
  db.exec('CREATE TABLE IF NOT EXISTS entry_restores(key TEXT PRIMARY KEY, at TEXT NOT NULL, result TEXT NOT NULL)');
  const before = db.prepare('SELECT result FROM entry_restores WHERE key=?').get(key);
  if (before) return JSON.parse(before.result);
  const wanted = new Set(numbers), rows = store.everyEntry().filter(doc => doc.type === 'E11' && wanted.has(formatIndentNumber(doc.number))), drafts = rows.filter(doc => doc.status === 'Draft');
  if (drafts.length) copyEntries(db, 'before-restored-posting');
  const problems = [], days = {}; let posted = 0, litres = 0;
  for (const doc of drafts.sort((a, b) => String(a.created).localeCompare(String(b.created)) || a.number.localeCompare(b.number))) {
    try { const done = store.postFuelIssue(doc.id, { id: 'Diesel', site: doc.site, requestedBy: 'Diesel (owner\'s request)' }, doc.rev, { restored: true }); posted++; litres += Number(done.data.litres) || 0; days[done.day] = (days[done.day] ?? 0) + 1; }
    catch (error) { problems.push(doc.number.split('/').at(-1) + ': ' + error.message); }
  }
  const result = { asked: numbers.length, found: rows.length, posted, notDraft: rows.length - drafts.length, litres: Math.round(litres * 100) / 100, days, failed: problems.length, problems };
  db.prepare('INSERT INTO entry_restores VALUES(?,?,?)').run(key, new Date().toISOString(), JSON.stringify(result));
  log('Posting ' + key + ': ' + JSON.stringify(result));
  return result;
}

export function restoreOnce(db, store, { key, numbers, from, to } = sastiRestore, log = console.log) {
  db.exec('CREATE TABLE IF NOT EXISTS entry_restores(key TEXT PRIMARY KEY, at TEXT NOT NULL, result TEXT NOT NULL)');
  const before = db.prepare('SELECT result FROM entry_restores WHERE key=?').get(key);
  if (before) return JSON.parse(before.result);
  const wanted = new Set(numbers), rows = store.deletedEntries().filter(row => row.type === 'E11' && wanted.has(row.number) && row.at >= from && row.at < to);
  if (rows.some(row => !row.restoredAt)) copyEntries(db, 'before-restore');
  const restored = [], problems = [], already = rows.filter(row => row.restoredAt).length, same = doc => [doc.data?.vehicle, doc.data?.litres].map(String).join('|');
  for (const row of rows.filter(row => !row.restoredAt).sort((a, b) => a.number.localeCompare(b.number))) {
    try { restored.push(store.restoreDeleted(row.seq, { id: 'Diesel', requestedBy: 'Diesel (owner\'s request)' })); } catch (error) { problems.push(row.number + ': ' + error.message); }
  }
  // Issues entered again after the delete for the same vehicle and litres: posting the draft as well would count them twice.
  const again = new Set(store.everyEntry().filter(doc => doc.type === 'E11' && doc.status !== 'Draft' && doc.created >= from).map(same));
  const result = { asked: numbers.length, found: rows.length, restored: restored.length, already, failed: problems.length, enteredAgain: restored.filter(doc => again.has(same(doc))).length };
  db.prepare('INSERT INTO entry_restores VALUES(?,?,?)').run(key, new Date().toISOString(), JSON.stringify(result));
  log('Restore ' + key + ': ' + JSON.stringify(result) + problems.map(line => '\n' + line).join(''));
  return result;
}
