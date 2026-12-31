// Diesel's databases sit on Azure's file share, where every read costs a trip to it (about 20 ms, measured on 31-12-2026)
// however small it is, and one page asks dozens of times. Diesel is the only writer, so an answer stays right until this
// connection changes something, and SQLite counts those changes in memory. Repeated reads are therefore answered from
// memory until the next change; inside a save every read goes to the database.
// An older or newer copy of Diesel has the file open only while a release swaps in: nothing is remembered beyond `most`.
const quiet = /\b(activity_log|sign_in_activity|sign_in_confirmations|backup_runs)\b/i;
const copy = row => row && { ...row };
const small = row => !row || Object.values(row).every(value => !(value instanceof Uint8Array));

export function quickReads(db, { most = 20_000, limit = 4000, settle = process.env.NODE_TEST_CONTEXT ? 0 : 2000, now = Date.now } = {}) {
  if (!db || db.quickReads) return db;
  const prepare = db.prepare.bind(db), exec = db.exec.bind(db), total = prepare('SELECT total_changes() AS n');
  // More of the file is kept in memory, and the journal file is reused instead of made and deleted at every save.
  exec('PRAGMA cache_size = -32768; PRAGMA temp_store = MEMORY');
  try { prepare('PRAGMA journal_mode = PERSIST').get(); } catch { /* The journal it has works too. */ }
  let kept = new Map(), base = total.get().n, version = null, seen;
  const made = new Set();
  const usable = () => {
    if (db.isTransaction) return false;
    const n = total.get().n;
    if (n !== base) { kept = new Map(); base = n; version = null; }
    return true;
  };
  const remember = (key, ask, fits, give) => {
    const found = kept.get(key), at = now();
    if (found && at - found.at < most) return give(found.value);
    const value = ask();
    if (fits(value)) { if (kept.size >= limit) kept.clear(); kept.set(key, { value, at }); }
    else kept.delete(key);
    return give(value);
  };
  db.prepare = sql => {
    const statement = prepare(sql), text = String(sql).trim();
    if (/^PRAGMA data_version$/i.test(text)) return { get() { const at = now(); if (!usable()) return statement.get(); if (!version || at - version.at >= settle) { const value = statement.get(); if (seen !== undefined && Object.values(value)[0] !== seen) kept = new Map(); seen = Object.values(value)[0]; version = { at, value }; } return { ...version.value }; } };
    // A log line or a sign-in time changes nothing that a page has read.
    if (!/^SELECT\b/i.test(text)) return quiet.test(text) ? new Proxy(statement, { get(target, name) {
      if (name === 'run') return (...values) => { const fresh = usable(), done = target.run(...values); if (fresh) base = total.get().n; return done; };
      const value = Reflect.get(target, name, target); return typeof value === 'function' ? value.bind(target) : value; } }) : statement;
    if (quiet.test(text) || /total_changes|changes\(\)|last_insert_rowid|random\(/i.test(text)) return statement;
    const keyOf = (kind, values) => values.some(value => value !== null && typeof value === 'object') ? null : kind + text + '\u0000' + values.map(value => typeof value + ':' + value).join('\u0001');
    return new Proxy(statement, { get(target, name) {
      if (name === 'get') return (...values) => { const key = usable() ? keyOf('1', values) : null; return key === null ? target.get(...values) : remember(key, () => target.get(...values), small, copy); };
      if (name === 'all') return (...values) => { const key = usable() ? keyOf('*', values) : null; return key === null ? target.all(...values) : remember(key, () => target.all(...values), rows => rows.length <= 2000 && rows.every(small), rows => rows.map(copy)); };
      const value = Reflect.get(target, name, target); return typeof value === 'function' ? value.bind(target) : value;
    } });
  };
  // Asking for a table that is already there is a read as well: once is enough.
  db.exec = sql => { const text = String(sql); if (/^\s*CREATE TABLE IF NOT EXISTS/i.test(text)) { if (made.has(text) && !db.isTransaction) return undefined; exec(text); made.add(text); return undefined; } if (/\bDROP\s+TABLE\b/i.test(text)) made.clear(); return exec(sql); };
  // Work that writes only log lines and sign-in times, in one save: what the pages have read stays.
  db.quickReads = { size: () => kept.size, quietly(work) { const fresh = usable(); work(); if (fresh) base = total.get().n; } };
  return db;
}

// Small notes that may wait (the time of last use, the last answer from Pulse) are written together, so saving them does
// not hold everyone up each minute. Only the newest note of a key is written.
export function laterWrites(db, every = 30_000) {
  let waiting = new Map(), timer;
  const flush = () => {
    clearTimeout(timer); timer = undefined;
    if (!waiting.size) return;
    if (db.isTransaction) { timer = setTimeout(flush, 1000); timer.unref?.(); return; }
    const work = [...waiting.values()]; waiting = new Map();
    const together = () => { db.exec('BEGIN IMMEDIATE'); try { for (const write of work) write(); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; } };
    try { if (db.quickReads) db.quickReads.quietly(together); else together(); } catch { /* What is in memory stands. */ }
  };
  return { put(key, write) { if (!every) return write(); waiting.set(key, write); if (!timer) { timer = setTimeout(flush, every); timer.unref?.(); } }, drop: key => waiting.delete(key), flush };
}
