import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntriesRouter } from '../entries/routes.mjs';
import { businessDay } from '../entries/entry-rules.mjs';
import { roleKey, review } from '../entries/review-masters.mjs';

const day = businessDay(), accounts = roleKey('Accounts Executive'), incharge = roleKey('Site In-charge');
const dir = [{ site: 'Jayant', name: 'Jayant OC' }, { site: 'Dudhichua', name: 'Dudhichua OC' }];
async function open(t, { site = 'Jayant', profile = incharge, login = 'suyogpatil', admin = false, status = 'Awaiting approval' } = {}) {
  const db = openDieselDatabase(':memory:'), app = express(), me = { site, profile, login, admin }, asked = [], withdrawn = [], typed = [];
  let pending = true;
  const payment = { active: () => true, requested: doc => { asked.push(doc.rev); pending = true; }, withdraw: async id => { withdrawn.push(id); pending = false; },
    decision: () => pending ? { status: 'pending', detail: 'Waiting' } : null, waiting: () => pending ? { status: 'pending' } : null, mayDecide: () => false,
    otpView: () => pending ? { status: 'pending', approvers: [{ key: 'p1', name: 'Akshay Dixit' }] } : null, confirm: async (id, rev, codes) => { typed.push(codes); return { approved: false, problems: ['Wrong OTP.'], waiting: [] }; } };
  app.use((req, _res, next) => { req.dieselActor = { ...me, id: me.site + '-' + me.profile, requestedBy: me.login.toUpperCase(), person: { name: me.login, login: me.login }, hosted: true, treasuryPeople: true, entrySites: dir, businessDay: day };
    req.activateEntryContext = context => { me.site = context.site; me.profile = context.role; return true; }; next(); });
  app.use('/entries', createEntriesRouter(db, { hosted: true, treasuryPeople: true, otpApprovals: { payment } }));
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('a', JSON.stringify({ id: 'a', type: 'E3', site: 'Jayant', day, created: new Date().toISOString(), rev: 1, stage: 0, status, number: 'CMLL/PA/JOC/26-27/00001', maker: 'Jayant-' + accounts, makerLogin: 'naresh', createdBy: 'NARESH',
    data: { location: 'CMPL Madhya Pradesh', party: review.supplier, narration: 'On account', amount: 1000, tdsPercent: 0, tdsBase: 0, tds: 0 }, result: { supplier: review.supplier, amount: 1000, tds: 0, net: 1000, approvals: [], onAccount: true, otpOnly: true } }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(async () => { await new Promise(done => server.close(done)); db.close(); });
  const at = 'http://127.0.0.1:' + server.address().port + '/entries/record/a';
  const post = async (path, body) => { const r = await fetch(at + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actor: me.site + '-' + me.profile, ...body }) }); return { code: r.status, ...await r.json() }; };
  return { me, asked, withdrawn, typed, post, page: async () => (await fetch(at)).text(), doc: () => JSON.parse(db.prepare("SELECT document FROM entry_review_docs WHERE id='a'").get().document) };
}
const editForm = /name="amount"[^>]*value="1000"/, otpBox = /Enter an OTP to approve/;

for (const [who, options] of [['an administrator in another role', { admin: true }], ['an administrator at another site', { admin: true, site: 'Dudhichua' }], ['its maker in another role', { login: 'naresh' }], ['its maker at another site', { login: 'naresh', site: 'Dudhichua' }]])
  test('Edit of a payment advice opens its form, cancels the old OTPs, and shows the OTP box after saving: ' + who, async t => {
    const w = await open(t, options);
    assert.match(await w.page(), /data-record-edit>/, 'Edit is offered');
    const edit = await w.post('/edit', {});
    assert.equal(edit.code, 200, edit.error); assert.deepEqual(w.withdrawn, ['a']);
    const page = await w.page(); assert.match(page, editForm); assert.match(page, /value="Submit"/); assert.doesNotMatch(page, otpBox);
    const saved = await w.post('', { type: 'E3', action: 'Submit', rev: w.doc().rev, day, data: { ...w.doc().data, amount: 1200, references: '[]' } });
    assert.equal(saved.code, 200, saved.error); assert.equal(w.doc().status, 'Awaiting approval'); assert.equal(w.doc().makerLogin, 'naresh'); assert.equal(w.asked.length, 1);
    assert.match(await w.page(), otpBox);
    // The box stays, and works, when they go back to another site and role.
    w.me.site = 'Dudhichua'; w.me.profile = incharge;
    assert.match(await w.page(), otpBox);
    assert.match((await w.post('/otp/confirm', { codes: { p1: '123456' } })).error, /Wrong OTP/); assert.equal(w.typed.length, 1);
  });

test('an advice already left as a draft opens its form for an administrator and its maker', async t => {
  for (const options of [{ admin: true }, { login: 'naresh', site: 'Dudhichua' }]) assert.match(await (await open(t, { ...options, status: 'Draft' })).page(), editForm);
});

test('someone who neither made the advice nor is an administrator still cannot edit it or type its OTP', async t => {
  const w = await open(t, { login: 'someoneelse' });
  assert.match((await w.post('/edit', {})).error, /only the person who made it, or a Diesel administrator/);
  assert.equal(w.doc().status, 'Awaiting approval'); assert.deepEqual(w.withdrawn, []);
  assert.doesNotMatch(await w.page(), otpBox); assert.equal((await w.post('/otp/confirm', { codes: {} })).code, 403);
  assert.doesNotMatch(await (await open(t, { login: 'someoneelse', status: 'Draft' })).page(), editForm);
});
