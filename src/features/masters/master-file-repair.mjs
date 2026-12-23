// A damaged Master Data file ("database disk image is malformed") is rebuilt as a new file next to it. The damaged file
// is only read, never changed, moved or deleted: it stays as the full backup. Every record is copied and compared; the
// new file is put in use only when nothing is missing. Two tables hold copies Diesel fetches again by itself, so only
// those may lose a line. Anything else that cannot be read leaves everything as it is, with the reason on /healthz.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const fetchedAgain = new Set(['pulse_master_copies', 'sign_in_confirmations']);
const quoted = name => '"' + String(name).replaceAll('"', '""') + '"';
export const repairedPath = path => path.replace(/\.sqlite$/, '') + '.repaired.sqlite';
const reportPath = path => repairedPath(path) + '.json';
// The file in use: the rebuilt one once it is there.
export const masterFile = path => existsSync(repairedPath(path)) ? repairedPath(path) : path;
export function repairReport(path) {
  try { return existsSync(repairedPath(path)) ? JSON.parse(readFileSync(reportPath(path), 'utf8')) : undefined; } catch { return { state: 'repaired' }; }
}

const plain = value => typeof value === 'bigint' ? 'i' + value : typeof value === 'number' ? 'r' + value : value === null ? 'n'
  : typeof value === 'string' ? 't' + value.length + ':' + value : 'b' + createHash('sha256').update(value).digest('hex');
const rowsOf = (db, table) => { const query = db.prepare('SELECT rowid AS "_rowid", * FROM ' + quoted(table) + ' NOT INDEXED ORDER BY rowid'); query.setReadBigInts(true); return query; };
function contents(db, table) {
  const hash = createHash('sha256'); let count = 0;
  for (const row of rowsOf(db, table).iterate()) { count += 1; hash.update(Object.values(row).map(plain).join('|') + '\n'); }
  return { count, hash: hash.digest('hex') };
}

export function repairMasterFile(path) {
  if (existsSync(repairedPath(path))) return { state: 'already repaired' };
  const source = new DatabaseSync(path), folder = mkdtempSync(join(tmpdir(), 'diesel-master-repair-')), draft = join(folder, 'rebuilt.sqlite');
  let target;
  try {
    source.exec('PRAGMA busy_timeout = 10000; BEGIN IMMEDIATE');
    // A badly damaged part can stop a check itself: that is a fault too.
    const check = name => { try { return source.prepare('PRAGMA integrity_check' + (name ? '(' + quoted(name) + ')' : '')).all().flatMap(row => String(Object.values(row)[0]).split('\n')).filter(line => line !== 'ok'); }
      catch (error) { return [error.message]; } };
    if (!check().length) return { state: 'file is sound' };
    const schema = source.prepare('SELECT type, name, tbl_name, rootpage, sql FROM sqlite_master').all();
    const tables = schema.filter(row => row.type === 'table' && !row.name.startsWith('sqlite_'));
    // Each table whose records matter is checked by itself. A fault in its index is mended by building the index again;
    // any other fault could mean that records are missing without a word.
    const indexRoots = new Set(schema.filter(row => row.type === 'index').map(row => Number(row.rootpage)));
    const indexFault = line => /missing from index|wrong # of entries in index|^\*\*\* in database/i.test(line) || indexRoots.has(Number(/\btree (?:page )?(\d+)/i.exec(line)?.[1]));
    const unsure = new Set();
    for (const { name } of tables) {
      const bad = fetchedAgain.has(name) ? undefined : check(name).find(line => !indexFault(line));
      // A check that stopped itself does not say where: such a table is taken only if it reads to its end and an index
      // that still works knows exactly as many records.
      if (bad === 'database disk image is malformed') unsure.add(name);
      else if (bad) throw new Error('the records of ' + name + ' are damaged (' + bad.slice(0, 120) + ')');
    }
    target = new DatabaseSync(draft);
    target.exec('PRAGMA foreign_keys = OFF; PRAGMA journal_mode = DELETE; BEGIN');
    const copied = {}, lost = {};
    for (const { name, sql } of tables) {
      target.exec(sql);
      const columns = target.prepare('PRAGMA table_info(' + quoted(name) + ')').all().map(column => column.name);
      const insert = target.prepare('INSERT INTO ' + quoted(name) + '(rowid, ' + columns.map(quoted).join(', ') + ') VALUES(' + ['?', ...columns.map(() => '?')].join(', ') + ')');
      let count = 0;
      const put = row => { insert.run(row._rowid, ...columns.map(column => row[column])); count += 1; };
      try { for (const row of rowsOf(source, name).iterate()) put(row); }
      catch (error) {
        if (!fetchedAgain.has(name)) throw new Error('the records of ' + name + ' cannot be read: ' + error.message);
        lost[name] = 'fetched again';
      }
      let confirmed = false;
      copied[name] = count;
      if (lost[name]) continue;
      // An index that knows more records than the table shows that the table lost some. (count(*) would pick an index of
      // its own choice.)
      for (const index of schema.filter(row => row.type === 'index' && row.tbl_name === name && !/\bWHERE\b/i.test(row.sql ?? ''))) {
        let known; try { known = Number(source.prepare('SELECT coalesce(sum(1), 0) AS n FROM ' + quoted(name) + ' INDEXED BY ' + quoted(index.name)).get().n); } catch { continue; }
        if (known > count && !fetchedAgain.has(name)) throw new Error(name + ' has ' + count + ' records but its index knows ' + known);
        if (known === count) confirmed = true;
      }
      if (unsure.has(name) && !confirmed) throw new Error('the records of ' + name + ' cannot be confirmed');
    }
    for (const row of schema) if (row.type !== 'table' && row.sql) target.exec(row.sql);
    target.exec('COMMIT');
    for (const { name } of tables) {
      if (lost[name]) continue;
      const before = contents(source, name), after = contents(target, name);
      if (before.count !== after.count || before.hash !== after.hash) throw new Error('the copy of ' + name + ' does not match');
    }
    if (Object.values(target.prepare('PRAGMA integrity_check').get())[0] !== 'ok') throw new Error('the new file is not sound');
    target.close(); target = undefined;
    const report = { state: 'repaired', at: new Date().toISOString(), tables: tables.length, records: Object.values(copied).reduce((sum, count) => sum + count, 0), ...(Object.keys(lost).length ? { fetchedAgain: Object.keys(lost) } : {}) };
    const incoming = repairedPath(path) + '.new';
    copyFileSync(draft, incoming);
    const arrived = new DatabaseSync(incoming, { readOnly: true });
    try { if (Object.values(arrived.prepare('PRAGMA integrity_check').get())[0] !== 'ok') throw new Error('the new file did not arrive whole'); } finally { arrived.close(); }
    writeFileSync(reportPath(path), JSON.stringify(report));
    renameSync(incoming, repairedPath(path));
    return report;
  } finally {
    target?.close();
    source.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

// Runs once, a while after the start: by then the instance this release replaced has stopped and writes no more. The
// work is one uninterrupted step, so nothing can be saved to the old file after it is copied; the process then ends and
// App Service starts it again on the new file.
export function scheduleMasterRepair(path, { after = 5 * 60_000, report, restart = () => process.exit(1), repair = repairMasterFile } = {}) {
  const timer = setTimeout(() => {
    let outcome;
    try { outcome = repair(path); } catch (error) { outcome = { state: 'not repaired, nothing was changed', reason: error.message }; }
    console.error('Master Data file:', JSON.stringify(outcome));
    report?.(outcome);
    if (outcome.state === 'repaired') restart();
  }, after);
  timer.unref?.();
  return timer;
}
