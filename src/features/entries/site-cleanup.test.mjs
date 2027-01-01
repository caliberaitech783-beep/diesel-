import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createEntryStore } from './entry-store.mjs';
import { clearSiteOnce } from './site-cleanup.mjs';

const gp = 'Gauri Pauni OC (2nd)', early = '2026-12-30T10:00:00.000Z';
function open() {
  const folder = mkdtempSync(join(tmpdir(), 'diesel-site-')), db = new DatabaseSync(join(folder, 'trial-shared.sqlite')), store = createEntryStore(db);
  const put = (id, type, site, data = {}, more = {}) => db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(id, JSON.stringify({ id, type, site, status: 'Posted', number: 'CMLL/' + type + '/' + id, day: '2026-12-30', created: early, maker: 'm', rev: 1, data, result: {}, ...more }));
  const voucher = (id, site, data) => put(id, 'E21', site, data, { maker: 'Pulse' });
  const opening = (site, storage) => db.prepare('INSERT INTO inventory_opening VALUES(?,?,?)').run(site, storage, JSON.stringify({ site, storage, location: site, date: '2026-12-01', quantity: 5, litres: 5, rate: 90, amount: 450 }));
  const has = ids => ids.map(id => Boolean(store.entry(id)));
  return { folder, db, store, put, voucher, opening, has, run: () => clearSiteOnce(db, store, undefined, () => {}) };
}

test('every entry of the site goes once with its vouchers, transfers and opening stock; other sites stay', () => {
  const { folder, db, store, put, voucher, opening, has, run } = open();
  put('ind', 'E1', gp); put('po', 'E2', gp, { indent: 'ind' }); put('grn', 'E7', 'Gauri Pauni', { po: 'CMLL/E2/po' }); voucher('gv', gp, { autoRef: 'CMLL/E7/grn', grn: 'grn' });
  put('iss', 'E11', gp); put('iut', 'E19', 'Sasti', { fromSite: gp, toSite: 'Sasti' }); voucher('iv', 'Sasti', { transfer: 'iut' });
  put('pay', 'E3', gp, { po: 'po' }, { result: { utr: 'U1' } }); voucher('pv', gp, { paymentAdvice: 'pay' }); put('draft', 'E11', gp, {}, { status: 'Draft', number: '' });
  put('sasti', 'E7', 'Sasti'); voucher('sv', 'Sasti', { grn: 'sasti' }); put('new', 'E11', gp, {}, { created: '2027-01-01T08:00:00.000Z' });
  db.prepare('INSERT INTO entry_review_moves(doc,site,day,storage,litres) VALUES(?,?,?,?,?)').run('grn', gp, '2026-12-30', 'T34', 100); opening(gp, 'T34'); opening('Sasti', 'B1');
  const done = run();
  assert.deepEqual([done.deleted, done.openings, done.kept], [10, 1, 0]); assert.deepEqual(done.counts, { E1: 1, E2: 1, E3: 1, E7: 1, E11: 2, E19: 1, E21: 3 });
  assert.ok(has(['ind', 'po', 'grn', 'gv', 'iss', 'iut', 'iv', 'pay', 'pv', 'draft']).every(found => !found)); assert.deepEqual(has(['sasti', 'sv', 'new']), [true, true, true]);
  assert.equal(db.prepare('SELECT count(*) n FROM deleted_entries').get().n, 10); assert.equal(db.prepare('SELECT count(*) n FROM entry_review_moves').get().n, 0);
  assert.deepEqual(store.openings.list().map(row => row.site), ['Sasti']); assert.equal(readdirSync(join(folder, 'backups')).length, 1);
  put('old', 'E11', gp); assert.deepEqual(run(), done); assert.ok(store.entry('old'), 'it never runs a second time'); db.close();
});

test('an entry that a staying entry was made from stays with its voucher, and so does the opening stock', () => {
  const { db, store, put, voucher, opening, has, run } = open();
  put('ind', 'E1', gp); put('po', 'E2', gp, { indent: 'ind' }); put('grn', 'E7', gp, { po: 'po' }); voucher('gv', gp, { grn: 'grn' }); put('other', 'E1', gp); opening(gp, 'T34');
  put('pay', 'E3', 'Jayant', { grns: ['grn'] });
  const done = run(); assert.deepEqual([done.deleted, done.openings, done.kept], [1, 0, 4]);
  assert.deepEqual(has(['ind', 'po', 'grn', 'gv', 'pay', 'other']), [true, true, true, true, true, false]); assert.equal(store.openings.list().length, 1); db.close();
});

test('when one delete fails, nothing is deleted', () => {
  const { db, put, has, run } = open(); put('a', 'E11', gp); put('b', 'E1', gp);
  db.exec("CREATE TRIGGER stop BEFORE DELETE ON entry_review_docs WHEN OLD.id='a' BEGIN SELECT RAISE(ABORT,'no'); END");
  assert.throws(run, /no/); assert.deepEqual(has(['a', 'b']), [true, true]); assert.equal(db.prepare('SELECT count(*) n FROM deleted_entries').get().n, 0); db.close();
});
