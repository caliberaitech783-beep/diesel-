// The Activity Log's own lines (owner, 31-12-2026): sign-ins, reports opened, printed and downloaded, master changes and
// changes to the approver and recipient lists. What happens to an entry is in the entry's own history, and a deleted
// entry in deleted_entries; the report puts them together. A line here is only ever added: the database refuses to change
// or remove one. Lines wait in memory for a few seconds and are written together, so no page waits for the log.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const text = (value, most = 400) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, most);
const words = value => value === undefined || value === null || value === '' ? 'blank' : text(typeof value === 'object' ? JSON.stringify(value) : value, 120);
// "Rate 115 → 118", for the boxes of a master record.
export const valueChanges = (was = {}, now = {}) => [...new Set([...Object.keys(was), ...Object.keys(now)])]
  .filter(key => words(was[key]) !== words(now[key])).map(key => key + ' ' + words(was[key]) + ' → ' + words(now[key])).join('; ');
const masterName = slug => text(slug).split('-').map(part => /^(gst|tds|cmll)$/.test(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
const recordName = record => text(record?.values?.['A/C Name'] ?? record?.values?.Name ?? Object.values(record?.values ?? {}).find(value => typeof value === 'string' && value.trim()), 80);
const did = { created: 'Created', create: 'Created', edited: 'Edited', edit: 'Edited', deleted: 'Deleted', delete: 'Deleted' };

export function createActivityStore(db, { every = 3000 } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS activity_log(seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, person TEXT NOT NULL, login TEXT NOT NULL, site TEXT NOT NULL,
      section TEXT NOT NULL, action TEXT NOT NULL, number TEXT NOT NULL, detail TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS activity_log_at ON activity_log(at);
    CREATE TABLE IF NOT EXISTS activity_log_imports(key TEXT PRIMARY KEY, at TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS activity_log_kept_update BEFORE UPDATE ON activity_log BEGIN SELECT RAISE(ABORT, 'The Activity Log is never changed.'); END;
    CREATE TRIGGER IF NOT EXISTS activity_log_kept_delete BEFORE DELETE ON activity_log BEGIN SELECT RAISE(ABORT, 'The Activity Log is never changed.'); END;`);
  let waiting = [], timer;
  function flush() {
    clearTimeout(timer); timer = undefined;
    if (!waiting.length) return;
    const lines = waiting; waiting = [];
    try {
      const add = db.prepare('INSERT INTO activity_log(at,person,login,site,section,action,number,detail) VALUES(?,?,?,?,?,?,?,?)');
      // A line written while something else has the database open goes in with it.
      const own = !db.isTransaction, together = () => {
        if (own) db.exec('BEGIN IMMEDIATE');
        try { for (const line of lines) add.run(...line); if (own) db.exec('COMMIT'); } catch (error) { if (own) db.exec('ROLLBACK'); throw error; } };
      if (own && db.quickReads) db.quickReads.quietly(together); else together();
    } catch (error) {
      console.error('The Activity Log could not be written just now:', error?.message ?? error);
      waiting = [...lines, ...waiting].slice(-5000);
    }
  }
  function add({ at = new Date().toISOString(), person, login, site, section, action, number, detail }) {
    waiting.push([at, text(person || login || '—', 120), text(login, 120).toLowerCase(), text(site, 80), text(section, 80), text(action, 60), text(number, 80), text(detail, 2000)]);
    if (waiting.length >= 200) flush(); else if (!timer) { timer = setInterval(flush, every); timer.unref?.(); }
  }
  // Lines from one day to another (UTC stamps), newest first.
  function rows(from, to, most = 20000) {
    flush();
    const own = db.prepare('SELECT at,person,login,site,section,action,number,detail FROM activity_log WHERE at>=? AND at<? ORDER BY at DESC LIMIT ?').all(from, to, most);
    let masters = [];
    try {
      masters = db.prepare(`SELECT h.happened_at AS at,h.actor_name AS person,h.actor_id AS login,h.action,h.reason,h.snapshot FROM master_history h WHERE h.happened_at>=? AND h.happened_at<? ORDER BY h.happened_at DESC LIMIT ?`).all(from, to, most)
        .map(({ snapshot, reason, action, ...row }) => { let record = {}; try { record = JSON.parse(snapshot); } catch { /* the step alone is shown */ }
          return { ...row, site: '', section: masterName(record.master ?? 'Master'), action: did[action] ?? text(action), number: text(record.code), detail: [recordName(record), reason && 'Reason: ' + reason].filter(Boolean).join(' · ') }; });
    } catch { /* this workspace keeps no shared masters */ }
    return [...own, ...masters];
  }
  const masterLine = (slug, record, step, actor) => {
    const before = record.changes?.filter(event => event.revision < step.revision).at(-1)?.snapshot, now = step.snapshot ?? record;
    return { at: step.at, person: step.actorName, login: actor, section: masterName(slug), action: did[step.action] ?? text(step.action), number: record.code,
      detail: [recordName(now), step.action === 'edited' && before ? valueChanges(before.values, now.values) : '', step.reason && 'Reason: ' + step.reason].filter(Boolean).join(' · ') };
  };
  // The Master Data store with every save and delete written to the log as well.
  function watchMasters(store) {
    if (!store) return store;
    const watched = Object.create(store);
    for (const name of ['create', 'update', 'delete', 'changeCompany']) if (typeof store[name] === 'function') watched[name] = async (actor, slug, ...rest) => {
      const saved = await store[name](actor, slug, ...rest);
      try { add(masterLine(slug, saved, saved.changes?.at(-1) ?? { action: 'created', actorName: actor.name ?? actor.id, at: saved.updatedAt, revision: saved.revision }, actor.id)); }
      catch (error) { console.error('A master change could not be logged:', error?.message ?? error); }
      return saved;
    };
    return watched;
  }
  // The history the masters already keep, brought in once: every save and delete made before the log began.
  async function importMasters(directory, until = new Date().toISOString()) {
    const key = 'master-changes';
    if (db.prepare('SELECT 1 FROM activity_log_imports WHERE key=?').get(key)) return 0;
    const lines = [];
    const look = async (folder, slug, deep) => {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        if (!/^[0-9a-f]{64}$/.test(entry.name)) { if (deep) await look(join(folder, entry.name), entry.name, false); continue; }
        let record; try { record = JSON.parse(await readFile(join(folder, entry.name, 'record.json'), 'utf8')); } catch { continue; }
        for (const step of record.changes?.length ? record.changes : [{ action: 'created', actorName: record.createdByName ?? record.editedBy ?? 'Not recorded', at: record.updatedAt, revision: record.revision }]) {
          if (step.at && step.at < until) lines.push(masterLine(slug, record, step, ''));
        }
      }
    };
    for (const owner of await readdir(directory, { withFileTypes: true })) if (owner.isDirectory() && /^[0-9a-f]{64}$/.test(owner.name)) await look(join(directory, owner.name), 'item-master', true);
    lines.sort((a, b) => String(a.at).localeCompare(String(b.at))).forEach(add); flush();
    if (waiting.length) throw Error('The earlier master changes could not be written.');
    db.prepare('INSERT INTO activity_log_imports VALUES(?,?)').run(key, new Date().toISOString());
    return lines.length;
  }
  return { add, flush, rows, watchMasters, importMasters };
}
