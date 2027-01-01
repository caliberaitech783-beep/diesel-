// Only for the payment advice people of Treasury since 1 January 2027 (guarded, in routes.mjs); nobody else is timed out.
// Owner, 26 December 2026: a sign-in ends after 15 minutes without use. Use is a page opened, something saved, or the
// person typing, clicking or scrolling (the page says so about once a minute). The bell's own check does not count.
// The time of last use is kept under a hash of the grant, so the count carries over a restart of Diesel.
import { createHash } from 'node:crypto';

export const idleMinutes = 15;
const hash = grant => createHash('sha256').update(String(grant)).digest('hex');

export function createIdleWatch({ db, now = Date.now, limit = idleMinutes * 60_000, later } = {}) {
  const seen = new Map(), cap = 4096;
  let read, write, prune;
  try {
    if (db) {
      db.exec('CREATE TABLE IF NOT EXISTS sign_in_activity(grant_hash TEXT PRIMARY KEY, at INTEGER NOT NULL)');
      read = db.prepare('SELECT at FROM sign_in_activity WHERE grant_hash=?');
      write = db.prepare('INSERT INTO sign_in_activity(grant_hash, at) VALUES(?,?) ON CONFLICT(grant_hash) DO UPDATE SET at=excluded.at');
      prune = db.prepare('DELETE FROM sign_in_activity WHERE abs(at) < ?');
    }
  } catch { read = write = prune = undefined; }
  const keep = (grant, row) => { if (seen.size >= cap) seen.delete(seen.keys().next().value); seen.set(grant, row); return row; };
  // A sign-in ended here is kept as a time below zero: it stays ended whatever is asked later.
  const get = grant => {
    const row = seen.get(grant);
    if (row || !read) return row;
    try { const kept = read.get(hash(grant)); return kept ? keep(grant, { at: Math.abs(kept.at), ended: kept.at < 0, saved: Math.abs(kept.at) }) : undefined; } catch { return undefined; }
  };
  const save = (grant, row) => {
    const write_ = () => { try { write?.run(hash(grant), row.ended ? -row.at : row.at); prune?.run(now() - 864e5); } catch { /* The count in memory stands. */ } };
    row.saved = row.at;
    // The end of a sign-in is written at once; a time of last use can wait for the others.
    if (later && !row.ended) later.put('used:' + hash(grant), write_); else { later?.drop('used:' + hash(grant)); write_(); }
  };
  return {
    known: grant => Boolean(get(grant)),
    ended: grant => get(grant)?.ended === true,
    expired(grant) { const row = get(grant); return Boolean(row) && (row.ended || (limit > 0 && now() - row.at > limit)); },
    touch(grant) {
      const row = get(grant) ?? keep(grant, { at: 0, ended: false, saved: -Infinity });
      if (row.ended) return;
      row.at = now();
      if (row.at - row.saved >= 60_000) save(grant, row);
    },
    end(grant) { const row = get(grant) ?? keep(grant, { at: 0, ended: false, saved: -Infinity }); row.ended = true; row.at = now(); save(grant, row); },
  };
}
