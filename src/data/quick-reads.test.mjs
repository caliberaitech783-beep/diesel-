import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { laterWrites, quickReads } from './quick-reads.mjs';

test('repeated reads are answered from memory until something changes, and never inside a save', () => {
  const db = new DatabaseSync(':memory:'); let reads = 0; db.function('seen', value => { reads++; return value; });
  let clock = 0; quickReads(db, { now: () => clock });
  db.exec("CREATE TABLE people(id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE activity_log(line TEXT); INSERT INTO people VALUES(1,'Asha')");
  const one = db.prepare('SELECT id, seen(name) AS name FROM people WHERE id=?'), all = db.prepare('SELECT seen(name) AS name FROM people');
  const first = one.get(1); first.name = 'changed by the page'; assert.equal(one.get(1).name, 'Asha', 'a page never changes what the next one reads'); assert.equal(reads, 1);
  all.all(); all.all().push('x'); assert.equal(all.all().length, 1); assert.equal(reads, 2);
  db.prepare("INSERT INTO activity_log VALUES('opened')").run(); one.get(1); assert.equal(reads, 2, 'a log line changes nothing a page has read');
  db.prepare("UPDATE people SET name='Ravi' WHERE id=1").run(); assert.equal(one.get(1).name, 'Ravi'); assert.equal(reads, 3);
  db.prepare("INSERT INTO activity_log VALUES('after')").run(); assert.equal(one.get(1).name, 'Ravi');
  db.exec('BEGIN'); db.exec("UPDATE people SET name='Undone' WHERE id=1"); assert.equal(one.get(1).name, 'Undone'); db.exec('ROLLBACK'); assert.equal(one.get(1).name, 'Ravi', 'an undone save leaves nothing behind');
  one.get(1); const before = reads; db.quickReads.quietly(() => { db.exec('BEGIN'); db.prepare("INSERT INTO activity_log VALUES('x')").run(); db.exec('COMMIT'); }); one.get(1); assert.equal(reads, before); clock = 21_000; one.get(1); assert.equal(reads, before + 1, 'nothing is remembered for long');
  assert.equal(one.get(2), undefined); db.exec("INSERT INTO people VALUES(2,'Meera')"); assert.equal(one.get(2).name, 'Meera');
});

test('small notes are written together, the newest of each', () => {
  const db = new DatabaseSync(':memory:'); db.exec('CREATE TABLE notes(key TEXT PRIMARY KEY, value INTEGER)');
  const later = laterWrites(db, 60_000), put = (key, value) => later.put(key, () => db.prepare('INSERT OR REPLACE INTO notes VALUES(?,?)').run(key, value)), count = () => db.prepare('SELECT count(*) n FROM notes').get().n;
  put('a', 1); put('a', 2); put('b', 1); put('c', 1); later.drop('c'); assert.equal(count(), 0); later.flush(); assert.equal(count(), 2); assert.equal(db.prepare("SELECT value FROM notes WHERE key='a'").get().value, 2);
});
