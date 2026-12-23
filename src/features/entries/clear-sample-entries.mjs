// Clear sample entries: before Diesel goes live, a Diesel administrator removes every entry made while testing —
// indents, purchase orders, payment advices, schedules, Material In, GRNs, bills, freight bills, debit notes, vouchers,
// manual vouchers, fuel issues, transfers and stock journals — with their history, stock moves, uploaded files and
// document numbers (the next number of each series starts again at 00001).
// Nothing else is touched: every master, the opening stock, approvers, users and settings stay as they are.
// A full copy of the entries database is saved first, so the cleared entries can be restored if ever needed.
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { byId } from './catalog.mjs';

// The entry tables, child records first. The change log, imports and people's names stay: the change log lets every
// open page see the removal, and the other two hold no entries.
export const entryTables = ['entry_review_files', 'entry_review_moves', 'entry_review_history', 'entry_review_requests', 'entry_review_otp',
  'entry_approval_challenges', 'entry_review_numbers', 'entry_review_docs'];
export const confirmWord = 'CLEAR';

const present = (db, table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
const count = (db, table) => present(db, table) ? db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n : 0;

// What a clear would remove: entries by name, uploaded files, and how many number series restart.
export function sampleEntrySummary(db) {
  const kinds = new Map();
  if (present(db, 'entry_review_docs')) for (const { document } of db.prepare('SELECT document FROM entry_review_docs').all()) {
    let type = ''; try { type = JSON.parse(document).type ?? ''; } catch {}
    const name = byId[type]?.name ?? 'Other entry';
    kinds.set(name, (kinds.get(name) ?? 0) + 1);
  }
  return { entries: count(db, 'entry_review_docs'), kinds: [...kinds].sort((a, b) => b[1] - a[1]), files: count(db, 'entry_review_files'), series: count(db, 'entry_review_numbers') };
}

// Where the backup goes: a "backups" folder beside the entries database (the temp folder for a database in memory).
function backupPath(db, at, why = 'before-clear') {
  const file = db.prepare('PRAGMA database_list').all().find(row => row.name === 'main')?.file || '';
  const folder = file ? join(dirname(file), 'backups') : join(tmpdir(), 'diesel-backups');
  mkdirSync(folder, { recursive: true });
  return join(folder, (file ? basename(file, '.sqlite') : 'entries') + '-' + why + '-' + at.replace(/[:.]/g, '-') + '.sqlite');
}

// A full copy of the entries database beside it. keep: how many copies made for this same reason stay, newest first.
export function copyEntries(db, why, { keep = Infinity, now = () => new Date().toISOString() } = {}) {
  const file = backupPath(db, now(), why);
  db.prepare('VACUUM INTO ?').run(file);
  const stem = basename(file).split('-' + why + '-')[0] + '-' + why + '-';
  for (const old of readdirSync(dirname(file)).filter(name => name.startsWith(stem)).sort().reverse().slice(keep)) rmSync(join(dirname(file), old), { force: true });
  return file;
}

export function clearSampleEntries(db, { confirm, now = () => new Date().toISOString() } = {}) {
  if (String(confirm ?? '').trim() !== confirmWord) throw Error('Nothing was cleared: type ' + confirmWord + ' in the box to confirm, then press Clear sample entries.');
  if (db.isTransaction) throw Error('Nothing was cleared: an entry is being saved just now. Wait a moment and press Clear sample entries again.');
  const before = sampleEntrySummary(db), at = now();
  // 1. A full copy first. If it cannot be made, nothing is removed.
  const backup = backupPath(db, at);
  try { db.prepare('VACUUM INTO ?').run(backup); }
  catch (error) { throw Error('Nothing was cleared: the backup copy could not be saved (' + (error.code ?? error.message) + '). Try again; if it fails again, report the time it happened.'); }
  // 2. Every entry table emptied together: all of it, or none of it.
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const table of entryTables) if (present(db, table)) db.exec(`DELETE FROM ${table}`);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw Error('Nothing was cleared: ' + error.message + '. The backup copy is at ' + backup + '.'); }
  return { at, backup, removed: before };
}
