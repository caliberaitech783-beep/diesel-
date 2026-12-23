// The owner asked on 23-12-2026 for the Vehicle fuel issue records saved until then to be deleted from the live site.
// This runs once, when the live workspace first opens after the release: a backup is saved, then each record goes by the
// same rules as a delete from its page (its stock goes back, its Consumption voucher leaves the ledger). The key is kept
// in the database, so it never runs again; fuel issues made after the cut-off, other entries and masters stay.
import { copyEntries } from './clear-sample-entries.mjs';
import { deleteMany } from './bulk-delete.mjs';

export const cleanup = { key: 'fuel-issues-2026-12-23', until: '2026-12-23T05:40:00.000Z' };

export function clearFuelIssuesOnce(db, store, { key, until } = cleanup, log = console.log) {
  db.exec('CREATE TABLE IF NOT EXISTS entry_review_cleanups(key TEXT PRIMARY KEY, at TEXT NOT NULL, deleted INTEGER NOT NULL, kept INTEGER NOT NULL)');
  const before = db.prepare('SELECT deleted,kept FROM entry_review_cleanups WHERE key=?').get(key);
  if (before) return { ...before };
  const ids = db.prepare("SELECT id FROM entry_review_docs WHERE json_extract(document,'$.type')='E11' AND json_extract(document,'$.created')<=?").all(until).map(row => row.id);
  let backup = '';
  if (ids.length) backup = copyEntries(db, 'before-fuel-issue-cleanup');
  const { deleted, kept } = deleteMany(store, ids, { id: 'Diesel', requestedBy: 'Fuel issue clean-up' });
  db.prepare('INSERT INTO entry_review_cleanups VALUES(?,?,?,?)').run(key, new Date().toISOString(), deleted.length, kept.length);
  log('Vehicle fuel issue clean-up: ' + deleted.length + ' deleted, ' + kept.length + ' kept; backup ' + (backup || 'not needed') + kept.map(item => '\n' + item.why).join(''));
  return { deleted: deleted.length, kept: kept.length };
}
