import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createEntryStore } from './entry-store.mjs';
import { entryExportRows, filterRegister, registerFilters } from './entry-register.mjs';
import { byId } from './catalog.mjs';

const saved = (id, type, site, day, number, extra={}) => ({
  id, type, site, day, created:day+'T10:00:00.000Z', rev:3, status:'Posted', number,
  maker:'maker', data:{}, result:{}, stage:0, ...extra,
});

test('startup migrates old entry numbers, preserves searchable aliases and audit snapshots, and raises each new series counter', t => {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close());
  db.exec(`CREATE TABLE entry_review_docs(id TEXT PRIMARY KEY,document TEXT NOT NULL);
    CREATE TABLE entry_review_history(seq INTEGER PRIMARY KEY,doc TEXT,actor TEXT,action TEXT,stamp TEXT,snapshot TEXT);
    CREATE TABLE entry_review_numbers(site TEXT,type TEXT,year TEXT,n INTEGER,PRIMARY KEY(site,type,year));`);
  const old = saved('old-pay-1','E3','Jayant','2026-12-01','E3-JAY-2026-0001');
  const oldLater = saved('old-pay-2','E3','Jayant','2026-12-03','E3-JAY-2026-0002');
  const current = saved('current-pay','E3','Jayant','2026-12-02','CMLL/PAD/JOC/26-27/00002');
  const po = saved('old-po','E2','Jayant','2025-12-01','OLD-PO-009');
  const draft = {...saved('draft','E3','Jayant','2026-12-04',''),status:'Draft'};
  const put = db.prepare('INSERT INTO entry_review_docs(id,document) VALUES(?,?)');
  for (const doc of [old,oldLater,current,po,draft]) put.run(doc.id,JSON.stringify(doc));
  db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot) VALUES(?,?,?,?,?)')
    .run(old.id,'maker','Submit','2026-12-01T10:00:00.000Z',JSON.stringify(old));
  db.prepare('INSERT INTO entry_review_numbers(site,type,year,n) VALUES(?,?,?,?)').run('JOC','E3','26-27',1);

  createEntryStore(db);
  const migrated = db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(old.id);
  const first = JSON.parse(migrated.document);
  const second = JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(oldLater.id).document);
  const reserved = JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(current.id).document);
  const oldPo = JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(po.id).document);
  const unnumbered = JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(draft.id).document);

  assert.equal(first.id,old.id);
  assert.equal(first.number,'CMLL/PAD/JOC/26-27/00001');
  assert.deepEqual(first.legacyNumbers,['E3-JAY-2026-0001']);
  assert.equal(first.rev,4);
  assert.equal(second.number,'CMLL/PAD/JOC/26-27/00003');
  assert.deepEqual(second.legacyNumbers,['E3-JAY-2026-0002']);
  assert.equal(reserved.number,'CMLL/PAD/JOC/26-27/00002');
  assert.equal(oldPo.number,'CMLL/POD/JOC/25-26/00001');
  assert.equal(unnumbered.number,'');
  assert.equal(db.prepare('SELECT n FROM entry_review_numbers WHERE site=? AND type=? AND year=?').get('JOC','E3','26-27').n,3);

  const history = db.prepare('SELECT action,snapshot FROM entry_review_history WHERE doc=? ORDER BY seq').all(old.id);
  assert.equal(JSON.parse(history[0].snapshot).number,'E3-JAY-2026-0001','the original submission snapshot is retained');
  assert.match(history[1].action,/former number E3-JAY-2026-0001/);
  assert.equal(JSON.parse(history[1].snapshot).number,first.number);
  assert.equal(db.prepare('SELECT count(*) AS count FROM entry_review_history WHERE doc=?').get(old.id).count,2);
  assert.equal(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(old.id).document.includes('legacyNumbers'),true);
});

test('historical entry numbers remain searchable in the entry register', () => {
  const row=saved('id','E3','Jayant','2026-12-01','CMLL/PAD/JOC/26-27/00001',{legacyNumbers:['E3-JAY-2026-0001']});
  assert.deepEqual(filterRegister([row],null,registerFilters({q:'E3-JAY-2026-0001'})),[row]);
  const [head,values]=entryExportRows([row]);
  assert.equal(head[1],'Previous document number');
  assert.equal(values[1],'E3-JAY-2026-0001');
  assert.equal(Object.hasOwn(byId,'E3'),true);
});
