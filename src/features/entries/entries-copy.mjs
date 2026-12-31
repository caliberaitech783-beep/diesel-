// A full copy of the entries database beside it, made before many entries change at once.
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { tmpdir } from 'node:os';

// Where the backup goes: a "backups" folder beside the entries database (the temp folder for a database in memory).
function backupPath(db, at, why) {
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
