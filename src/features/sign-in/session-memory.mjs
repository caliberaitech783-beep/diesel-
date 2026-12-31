// Recent Pulse confirmations kept in Diesel's database, so that the short grace while Pulse does not answer also holds
// just after Diesel restarts. Each grant is stored only as its SHA-256 hash; rows older than a day are removed.
import { createHash } from 'node:crypto';

const key = grant => createHash('sha256').update(String(grant)).digest('hex');

export function createSessionMemory(db, { now = Date.now, later } = {}) {
  if (!db) return undefined;
  db.exec('CREATE TABLE IF NOT EXISTS sign_in_confirmations(grant_hash TEXT PRIMARY KEY, at INTEGER NOT NULL, result TEXT NOT NULL)');
  const read = db.prepare('SELECT at, result FROM sign_in_confirmations WHERE grant_hash=?');
  const write = db.prepare('INSERT INTO sign_in_confirmations(grant_hash, at, result) VALUES(?,?,?) ON CONFLICT(grant_hash) DO UPDATE SET at=excluded.at, result=excluded.result');
  const drop = db.prepare('DELETE FROM sign_in_confirmations WHERE grant_hash=?');
  const prune = db.prepare('DELETE FROM sign_in_confirmations WHERE at < ?');
  return {
    get(grant) { const row = read.get(key(grant)); return row ? { at: row.at, result: JSON.parse(row.result) } : undefined; },
    set(grant, { result, at }) {
      const save = () => { write.run(key(grant), at, JSON.stringify(result)); prune.run(now() - 864e5); };
      if (later) later.put('seen:' + key(grant), save); else save();
    },
    delete(grant) { later?.drop('seen:' + key(grant)); drop.run(key(grant)); },
  };
}
