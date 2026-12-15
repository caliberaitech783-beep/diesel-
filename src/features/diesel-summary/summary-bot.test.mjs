import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import express from 'express';
import { createTelegram } from '../indent-approval/telegram.mjs';
import { dueKinds, indiaNow, registerSummaryBot } from './summary-bot.mjs';
import { periodOf, siteFigures, summaryText } from './summary-figures.mjs';

const token = '9000000003:' + 'C'.repeat(35);

test('the periods and times of the summaries', () => {
  assert.deepEqual(periodOf('daily', '2026-12-14'), { from: '2026-12-14', to: '2026-12-14' });
  assert.deepEqual(periodOf('weekly', '2026-12-14'), { from: '2026-12-07', to: '2026-12-13' }, 'Monday: the week before');
  assert.deepEqual(periodOf('fortnight', '2026-12-16'), { from: '2026-12-01', to: '2026-12-15' });
  assert.deepEqual(periodOf('fortnight', '2027-01-01'), { from: '2026-12-16', to: '2026-12-31' });
  assert.deepEqual(periodOf('monthly', '2027-01-01'), { from: '2026-12-01', to: '2026-12-31' });
  const settings = { daily: '20:00', weekly: '09:00', fortnight: '09:00', monthly: '09:00' };
  assert.deepEqual(dueKinds(settings, { day: '2026-12-14', time: '19:59', weekday: 1 }), ['weekly']);
  assert.deepEqual(dueKinds(settings, { day: '2027-02-01', time: '20:00', weekday: 1 }), ['daily', 'weekly', 'fortnight', 'monthly']);
  assert.deepEqual(indiaNow(new Date('2026-12-14T14:30:00Z')), { day: '2026-12-14', time: '20:00', weekday: 1 });
});

test('a site’s figures come from the Stock Statement movements and the saved entries', () => {
  const moves = [{ site: 'Majri', date: '2026-12-10', type: 'GRN', qty: 40000 }, { site: 'Majri', date: '2026-12-14', type: 'GRN', qty: 35000 },
    { site: 'Majri', date: '2026-12-14', type: 'Diesel Issue', qty: -800, party: 'DT-101' }, { site: 'Majri', date: '2026-12-14', type: 'Diesel Issue', qty: -600, party: 'EX-10' },
    { site: 'Majri', date: '2026-12-14', type: 'Internal Transfer Out', qty: -5000 }, { site: 'Majri', date: '2026-12-14', type: 'Internal Transfer In', qty: 5000 }];
  const docs = [{ type: 'E7', site: 'Majri', status: 'Posted', day: '2026-12-14', number: 'CMLL/GRN/MOB/26-27/00003', result: { shortage: 100, vehicle: 'MH34BZ3283' } },
    { type: 'E2', site: 'Majri', status: 'Awaiting approval', day: '2026-12-14' }, { type: 'E8', site: 'Majri', status: 'Posted', day: '2026-12-14', data: { passDate: '2026-12-14' }, result: { pbAmount: 3310450 } }];
  const f = siteFigures({ site: { site: 'Majri', name: 'Majri OC' }, from: '2026-12-14', to: '2026-12-14', moves, docs, limits: { days: 400, shortage: 50 } });
  assert.deepEqual([f.opening, f.inward, f.issued, f.closing, f.fills, f.vehicleCount], [40000, 35000, 1400, 73600, 2, 2]);
  assert.deepEqual(f.top, [['DT-101', 800], ['EX-10', 600]]);
  assert.deepEqual(f.shortages, ['100 L on CMLL/GRN/MOB/26-27/00003 (MH34BZ3283)']);
  assert.deepEqual(f.pending, [['POs to approve', 1]]);
  assert.equal(f.lowStock, true);
  const text = summaryText({ kind: 'daily', from: '2026-12-14', to: '2026-12-14', figures: [f] });
  assert.match(text, /^⛽ Diesel daily summary · 14-12-2026\n\n📍 Majri OC\nOpening 40,000 L\nReceived \+ 35,000 L\nIssued − 1,400 L \(2 fills · 2 vehicles\)\nClosing 73,600 L/);
  assert.match(text, /⚠ GRN shortage 100 L on CMLL\/GRN\/MOB\/26-27\/00003/);
  assert.match(text, /Bills passed ₹ 33,10,450\.00 \(1\)/);
});

test('people are listed by an administrator, link by sharing their number, and each summary goes once', async t => {
  const db = new DatabaseSync(':memory:'), app = express(), sent = [];
  const fetcher = async (url, options) => {
    const method = String(url).split('/').pop(), body = options.body instanceof FormData ? Object.fromEntries([...options.body].filter(([, value]) => typeof value === 'string')) : JSON.parse(options.body);
    sent.push({ method, ...body });
    return Response.json({ ok: true, result: { message_id: sent.length } });
  };
  const records = { everyEntry: () => [], stockMovements: () => [{ site: 'Majri', date: '2026-12-14', type: 'GRN', qty: 1000 }] };
  let clock = new Date('2026-12-14T14:31:00Z');
  const bot = registerSummaryBot(app, { db, env: { DIESEL_SUMMARY_BOT_TOKEN: token }, fetcher, publicOrigin: 'https://diesel.test', startSignIn: response => response.redirect(303, '/pulse'),
    getProfile: async () => ({ login: 'admin', name: 'Admin' }), isAdmin: () => true, liveStore: () => records, now: () => clock, every: 3_600_000 });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const formPost = (path, body) => fetch(origin + path, { method: 'POST', redirect: 'manual', body, headers: { Origin: 'https://diesel.test' } });
  const add = new URLSearchParams({ name: 'Ashish Thakur', phone: '9000000077', scope: 'Majri OC' }); add.append('kinds', 'daily'); add.append('kinds', 'weekly');
  assert.equal((await formPost('/summary-recipients', add)).status, 303);
  assert.match(await (await fetch(origin + '/summary-recipients')).text(), /<b>Ashish Thakur<\/b><\/td><td>9000000077<\/td><td>Majri OC<\/td>\s*<td><span class="sum-chip">Daily<\/span><span class="sum-chip">Weekly<\/span><\/td>\s*<td><span class="waiting">Not connected/);
  await fetch(origin + '/telegram/diesel-summary', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': createTelegram(token).webhookSecret },
    body: JSON.stringify({ message: { chat: { id: 55, type: 'private' }, from: { id: 55 }, contact: { user_id: 55, phone_number: '+919000000077' } } }) });
  assert.match(sent.at(-1).text, /Linked, Ashish Thakur\. Your diesel summaries \(Daily, Weekly\) will come here/);
  sent.length = 0;
  await bot.tick();
  assert.ok(sent.some(call => call.method === 'sendMessage' && /Diesel daily summary · 14-12-2026[^]*📍 Majri OC/.test(call.text)), 'Monday 8:01 PM: the daily summary');
  assert.ok(sent.some(call => call.method === 'sendMessage' && /Diesel weekly summary · 07-12-2026 to 13-12-2026/.test(call.text)), 'and the weekly one');
  assert.ok(sent.some(call => call.method === 'sendDocument'));
  sent.length = 0;
  clock = new Date('2026-12-14T15:00:00Z');
  await bot.tick();
  assert.equal(sent.length, 0, 'nothing goes twice');
});
