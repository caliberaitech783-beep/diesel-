import { pulseMaster, pulseMasters } from './pulse-master-catalog.mjs';

const keyOf = (master, record) => String(record[master.columns[0][0]] ?? '').trim().toLowerCase();

// When the copy was last confirmed, and each master's records already read, per database. The records are written again
// only when Pulse sends something different: writing the whole copy every few minutes held every page up.
const known = new WeakMap();

export function createPulseMasterStore(db) {
  if (!known.has(db)) known.set(db, { synced: new Map(), parsed: new Map() });
  const { synced, parsed } = known.get(db);
  const recordsOf = (slug, text) => { const held = parsed.get(slug); if (held?.text === text) return held.records; const records = JSON.parse(text); parsed.set(slug, { text, records }); return records; };
  db.exec(`CREATE TABLE IF NOT EXISTS pulse_master_copies (
    master TEXT PRIMARY KEY, records TEXT NOT NULL, synced_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pulse_master_additions (
      id INTEGER PRIMARY KEY, master TEXT NOT NULL, record TEXT NOT NULL, added_by TEXT NOT NULL, added_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pulse_master_seeds (name TEXT PRIMARY KEY)`);
  const read = db.prepare('SELECT records, synced_at FROM pulse_master_copies WHERE master=?');
  const save = db.prepare(`INSERT INTO pulse_master_copies(master,records,synced_at) VALUES(?,?,?)
    ON CONFLICT(master) DO UPDATE SET records=excluded.records, synced_at=excluded.synced_at`);
  const added = slug => db.prepare('SELECT id, record, added_by FROM pulse_master_additions WHERE master=? ORDER BY id').all(slug)
    .map(row => ({ ...JSON.parse(row.record), addedInDiesel: row.id, addedBy: row.added_by }));
  // Records added in Diesel, by hand or from a file, sit beside the Pulse copy and survive every fetch.
  // One that Pulse later sends under the same first column gives way to the Pulse record.
  function add(slug, records, by, at) {
    const master = pulseMaster(slug);
    const copy = read.get(slug);
    const taken = new Set([...(copy ? JSON.parse(copy.records) : []), ...added(slug)].map(record => keyOf(master, record)));
    const insert = db.prepare('INSERT INTO pulse_master_additions(master,record,added_by,added_at) VALUES(?,?,?,?)');
    const outcome = { added: 0, skipped: 0 };
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const record of records) {
        const key = keyOf(master, record);
        if (!key || taken.has(key)) { outcome.skipped += 1; continue; }
        taken.add(key);
        insert.run(slug, JSON.stringify(Object.fromEntries(master.columns.map(([column]) => [column, record[column] ?? '']))), by, at);
        outcome.added += 1;
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return outcome;
  }
  return {
    replace(copy, syncedAt) {
      const changed = pulseMasters.map(({ slug }) => [slug, JSON.stringify(copy[slug] ?? [])]).filter(([slug, text]) => read.get(slug)?.records !== text);
      if (!changed.length) { for (const { slug } of pulseMasters) synced.set(slug, syncedAt); return; }
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const [slug, text] of changed) save.run(slug, text, syncedAt);
        db.exec('COMMIT');
        for (const { slug } of pulseMasters) synced.set(slug, syncedAt);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    read(slug) {
      const row = read.get(slug), master = pulseMaster(slug);
      const records = row ? recordsOf(slug, row.records) : [];
      const fromPulse = new Set(master ? records.map(record => keyOf(master, record)) : []);
      const extra = master ? added(slug).filter(record => !fromPulse.has(keyOf(master, record))) : [];
      return { records: [...records, ...extra], syncedAt: row ? synced.get(slug) ?? row.synced_at : null };
    },
    add,
    remove: (slug, id) => db.prepare('DELETE FROM pulse_master_additions WHERE master=? AND id=?').run(slug, id).changes > 0,
    // Sets one blank column on records already added in Diesel, matched by their first column; runs once per name.
    fillOnce(name, slug, column, records) {
      if (db.prepare('SELECT 1 FROM pulse_master_seeds WHERE name=?').get(name)) return;
      const master = pulseMaster(slug), wanted = new Map(records.map(record => [keyOf(master, record), record[column]]));
      const update = db.prepare('UPDATE pulse_master_additions SET record=? WHERE id=?');
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const row of db.prepare('SELECT id, record FROM pulse_master_additions WHERE master=?').all(slug)) {
          const record = JSON.parse(row.record), value = wanted.get(keyOf(master, record));
          if (value && !String(record[column] ?? '').trim()) update.run(JSON.stringify({ ...record, [column]: value }), row.id);
        }
        db.prepare('INSERT INTO pulse_master_seeds(name) VALUES(?)').run(name);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    // Records Diesel starts with are added once; removing one later keeps it removed.
    seed(name, slug, records, at) {
      if (db.prepare('SELECT 1 FROM pulse_master_seeds WHERE name=?').get(name)) return;
      add(slug, records, 'Diesel', at);
      db.prepare('INSERT INTO pulse_master_seeds(name) VALUES(?)').run(name);
    },
  };
}
