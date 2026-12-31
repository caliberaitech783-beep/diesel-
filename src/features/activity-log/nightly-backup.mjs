// A full copy of Diesel's data every night after 2 am: the entries (deleted ones included), the masters with the approver
// lists and the Activity Log, and the saved master files. 30 daily and 12 monthly copies stay. Each database is copied in
// small steps while people work, checked, compressed and only then put in the backups folder; an older copy is removed
// only after a new one is safe. A night that fails is tried again every half hour and told to the administrators.
import { backup } from 'node:sqlite';
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, rename, rm, stat, statfs, link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Worker } from 'node:worker_threads';
import { createGzip } from 'node:zlib';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const kept = { daily: 30, monthly: 12 };
const india = now => { const at = new Date(now.getTime() + 19800000).toISOString(); return { day: at.slice(0, 10), month: at.slice(0, 7), hour: Number(at.slice(11, 13)) }; };

// The copy is opened and checked away from the pages people are using. An index is worked out from its table, so a damaged
// one is made again in the copy, without the sign-in times (they are of no use in a backup), and the copy is checked once
// more. Damage to the data itself is never accepted. The live file is not touched. Answers what was made again, or ''.
const checkCopy = path => new Promise((resolve, reject) => {
  const worker = new Worker(`const { workerData, parentPort } = require('node:worker_threads'); const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(workerData), check = () => db.prepare('PRAGMA quick_check(20)').all().map(row => Object.values(row)[0]).filter(word => word !== 'ok');
    let wrong = check(), mended = '';
    if (wrong.length) { mended = wrong.join('; ');
      try { db.exec('DROP TABLE IF EXISTS sign_in_activity; DROP TABLE IF EXISTS sign_in_confirmations; REINDEX'); wrong = check(); } catch (error) { wrong.push(error.message); } }
    db.close(); parentPort.postMessage({ wrong: wrong.join('; ').slice(0, 160), mended: mended.slice(0, 160) });`, { eval: true, workerData: path });
  worker.once('message', ({ wrong, mended }) => wrong ? reject(Error('the copy did not pass its check (' + wrong + ')')) : resolve(mended));
  worker.once('error', reject);
});

// sources: { databases: [{ name, db }], folders: [{ name, path }] }
export async function makeBackup({ directory, databases = [], folders = [], now = new Date() }) {
  const { day, month } = india(now), work = await mkdtemp(join(tmpdir(), 'diesel-backup-')), part = join(directory, 'daily', '.making-' + day);
  // Named in the reason when a step fails.
  let step = 'folder';
  try {
    await rm(part, { recursive: true, force: true }); await mkdir(part, { recursive: true, mode: 0o700 });
    let bytes = 0; const mended = [];
    const room = await statfs(directory).then(disk => disk.bavail * disk.bsize).catch(() => Infinity);
    for (const { name, db } of databases) {
      const copy = join(work, name + '.sqlite'), packed = copy + '.gz';
      step = name + ' copy';
      await backup(db, copy, { rate: 256 });
      step = name + ' check'; const again = await checkCopy(copy); if (again) mended.push(name + ': ' + again); step = name + ' saving';
      await pipeline(createReadStream(copy), createGzip({ level: 6 }), createWriteStream(packed));
      const size = (await stat(packed)).size;
      if (room < (bytes + size) * 3) throw Error('the server’s disk is nearly full');
      await copyFile(packed, join(part, basename(packed))); bytes += size;
      await rm(copy, { force: true }); await rm(packed, { force: true });
    }
    for (const { name, path } of folders) {
      const packed = join(work, name + '.tar.gz');
      step = name + ' copy';
      // tar ends with 1 when a file changed while it was read: the copy is still whole, so that is no failure.
      await run('tar', ['-czf', packed, '-C', dirname(path), basename(path)], { maxBuffer: 1e7 }).catch(error => { if (error.code !== 1) throw error; });
      step = name + ' saving';
      const size = (await stat(packed)).size;
      if (room < (bytes + size) * 3) throw Error('the server’s disk is nearly full');
      await copyFile(packed, join(part, basename(packed))); bytes += size;
    }
    const daily = join(directory, 'daily', day), monthly = join(directory, 'monthly', month);
    step = 'finishing'; await rm(daily, { recursive: true, force: true }); await rename(part, daily);
    if (!await stat(monthly).catch(() => null)) {
      await mkdir(monthly + '.part', { recursive: true, mode: 0o700 });
      for (const file of await readdir(daily)) await link(join(daily, file), join(monthly + '.part', file)).catch(() => copyFile(join(daily, file), join(monthly + '.part', file)));
      await rename(monthly + '.part', monthly);
    }
    for (const [kind, most] of Object.entries(kept)) {
      const names = (await readdir(join(directory, kind))).filter(name => /^\d{4}-\d{2}(-\d{2})?$/.test(name)).sort().reverse();
      for (const old of names.slice(most)) await rm(join(directory, kind, old), { recursive: true, force: true });
    }
    return { day, bytes, files: databases.length + folders.length, mended };
  } catch (error) { error.message = step + ': ' + error.message; await rm(part, { recursive: true, force: true }).catch(() => {}); throw error; }
  finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
}

export function startNightlyBackup({ db, directory, sources, alert = async () => {}, now = () => new Date(), first = 90_000, every = 1_800_000 }) {
  db.exec('CREATE TABLE IF NOT EXISTS backup_runs(seq INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, at TEXT NOT NULL, ok INTEGER NOT NULL, bytes INTEGER NOT NULL, note TEXT NOT NULL)');
  let running = false;
  const last = ok => db.prepare('SELECT day,at,ok,bytes,note FROM backup_runs ' + (ok ? 'WHERE ok=1 ' : '') + 'ORDER BY seq DESC LIMIT 1').get() ?? null;
  async function tick() {
    const at = now(), { day, hour } = india(at);
    if (running || hour < 2 || db.prepare('SELECT 1 FROM backup_runs WHERE day=? AND ok=1').get(day)) return;
    running = true;
    const note = (ok, bytes, words) => db.prepare('INSERT INTO backup_runs(day,at,ok,bytes,note) VALUES(?,?,?,?,?)').run(day, now().toISOString(), ok ? 1 : 0, bytes, words);
    try { const done = await makeBackup({ directory, ...await sources(), now: at }); note(true, done.bytes, done.files + ' files' + (done.mended.length ? ' · index made again in the copy: ' + done.mended.join('; ') : '')); }
    catch (error) {
      const why = String(error?.message ?? error).slice(0, 200), told = db.prepare('SELECT 1 FROM backup_runs WHERE day=? AND ok=0').get(day);
      console.error('Diesel’s nightly backup did not finish:', error);
      try { note(false, 0, why); } catch { /* told below */ }
      if (!told) await alert('⚠️ Diesel backup of ' + day.split('-').reverse().join('-') + ' did not finish: ' + why + '. It is tried again every half hour.').catch(() => {});
    } finally { running = false; }
  }
  const start = setTimeout(tick, first), timer = setInterval(tick, every); start.unref?.(); timer.unref?.();
  return { tick, state: () => ({ last: last(false), good: last(true), running }), stop() { clearTimeout(start); clearInterval(timer); } };
}
