import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntriesRouter } from './routes.mjs';
import { roleKey } from './review-masters.mjs';

// The live site: assigned people and approved opening stock, so each role opens only its own kinds of entry.
test('on the live site the Dashboard gives every role the same figures', async () => {
  const db = openDieselDatabase(':memory:'), app = express();
  const opening = { get: () => null, approved: () => [] };
  app.use((req, _res, next) => {
    const profile = roleKey(decodeURIComponent(req.get('x-role')));
    req.dieselActor = { id: 'u', name: 'U', site: 'Jayant', profile, hosted: true, siteEntryTypes: ['E7', 'E11'], assignments: [{ site: 'Jayant', profile, key: 'Jayant.' + profile }], businessDay: '2026-12-22' };
    next();
  });
  app.use('/entries', createEntriesRouter(db, { hosted: true, assigned: true, opening, siteFor: () => null }));
  const put = doc => db.prepare('INSERT INTO entry_review_docs(id,document) VALUES(?,?)').run(doc.id, JSON.stringify({ site: 'Jayant', rev: 2, status: 'Posted', maker: 'someone', ...doc }));
  put({ id: 'g1', type: 'E7', day: '2026-12-05', number: 'CMLL/GRN/JOC/26-27/00001', created: '2026-12-05T01:00:00Z', data: { receivingSite: 'Jayant OC', supplier: 'BPCL', storage: [{ storage: 'B1', litres: 20000 }] },
    result: { accepted: 20000, received: 20000, invoiceLitres: 20100, shortage: 100, value: 2200000, landedRate: 112, landedCost: 2240000 } });
  put({ id: 'f1', type: 'E11', day: '2026-12-10', number: 'CMLL/DIR/JOC/26-27/00001', created: '2026-12-10T01:00:00Z', data: { location: 'Jayant OC', storage: 'B1', vehicle: 'V1', litres: 8000, shift: 'Morning' },
    result: { litres: 8000, value: 896000, rate: 112, lots: [{ ref: 'CMLL/GRN/JOC/26-27/00001', date: '2026-12-05', rate: 112, take: 8000 }] } });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const get = (path, role) => fetch('http://127.0.0.1:' + server.address().port + path, { headers: { 'x-role': encodeURIComponent(role) } });
  const cards = html => [...html.matchAll(/data-dash-item="([^"]+)"[^>]*><span class="kpi-top">[^]*?<strong class="kpi-value">([^]*?)<\/strong>(?:<b class="kpi-worth">([^<]*)<\/b>)?/g)].map(([, name, value, worth]) => [name, value.replace(/<[^>]+>/g, ' ').trim(), worth ?? '']);
  try {
    for (const role of ['Site In-charge', 'Project Manager', 'Director / CMD', 'CFO', 'Treasury', 'Accounts Executive', 'Head – Accounts', 'Head – Procurement', 'Procurement Executive', 'Site Store', 'Bowser operator']) {
      const response = await get('/entries/dashboard?from=2026-12-01&to=2026-12-22', role);
      assert.equal(response.status, 200, role);
      assert.deepEqual(cards(await response.text()), [['Diesel Opening', '0.0 KL', '₹ 0.00 lakh'], ['Diesel Received', '20.0 KL', '₹ 22.40 lakh'], ['Diesel Issued', '8.0 KL', '₹ 8.96 lakh'],
        ['Closing Stock', '12.0 KL', '₹ 13.44 lakh'], ['Shortage', '100 L', ''], ['Days of Cover', '19.5 days', '']], role);
    }
    // What a role may open has not changed.
    assert.equal((await get('/entries/type/E7', 'Director / CMD')).status, 403);
    const refused = await get('/entries/record/g1', 'Director / CMD');
    assert.equal(refused.status, 404);
    assert.match(await refused.text(), /does not open this kind of entry/);
  } finally { server.close(); server.closeAllConnections?.(); db.close(); }
});
