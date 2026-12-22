import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import express from 'express';
import { registerIndentApproval } from './approval-routes.mjs';
import { botOf, grnKind, orderKind, paymentKind, transferKind } from './approval-kinds.mjs';
import { createTelegram } from './telegram.mjs';
import { createEntryStore } from '../entries/entry-store.mjs';
import { mayDispatchTransfer } from '../entries/site-transfer.mjs';

const token = '9000000002:' + 'B'.repeat(35);

test('Payment Advice and Inter Unit Transfer requests go out on the PO bot, each approver with their own OTP and a Reject button; one OTP approves', async t => {
  const shared = new DatabaseSync(':memory:'), app = express(), sent = [];
  const fetcher = async (url, options) => {
    const method = String(url).split('/').pop(), body = options.body instanceof FormData ? Object.fromEntries([...options.body].filter(([, value]) => typeof value === 'string')) : JSON.parse(options.body);
    sent.push({ method, ...body });
    return Response.json({ ok: true, result: method === 'getMe' ? { username: 'DieselPObot' } : { message_id: sent.length } });
  };
  const base = { db: shared, fetcher, publicOrigin: 'https://diesel.test', getProfile: async () => ({ login: 'admin', name: 'admin' }), isAdmin: () => true,
    startSignIn: response => response.redirect(303, '/pulse'), env: { DIESEL_PO_BOT_TOKEN: token } };
  let payments, transfers;
  const orders = registerIndentApproval(app, { ...base, alsoOnBot: () => [payments, transfers] }, { ...orderKind, alsoListed: phone => payments.listed(phone) ? ['Payment advices'] : [] });
  payments = registerIndentApproval(app, base, paymentKind);
  const siteApprovers = [{ name: 'Store Head', pulse_login: 'store.head', phone: '9000000099' }, { name: 'Site Boss', pulse_login: 'site.boss', phone: '9000000098' }];
  transfers = registerIndentApproval(app, base, { ...transferKind, approversFor: () => siteApprovers.map(row => ({ key: 'l' + row.pulse_login, ...row })) });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); shared.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const formPost = (path, fields) => fetch(origin + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields), headers: { Origin: 'https://diesel.test' } });
  const webhook = update => fetch(origin + '/telegram/po-approval', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': createTelegram(token).webhookSecret }, body: JSON.stringify(update) });

  // Two people on the Payment approver list; each links by sharing their number with the PO bot.
  assert.equal((await formPost('/payment-approvers', { name: 'Head Accounts', phone: '9000000011', pulseLogin: 'head.accounts' })).status, 303);
  assert.equal((await formPost('/payment-approvers', { name: 'Finance Director', phone: '9000000012', pulseLogin: 'finance.director' })).status, 303);
  assert.equal(payments.active(), true);
  for (const [chat, phone] of [[201, '+919000000011'], [202, '+919000000012'], [301, '+919000000099']])
    await webhook({ message: { chat: { id: chat, type: 'private' }, from: { id: chat }, contact: { user_id: chat, phone_number: phone } } });
  assert.match(sent.find(call => call.chat_id === 201 && call.method === 'sendMessage').text, /Linked\. Payment advices will come here/);

  const advice = { id: 'pa-1', rev: 2, type: 'E3', site: 'Jayant', day: '2026-12-14', number: 'CMLL/PAY/JOC/26-27/00007', createdBy: 'Accounts Exec',
    data: { location: 'CMPL Madhya Pradesh', references: [{}, {}] }, result: { supplier: 'SANDEEP GASOLENES', amount: 250000, tds: 250, net: 249750 } };
  sent.length = 0;
  assert.equal(await payments.requested(advice, []), 2);
  const letters = sent.filter(call => call.method === 'sendDocument');
  assert.deepEqual(letters.map(call => call.chat_id).sort(), ['201', '202']);
  const codes = Object.fromEntries(letters.map(call => [call.chat_id === '201' ? 'p9000000011' : 'p9000000012', /Your OTP: (\d{6})/.exec(call.caption)[1]]));
  assert.notEqual(codes.p9000000011, codes.p9000000012, 'each approver has their own OTP');
  assert.match(letters[0].caption, /^Payment advice CMLL\/PAY\/JOC\/26-27\/00007\nParty: SANDEEP GASOLENES\nAmount: Rs\. 2,50,000\.00 · TDS Rs\. 250\.00/);
  assert.match(letters[0].reply_markup, /pay:decline:pa-1/);

  // Any one approver's OTP approves it.
  const outcome = await payments.confirm('pa-1', 2, { p9000000012: codes.p9000000012 });
  assert.equal(outcome.approved, true);
  assert.equal(payments.decision('pa-1').by, 'Finance Director (OTP)');
  // An OTP works once.
  await assert.rejects(payments.confirm('pa-1', 2, { p9000000011: codes.p9000000011 }), /already approved/);

  // Three wrong tries lock an OTP until Resend.
  const second = { ...advice, id: 'pa-2' };
  await payments.requested(second, []);
  for (let i = 0; i < 3; i++) await payments.confirm('pa-2', 2, { p9000000011: '000000' === codes.p9000000011 ? '111111' : '000000' });
  const locked = await payments.confirm('pa-2', 2, { p9000000011: '123456' });
  assert.match(locked.problems.join(' '), /typed wrong 3 times/);

  // Reject on Telegram, through the PO bot's webhook: the reason returns the advice.
  sent.length = 0;
  await webhook({ callback_query: { id: 'r1', data: 'pay:decline:pa-2', message: { message_id: 4, chat: { id: 202 } } } });
  const ask = sent.find(call => call.method === 'sendMessage' && /Send the reason/.test(call.text));
  await webhook({ message: { message_id: 50, chat: { id: 202, type: 'private' }, from: { id: 202 }, text: 'Bill not received yet', reply_to_message: { message_id: sent.indexOf(ask) + 1 } } });
  assert.deepEqual([payments.waiting('pa-2').status, payments.waiting('pa-2').decided_by, payments.waiting('pa-2').reason], ['declined', 'Finance Director', 'Bill not received yet']);

  // Inter Unit Transfer: the giving site's approvers. Approving in Diesel counts as that approver's OTP.
  const request = { id: 'iut-1', rev: 1, type: 'E19', site: 'Majri', day: '2026-12-14', number: 'CMLL/IUT/MOB/26-27/00002', createdBy: 'Store Majri',
    data: { fromSite: 'Majri OC', toSite: 'Sasti OC', litres: 10000 }, result: {} };
  sent.length = 0;
  assert.equal(await transfers.requested(request, []), 1, 'only the linked approver gets it on Telegram');
  assert.match(sent.find(call => call.method === 'sendDocument').caption, /^Inter Unit Transfer request CMLL\/IUT\/MOB\/26-27\/00002\nMajri OC asks Sasti OC for 10,000 litres/);
  const iutCode = /Your OTP: (\d{6})/.exec(sent.find(call => call.method === 'sendDocument').caption)[1];
  assert.equal((await transfers.confirm('iut-1', 1, { 'lstore.head': iutCode })).approved, true, 'one of the two site approvers is enough');
});

test('a Payment Advice waits for approval before Treasury, and an Inter Unit Transfer approved with OTPs can be dispatched by the giving site', () => {
  const db = new DatabaseSync(':memory:'), store = createEntryStore(db, { holdPayment: () => true });
  const put = doc => db.prepare('INSERT INTO entry_review_docs(id,document) VALUES(?,?)').run(doc.id, JSON.stringify(doc));
  const base = { site: 'Jayant', day: '2026-12-14', rev: 1, maker: 'm', created: new Date().toISOString(), data: {}, number: 'N1' };
  put({ ...base, id: 'a', type: 'E3', status: 'Awaiting approval', result: { amount: 100 } });
  assert.equal(store.decidePayment('a', { status: 'approved', by: 'Head Accounts (OTP)' }), true);
  const approved = store.read('a', 'Jayant');
  assert.deepEqual([approved.status, approved.result.paymentApprovedBy, Boolean(approved.result.bankFileAt)], ['Awaiting Treasury', 'Head Accounts (OTP)', true]);
  put({ ...base, id: 'b', type: 'E3', status: 'Awaiting approval', result: { amount: 100 } });
  store.decidePayment('b', { status: 'declined', by: 'Finance Director', reason: 'Bill not received yet' });
  assert.equal(store.read('b', 'Jayant').status, 'Returned');

  const transfer = { ...base, id: 'c', type: 'E19', site: 'Majri', status: 'Requested', data: { fromSite: 'Majri OC', toSite: 'Sasti OC', litres: 10 }, result: {} };
  put(transfer);
  const giver = { site: 'Sasti', login: 'someone.at.sasti' };
  assert.equal(mayDispatchTransfer(giver, transfer, () => ['store.head']), true, 'the giving site dispatches without an approval');
  store.decideTransfer('c', { status: 'approved', by: 'Store Head (OTP)' });
  const ready = store.read('c', 'Majri');
  assert.equal(ready.result.otpApproval.by, 'Store Head (OTP)');
  assert.equal(mayDispatchTransfer(giver, ready, () => ['store.head']), true, 'after OTP approval the giving site dispatches');
});

test('a GRN waits for one OTP from the GRN approver list; approval posts it, a rejection returns it', async () => {
  const { grnKind } = await import('./approval-kinds.mjs');
  assert.equal(grnKind.approversPath, '/grn-approvers'); assert.equal(grnKind.makerMayNotApprove, true);
  assert.match(grnKind.summary({ number: 'CMLL/GRN/JOC/26-27/00009', day: '2026-12-21', site: 'Jayant', data: { supplier: 'NAYARA' }, result: { received: 30000 }, createdBy: 'Palash' }).caption, /GRN CMLL\/GRN\/JOC\/26-27\/00009[^]*30,000 litres/);
  const db = new DatabaseSync(':memory:'), store = createEntryStore(db, { holdGrn: () => true });
  const put = doc => db.prepare('INSERT INTO entry_review_docs(id,document) VALUES(?,?)').run(doc.id, JSON.stringify(doc));
  const base = { site: 'Jayant', day: '2026-12-14', rev: 1, maker: 'm', created: new Date().toISOString(), data: {}, number: 'N1', type: 'E7', status: 'Awaiting approval' };
  put({ ...base, id: 'g2', result: { moves: [] } });
  assert.equal(store.decideGrn('g2', { status: 'declined', by: 'Naresh (OTP)', reason: 'Check the dip' }), true);
  assert.equal(store.read('g2', 'Jayant').status, 'Returned');
  assert.equal(store.decideGrn('g2', { status: 'approved', by: 'x' }), false, 'only a GRN awaiting approval is decided');
});

test('a list with its own bot token sends, links and hears only on its own bot; the others stay on the PO bot', async t => {
  const own = '9000000003:' + 'C'.repeat(35), shared = new DatabaseSync(':memory:'), app = express(), sent = [];
  const fetcher = async (url, options) => {
    const [, bot, method] = /bot([^/]+)\/(\w+)$/.exec(String(url)), body = options.body instanceof FormData ? Object.fromEntries([...options.body].filter(([, value]) => typeof value === 'string')) : JSON.parse(options.body);
    sent.push({ bot, method, ...body });
    return Response.json({ ok: true, result: method === 'getMe' ? { username: bot === own ? 'DieselGRNbot' : 'DieselPObot' } : { message_id: sent.length } });
  };
  const base = { db: shared, fetcher, publicOrigin: 'https://diesel.test', getProfile: async () => ({ login: 'admin', name: 'admin' }), isAdmin: () => true,
    startSignIn: response => response.redirect(303, '/pulse'), env: { DIESEL_PO_BOT_TOKEN: token, DIESEL_GRN_BOT_TOKEN: own, DIESEL_PAYMENT_BOT_TOKEN: token } };
  let grns, payments;
  registerIndentApproval(app, { ...base, alsoOnBot: () => [grns, payments] }, orderKind);
  grns = registerIndentApproval(app, base, grnKind); payments = registerIndentApproval(app, base, paymentKind);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); shared.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const formPost = (path, fields) => fetch(origin + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields), headers: { Origin: 'https://diesel.test' } });
  const webhook = (path, secret, update) => fetch(origin + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': createTelegram(secret).webhookSecret }, body: JSON.stringify(update) });
  assert.deepEqual([grns.ownBot, payments.ownBot, grns.active()], [true, false, false], 'a bot without approvers holds nothing');
  assert.match(await (await fetch(origin + '/payment-approvers')).text(), /belongs to another Diesel bot, so the PO approval bot is still used/);
  assert.match(botOf(paymentKind, { DIESEL_PAYMENT_BOT_TOKEN: 'wrong' }).note, /does not look like a bot token/);
  assert.equal(botOf(paymentKind, {}).kind, paymentKind);

  await formPost('/grn-approvers', { name: 'Prahlad', phone: '9000000021', pulseLogin: 'prahlad' });
  const contact = { message: { chat: { id: 401, type: 'private' }, from: { id: 401 }, contact: { user_id: 401, phone_number: '+919000000021' } } };
  await webhook('/telegram/po-approval', token, contact);
  assert.equal(grns.people()[0].chat, null, 'linking the PO bot does not link the GRN bot');
  assert.equal((await webhook('/telegram/grn-approval', token, contact)).status, 403);
  await webhook('/telegram/grn-approval', own, contact);
  assert.equal(grns.people()[0].chat, '401');
  sent.length = 0;
  const grn = { id: 'g-1', rev: 1, type: 'E7', site: 'Jayant', day: '2026-12-22', number: 'CMLL/GRN/JOC/26-27/00001', createdBy: 'Store', data: {}, result: { received: 1000 } };
  assert.equal(await grns.requested(grn, []), 1);
  assert.ok(sent.length && sent.every(call => call.bot === own), 'the GRN goes out on its own bot');
  await webhook('/telegram/grn-approval', own, { callback_query: { id: 'q', data: 'grn:decline:g-1', message: { message_id: 1, chat: { id: 401 } } } });
  assert.ok(sent.some(call => /Send the reason/.test(call.text ?? '') && call.bot === own));
  assert.match(await (await fetch(origin + '/grn-approvers')).text(), /Telegram bot connected: <strong>@DieselGRNbot/);
});
