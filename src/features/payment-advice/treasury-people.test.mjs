import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntriesRouter } from '../entries/routes.mjs';
import { actionAllowed, apiMenus, decorateDieselMenus, dieselLanding, partAllowed } from '../application-access/menu-policy.mjs';
import { businessDay } from '../entries/entry-rules.mjs';
import { roleKey, review } from '../entries/review-masters.mjs';

const day = businessDay(), profile = roleKey('Site In-charge'), dir = [{ site: 'Jayant', name: 'Jayant OC' }, { site: 'Dudhichua', name: 'Dudhichua OC' }];
// Everyone here works at Dudhichua, in a role that has nothing to do with Treasury; the advice is filed at Jayant.
const person = (login, name, extra = {}) => ({ site: 'Dudhichua', profile, id: 'Dudhichua-' + profile, login, requestedBy: name, person: { name, login }, hosted: true, treasuryPeople: true, entrySites: dir, ...extra });
const vinod = person('vinodjaiswal', 'VINOD JAISWAL'), himanshu = person('himanshudomkundwar', 'HIMANSHU DOMKUNDWAR'), suraj = person('surajmoon', 'SURAJ MOON'),
  naresh = person('naresh', 'NARESH'), admin = person('siddharth', 'SIDDHARTH HOONKA', { admin: true });
async function open(t, result = {}) {
  const db = openDieselDatabase(':memory:'), who = { as: vinod }, app = express();
  app.use((req, _res, next) => { req.dieselActor = { ...who.as, businessDay: day }; next(); });
  app.use('/entries', createEntriesRouter(db, { hosted: true, treasuryPeople: true }));
  const put = (id, extra = {}) => db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(id, JSON.stringify({ id, type: 'E3', site: 'Jayant', day, created: new Date().toISOString(), rev: 1, stage: 0, status: 'Awaiting Treasury', number: 'CMLL/PA/JOC/26-27/0000' + id.length,
    maker: 'Jayant-x', makerLogin: 'naresh', createdBy: 'NARESH', data: { party: review.supplier, narration: 'Paid' }, result: { supplier: review.supplier, amount: 1000, tds: 0, net: 1000, approvals: [], paymentApprovedBy: 'Akshay Dixit', paymentApprovedLogin: 'akshaydixit', ...result }, ...extra }));
  put('a');
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(async () => { await new Promise(done => server.close(done)); db.close(); });
  const at = 'http://127.0.0.1:' + server.address().port + '/entries', doc = (id = 'a') => JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(id).document);
  const get = async (as, path) => { who.as = as; const response = await fetch(at + path, { redirect: 'manual' }); return { code: response.status, to: response.headers.get('location'), text: await response.text() }; };
  const act = async (as, action, body = {}, id = 'a') => { who.as = as; const response = await fetch(at + '/record/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actor: as.id, action, rev: doc(id).rev, ...body }) }); return { code: response.status, ...await response.json().catch(() => ({})) }; };
  return { put, doc, get, act };
}
const paid = { utr: 'UTR12345', paymentDate: day, paymentMode: 'RTGS', paymentBank: 'SBI NAGPUR CA' }, plan = { paymentMode: 'NEFT', paymentBank: 'HDFC CA', paymentNotes: 'Pay today' };

test('an approved advice needs the Treasury approval of Vinod or Himanshu, then Suraj Moon’s payment details', async t => {
  const { doc, get, act } = await open(t);
  for (const who of [vinod, himanshu]) { const bell = JSON.parse((await get(who, '/pending.json')).text); assert.deepEqual([bell.payments, bell.total], [1, 1], 'told of an advice at another site'); }
  assert.equal(JSON.parse((await get(suraj, '/pending.json')).text).total, 0);
  assert.equal((await get(vinod, '/')).code, 200, 'All entries opens: the whole section is theirs to see');
  const list = (await get(vinod, '/payment-advice/waiting')).text; assert.match(list, /1 waiting for you/); assert.match(list, /href="\/entries\/payment-advice\/to-pay"/); assert.match(list, /href="\/entries\/payment-advice-report"/);
  for (const who of [vinod, suraj]) { const pay = await get(who, '/payment-advice/to-pay'); assert.equal(pay.code, 200); assert.doesNotMatch(pay.text, /data-to-pay-create|data-pick/, 'To pay is view only'); }
  assert.equal((await get(suraj, '/workspace')).code, 200); assert.equal((await get(suraj, '/payment-advice-report')).code, 200); assert.match(list, /id="pending-bell" href="\/entries\/payment-advice\/waiting"/);
  assert.match((await get(vinod, '/record/a')).text, /value="Treasury approve"/);
  // Nobody else can release it, in any role, and nobody pays before the approval.
  const other = await get(naresh, '/record/a'); assert.doesNotMatch(other.text, /Treasury approve"|Confirm UTR"|Open as Treasury/); assert.match(other.text, /Waiting for the Treasury approval of Vinod Jaiswal or Himanshu Domkundwar/);
  assert.equal((await get(naresh, '/payment-advice/waiting')).code, 403);
  for (const who of [{ ...naresh, login: 'prahlad', profile: roleKey('Treasury') }, suraj]) assert.match((await act(who, 'Treasury approve')).error, /gives the Treasury approval/);
  assert.match((await act(vinod, 'Confirm UTR', paid)).error, /needs its Treasury approval first/);
  const ask = (await get(vinod, '/record/a')).text; assert.match(ask, /name="paymentMode" required/); assert.match(ask, /name="paymentBank"[^>]*required/); assert.doesNotMatch(ask, /name="utr"|name="paymentDate"/);
  for (const [key, why] of [['paymentMode', /payment mode/], ['paymentBank', /paying bank/]]) assert.match((await act(vinod, 'Treasury approve', { ...plan, [key]: '' })).error, why);
  { const ok = await act(himanshu, 'Treasury approve', plan); assert.equal(ok.code, 200, ok.error); }
  assert.deepEqual([doc().status, doc().site, doc().result.treasuryApprovedBy], ['Awaiting payment', 'Jayant', 'HIMANSHU DOMKUNDWAR']);
  assert.equal(JSON.parse((await get(vinod, '/pending.json')).text).total, 0, 'one approval is enough'); assert.match((await act(vinod, 'Treasury approve')).error, /Only Suraj Moon/);
  const form = (await get(suraj, '/record/a')).text; assert.match(form, /name="utr"/); assert.match(form, />Save payment</); assert.doesNotMatch(form, /name="amount"/);
  assert.equal(JSON.parse((await get(suraj, '/pending.json')).text).payments, 1);
  assert.match(form, /<option selected>NEFT/); assert.match(form, /name="paymentBank"[^>]*value="HDFC CA"/); assert.match(form, />Pay today<\/textarea>/);
  assert.match((await act(suraj, 'Confirm UTR', { ...paid, utr: 'x' })).error, /valid unique UTR/);
  assert.doesNotMatch(form, /name="(utr|paymentDate|paymentMode|paymentBank)"[^>]* required/, 'nothing is compulsory for the one who pays');
  const done = await act(suraj, 'Confirm UTR', { ...paid, amount: 5, party: 'X' }); assert.equal(done.code, 200, done.error);
  assert.deepEqual([doc().status, doc().result.confirmedBy, doc().result.amount, doc().result.supplier], ['Posted', 'SURAJ MOON', 1000, review.supplier]); assert.ok(doc().result.paymentVoucher.number);
  // The mode and bank saved with the payment stand, and the change is kept in the history.
  assert.deepEqual([doc().result.paymentMode, doc().result.paymentBank], ['RTGS', 'SBI NAGPUR CA']);
  assert.match((await get(suraj, '/record/a')).text, /Payment mode changed from NEFT to RTGS · Paying bank changed from HDFC CA to SBI NAGPUR CA/);
});

test('Suraj Moon can save the payment with every box left empty: the Treasury mode and bank stand, the date is today', async t => {
  const { doc, get, act } = await open(t);
  assert.equal((await act(vinod, 'Treasury approve', plan)).code, 200);
  const done = await act(suraj, 'Confirm UTR', {}); assert.equal(done.code, 200, done.error);
  const r = doc().result;
  assert.deepEqual([doc().status, r.utr, r.paymentMode, r.paymentBank, r.paymentDate], ['Posted', undefined, 'NEFT', 'HDFC CA', day]); assert.ok(r.paymentVoucher.number);
  const page = (await get(suraj, '/record/a')).text; assert.match(page, /Not entered/); assert.doesNotMatch(page, /value="Confirm UTR"/);
});

test('either step can send an advice back with a reason', async t => {
  const { put, doc, act } = await open(t);
  assert.match((await act(vinod, 'Return to Accounts')).error, /reason/);
  assert.equal((await act(vinod, 'Return to Accounts', { reason: 'Wrong bill' })).code, 200); assert.equal(doc().status, 'Returned');
  put('bb', { status: 'Awaiting payment' }); assert.equal((await act(suraj, 'Return to Accounts', { reason: 'Bank details' }, 'bb')).code, 200); assert.equal(doc('bb').status, 'Returned');
});

test('an administrator may do a Treasury step, but nobody does two steps of one advice', async t => {
  const { put, act, doc } = await open(t);
  assert.equal((await act(admin, 'Treasury approve', plan)).code, 200); assert.match((await act(admin, 'Confirm UTR', paid)).error, /You gave its Treasury approval/);
  put('bb', { makerLogin: 'siddharth' }); assert.match((await act(admin, 'Treasury approve', {}, 'bb')).error, /You made/);
  put('ccc', { result: { ...doc().result, treasuryApprovedLogin: undefined, paymentApprovedLogin: 'siddharth' } }); assert.match((await act(admin, 'Treasury approve', {}, 'ccc')).error, /You approved/);
  put('dddd', { result: { net: 1, paymentApprovedBy: 'Siddharth Hoonka (OTP)' } }); assert.match((await act(admin, 'Treasury approve', {}, 'dddd')).error, /You approved/);
});

test('the approver heading leaves the menu with its pages', () => {
  const html = '<html><p class="rail-label">Approvers &amp; Telegram</p><a href="/po-approvers">PO approvers</a></html>', ticks = list => ({ login: 'x', dieselAccess: true, dieselDesktopAccess: list, dieselMobileAccess: list });
  assert.match(decorateDieselMenus(html, ticks(['All entries', 'All entries › Payment advice'])), /<p class="rail-label" data-diesel-off="all">/);
  assert.match(decorateDieselMenus(html, ticks(['Administration'])), /<p class="rail-label">/);
});

test('the Treasury people open Payment advice and vouchers alone and cannot make, edit or delete one, whatever is ticked', () => {
  const rights = apiMenus({ login: 'SURAJMOON', dieselAccess: true, dieselDesktopAccess: ['Dashboard', 'Reports', 'All entries', 'All entries › Payment advice', 'All entries › Purchase order'], dieselMobileAccess: [] }), part = 'All entries › Payment advice';
  assert.deepEqual([partAllowed(rights, part), partAllowed(rights, 'All entries › Purchase order'), rights.includes('Dashboard'), rights.includes('Workspace'), rights.includes('Reports')], [true, false, false, true, true]);
  assert.deepEqual([partAllowed(rights, 'Reports › Payment Advice Report'), partAllowed(rights, 'Reports › Stock Statement'), partAllowed(rights, 'Reports › Ledger')], [true, false, false]);
  assert.equal(dieselLanding({ login: 'SURAJMOON', dieselAccess: true }), '/entries/workspace');
  for (const action of ['Create', 'Edit', 'Delete']) assert.equal(actionAllowed(rights, part, action), false, action);
  assert.equal(partAllowed(rights, 'All entries › Voucher'), true); for (const action of ['Create', 'Edit', 'Delete']) assert.equal(actionAllowed(rights, 'All entries › Voucher', action), false, action);
  assert.deepEqual(apiMenus({ login: 'vinodjaiswal', dieselAccess: false }), []);
});

test('the Treasury people see the paid advice’s voucher, its PDF and its documents at any site, and change none of them', async t => {
  const { get, act, doc } = await open(t);
  await act(vinod, 'Treasury approve', plan); assert.equal((await act(suraj, 'Confirm UTR', paid)).code, 200);
  const voucher = doc().result.paymentVoucher; assert.ok(voucher?.id);
  for (const who of [vinod, himanshu, suraj]) {
    assert.match((await get(who, '/type/E21')).text, new RegExp(voucher.id), 'the Voucher list holds every site');
    assert.equal((await get(who, '/record/' + voucher.id)).code, 200);
    const pdf = await get(who, '/record/a/payment-advice.pdf'); assert.equal(pdf.code, 200); assert.match(pdf.text, /^%PDF/);
    assert.match((await act(who, 'Submit', {}, voucher.id)).error, /does not change other records/);
  }
});

test('a Treasury person who lands on a page outside Payment advice is taken to the waiting list, not refused', async t => {
  const { default: express } = await import('express'), { installDieselMenuAccess } = await import('../application-access/menu-policy.mjs');
  const app = express(); let profile = { login: 'surajmoon', dieselAccess: true };
  installDieselMenuAccess(app, { verifySession: async () => ({ profile }) }); app.use((_request, response) => response.send('opened'));
  const server = app.listen(0); t.after(() => server.close());
  const get = async (path, accept = 'text/html') => { const response = await fetch('http://127.0.0.1:' + server.address().port + path, { redirect: 'manual', headers: { accept } }); return [response.status, response.headers.get('location')]; };
  assert.deepEqual(await get('/entries/dashboard'), [303, '/entries/payment-advice/waiting']);
  assert.deepEqual(await get('/master-data'), [303, '/entries/payment-advice/waiting']);
  for (const path of ['/entries/workspace', '/entries/payment-advice/waiting', '/entries/payment-advice/to-pay', '/entries/payment-advice-report', '/entries/type/E3']) assert.equal((await get(path))[0], 200, path);
  assert.equal((await get('/entries/stock-statement'))[0], 303); assert.equal((await get('/entries/dashboard/data.json', 'application/json'))[0], 403, 'data requests are still refused');
  profile = { login: 'someoneelse', dieselAccess: true, dieselDesktopAccess: ['All entries'], dieselMobileAccess: [] };
  assert.equal((await get('/entries/dashboard'))[0], 403, 'everyone else is refused as before');
});
