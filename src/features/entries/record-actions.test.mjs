import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { roleKey, review } from './review-masters.mjs';
import { openDieselDatabase } from '../../data/database.mjs';
import { createLocalWorkspace } from '../local-workspace/app.mjs';
import { createEntryStore } from './entry-store.mjs';
import { businessDay } from './entry-rules.mjs';

const day = businessDay(), buyer = roleKey('Procurement Executive');

test('every saved record has Edit / Delete in a small window; only the last stage of a chain can be edited or deleted', async t => {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db);
  const account = (site, role) => ({ site, profile: roleKey(role), id: site + '-' + roleKey(role) });
  const indent = store.write(randomUUID(), account('Jayant', 'Site In-charge'), { type: 'E1', action: 'Save indent', day, rev: 0, data: { litres: 500, requiredBy: 0, reason: review.reasons[0] } });
  store.approveIndent(indent.id, { sanctioned: 500, by: 'Approver' });
  let order = store.write(randomUUID(), account('Jayant', 'Procurement Executive'), { type: 'E2', action: 'Submit', day, rev: 0,
    data: { indent: indent.id, type: 'Bulk', supplier: review.supplier, depot: review.depot, basis: 'Delivered', kl: 0.5, terms: 'Credit' } });
  while (order.status === 'Awaiting approval') order = store.write(order.id, account('Jayant', order.result.approvals[order.stage]), { action: 'Approve', rev: order.rev });
  const server = createLocalWorkspace(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const signIn = await fetch(origin + '/workspace/role', { method: 'POST', redirect: 'manual', headers: { Origin: origin }, body: new URLSearchParams({ role: buyer, site: 'Jayant', returnTo: '/entries/new/E4' }) });
  const cookie = signIn.headers.get('set-cookie').split(';')[0], me = 'Jayant-' + buyer;
  const post = (path, body) => fetch(origin + path, { method: 'POST', headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const schedule = randomUUID();
  assert.equal((await post('/entries/record/' + schedule, { actor: me, type: 'E4', action: 'Submit', day, rev: 0, data: { po: order.id, location: 'CMPL Madhya Pradesh', litres: 200,
    deliveryDate: day, deliveryLocation: 'Jayant OC', item: review.item, vehicleNo: 'MH34BZ4428', transporter: 'SANDEEP GASOLENES' } })).status, 200);

  // The last stage (the schedule) offers Edit and Delete; the purchase order it was made from says why it cannot.
  const page = await (await fetch(origin + '/entries/record/' + schedule, { headers: { Cookie: cookie } })).text();
  assert.match(page, /<div class="page-tools"><button type="button" class="page-tool" data-record-actions-open/);
  assert.doesNotMatch(page, /data-new-entry/, 'a schedule is made from its purchase order');
  assert.match(page, /<dialog class="ds-actions record-actions" id="record-actions"[\s\S]*data-record-edit>Edit<\/button><button type="button" class="danger" data-record-delete>Delete/);
  const orderPage = await (await fetch(origin + '/entries/record/' + order.id, { headers: { Cookie: cookie } })).text();
  assert.match(orderPage, /data-record-actions-why>The Purchase order [^<]* was not changed because the Delivery \/ Diversion Schedule [^<]* was made from it/);
  assert.match(orderPage, /data-record-edit disabled>Edit/);
  // A new blank form of the same module, by its button or Ctrl + A.
  assert.match(orderPage, /action="\/entries\/start\/E2"><button class="page-tool" data-new-entry title="Start a new [^"]*\(Ctrl \+ A\)"/);
  const blank = await fetch(origin + '/entries/start/E2', { method: 'POST', redirect: 'manual', headers: { Origin: origin, Cookie: cookie } });
  assert.deepEqual([blank.status, blank.headers.get('location')], [303, '/entries/new/E2']);
  const refused = await post('/entries/record/' + order.id + '/delete', { actor: me, reason: 'Wrong entry' });
  assert.equal(refused.status, 422);
  assert.match((await refused.json()).error, /was made from it\. Delete that later entry first/);

  // Delete the last stage; then the purchase order becomes the last stage and can be changed.
  const deleted = await post('/entries/record/' + schedule + '/delete', { actor: me, reason: 'Wrong entry' });
  assert.equal(deleted.status, 200);
  assert.equal(store.whereIs(schedule), undefined);
  const after = await (await fetch(origin + '/entries/record/' + order.id, { headers: { Cookie: cookie } })).text();
  assert.doesNotMatch(after, /data-record-actions-why/);
});
