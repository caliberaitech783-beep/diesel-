import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { roleKey, review } from './review-masters.mjs';
import { openDieselDatabase } from '../../data/database.mjs';
import { createLocalWorkspace } from '../local-workspace/app.mjs';
import { createEntryStore } from './entry-store.mjs';
import { purchaseOrderIndents } from './purchase-order-indents.mjs';
import { filterRegister, registerFilters } from './entry-register.mjs';
import { actionForRequest } from '../application-access/menu-policy.mjs';
import { businessDay } from './entry-rules.mjs';

const day = businessDay(), account = role => ({ site: 'Jayant', profile: roleKey(role), id: 'Jayant-' + roleKey(role) });
const maker = account('Site In-charge'), buyer = account('Procurement Executive');
const makeIndent = (store, litres = 1000, approve = true) => {
  const doc = store.write(randomUUID(), maker, { type: 'E1', action: 'Save indent', day, rev: 0, data: { litres, requiredBy: 0, reason: review.reasons[0] } });
  if (approve) store.approveIndent(doc.id, { sanctioned: litres, by: 'Approver' });
  return doc;
};
const makeOrder = (store, indent, kl) => store.write(randomUUID(), buyer, { type: 'E2', action: 'Submit', day, rev: 0,
  data: { indent, type: 'Bulk', supplier: review.supplier, depot: review.depot, basis: 'Delivered', kl, terms: 'Credit' } });
const approve = (store, order) => { while (order.status === 'Awaiting approval') order = store.write(order.id, account(order.result.approvals[order.stage]), { action: 'Approve', rev: order.rev }); return order; };
const offered = store => purchaseOrderIndents({ id: 'new', type: 'E2', site: 'Jayant', day, rev: 0, data: {} }, store.list('Jayant'), { ...buyer, selectedSite: 'Jayant' }).map(row => row.value);

test('1000 L indent with 900 L ordered: closing it takes it off the purchase order for good', t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  const store = createEntryStore(db), indent = makeIndent(store), order = makeOrder(store, indent.id, 0.9);
  assert.throws(() => store.closeIndent(indent.id, maker), /Purchase order .* is waiting for approval/);
  approve(store, order);
  assert.deepEqual(offered(store), [indent.id], '100 L are still offered');
  assert.throws(() => store.closeIndent(indent.id, buyer), /only the person who made it, an indent approver or a Diesel administrator/);
  const closed = store.closeIndent(indent.id, maker, { reason: ' Tank full ' });
  assert.deepEqual([closed.closed.approved, closed.closed.ordered, closed.closed.left, closed.closed.reason, closed.status], [1000, 900, 100, 'Tank full', 'Posted']);
  assert.deepEqual(offered(store), []);
  assert.throws(() => makeOrder(store, indent.id, 0.1), /is closed, so no purchase order can be made from it/);
  assert.equal(store.read(order.id, 'Jayant', buyer).status, 'Posted', 'the order already made stays');
  // Permanent: it is not closed twice, edited or deleted, even by an administrator.
  assert.throws(() => store.closeIndent(indent.id, maker, { admin: true }), /already closed/);
  assert.match(store.editRefusal(indent.id, maker, { admin: true }), /because it is closed/);
  assert.throws(() => store.remove(indent.id, maker, { admin: true }), /because it is closed/);
});

test('an indent with no order can be closed by an approver; it is listed as Close and no longer counts as open', t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  const store = createEntryStore(db), waiting = makeIndent(store, 500, false);
  assert.throws(() => store.closeIndent(waiting.id, maker), /not approved yet/);
  store.approveIndent(waiting.id, { sanctioned: 500, by: 'Approver' });
  store.closeIndent(waiting.id, buyer, { approver: true });
  const rows = store.list('Jayant');
  assert.deepEqual(filterRegister(rows, 'E1', registerFilters({ status: 'Close' })).map(row => row.id), [waiting.id]);
  assert.deepEqual(filterRegister(rows, 'E1', registerFilters({ status: 'Open' })), []);
  assert.equal(filterRegister(rows, 'E1', registerFilters({})).length, 1, 'a closed indent stays in the register');
  assert.equal(makeIndent(store, 200).result.otherOpenIndents, 0);
});

test('Close indent is on the page of an approved indent, asks first, and shows the indent as closed afterwards', async t => {
  assert.equal(actionForRequest('POST', '/entries/record/x1/close'), 'Edit', 'closing needs the Edit right');
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db), indent = makeIndent(store);
  const server = createLocalWorkspace(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const signIn = await fetch(origin + '/workspace/role', { method: 'POST', redirect: 'manual', headers: { Origin: origin }, body: new URLSearchParams({ role: maker.profile, site: 'Jayant', returnTo: '/entries/type/E1' }) });
  const Cookie = signIn.headers.get('set-cookie').split(';')[0], path = '/entries/record/' + indent.id;
  const read = async where => (await fetch(origin + where, { headers: { Cookie } })).text();
  const post = actor => fetch(origin + path + '/close', { method: 'POST', headers: { Origin: origin, Cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ actor, reason: '<b>Not needed' }) });
  const page = await read(path);
  assert.match(page, /data-indent-close-open[^>]*>Close indent<\/button><button[^>]*data-record-actions-open/);
  assert.match(page, /<dt>Left<\/dt><dd>1,000 litres<\/dd>[\s\S]*This cannot be undone[\s\S]*Close permanently/);
  assert.equal((await post('someone-else')).status, 403);
  assert.equal((await post(maker.id)).status, 200);
  assert.equal((await post(maker.id)).status, 422);
  const after = await read(path);
  assert.doesNotMatch(after, /data-indent-close-open/);
  assert.match(after, /<strong>Closed<\/strong> by [^<]*1,000 litres given up · &lt;b&gt;Not needed/);
  assert.match(await read('/entries/type/E1'), /status-pill draft">Closed</);
});
