import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntriesRouter } from '../entries/routes.mjs';
import { businessDay } from '../entries/entry-rules.mjs';
import { roleKey } from '../entries/review-masters.mjs';
import { registerIndentApproval, indentWebhookPath } from './approval-routes.mjs';
import { createIndentApprovalStore, phoneKey } from './approval-store.mjs';
import { createIndentApproval, indentSummary } from './indent-approval.mjs';
import { createTelegram } from './telegram.mjs';

const token = '9000000001:' + 'A'.repeat(35);
const doc = (overrides = {}) => ({ id: randomUUID(), type: 'E1', rev: 1, number: 'cmll/joc/ind/26-27/001', site: 'Jayant OC', day: '2026-11-24',
  requester: { name: 'Ravi Kumar', empId: 'E001' }, data: { litres: 12000, priority: 'Urgent', requiredBy: 2, reason: 'Stock below minimum', remarks: 'Night shift' },
  result: {}, ...overrides });

// A Telegram that records every call and hands out message ids.
function fakeTelegram() {
  const calls = [];
  let nextId = 100;
  return { calls, webhookSecret: 'secret',
    send: async (method, body) => { const result = method === 'sendMessage' ? { message_id: nextId++ } : true; calls.push({ method, ...body, result }); return result; },
    sendDocument: async message => { calls.push({ method: 'sendDocument', ...message }); return { message_id: nextId++ }; },
    take() { return calls.splice(0); } };
}
function setup() {
  const db = new DatabaseSync(':memory:'), store = createIndentApprovalStore(db), telegram = fakeTelegram();
  let clock = Date.parse('2026-11-24T07:00:00Z');
  const approval = createIndentApproval({ store, telegram, now: () => new Date(clock += 60_000).toISOString() });
  store.addApprover({ name: 'Anil Sharma', phone: '+91 98765 43210', pulseLogin: 'anil' }, 'admin', '2026-11-24T06:00:00Z');
  store.addApprover({ name: 'Bina Rao', phone: '9123456780', pulseLogin: 'bina.rao' }, 'admin', '2026-11-24T06:00:00Z');
  const contact = (chat, phone, owner = chat) => approval.update({ message: { chat: { id: chat, type: 'private' }, from: { id: chat }, contact: { phone_number: phone, user_id: owner } } });
  const press = (chat, action, id, messageId = 1) => approval.update({ callback_query: { id: 'q', data: 'indent:' + action + ':' + id, message: { chat: { id: chat }, message_id: messageId } } });
  return { db, store, telegram, approval, contact, press };
}

test('the approver list takes a name, an Indian mobile and a Pulse username, once per mobile', () => {
  const store = createIndentApprovalStore(new DatabaseSync(':memory:'));
  const add = person => store.addApprover(person, 'admin', '2026-11-24T06:00:00Z');
  add({ name: 'Anil Sharma', phone: '+91-98765 43210', pulseLogin: 'anil' });
  assert.equal(phoneKey('+91 98765-43210'), '9876543210');
  assert.throws(() => add({ name: 'Other', phone: '09876543210', pulseLogin: 'other' }), /already on the list/);
  assert.throws(() => add({ name: 'X', phone: '9123456780', pulseLogin: 'x1' }), /name/);
  assert.throws(() => add({ name: 'Bina', phone: '12345', pulseLogin: 'bina' }), /10-digit/);
  assert.throws(() => add({ name: 'Bina', phone: '9123456780', pulseLogin: '' }), /Pulse username/);
  assert.deepEqual(store.approvers().map(person => [person.name, person.phone, person.pulse_login, person.chat_id]), [['Anil Sharma', '9876543210', 'anil', null]]);
  assert.equal(store.removeApprover(store.approvers()[0].id), true);
  assert.deepEqual(store.approvers(), []);
});

test('a person links Telegram only by sharing their own listed mobile number', async () => {
  const { store, telegram, approval, contact } = setup();
  await approval.update({ message: { chat: { id: 11, type: 'private' }, from: { id: 11 }, text: '/start' } });
  assert.equal(telegram.take()[0].reply_markup.keyboard[0][0].request_contact, true);
  await contact(11, '+919876543210', 99);
  assert.match(telegram.take()[0].text, /your own number/);
  await contact(12, '+917000000000');
  assert.match(telegram.take()[0].text, /not on the Diesel indent approver list/);
  await contact(11, '+919876543210');
  assert.match(telegram.take()[0].text, /^Linked, Anil Sharma/);
  assert.equal(store.approverByChat(11).name, 'Anil Sharma');
  await approval.update({ message: { chat: { id: -500, type: 'group' }, from: { id: 11 }, text: '/start' } });
  assert.deepEqual(telegram.take(), [], 'the bot answers in private chats only');
  assert.equal(store.linkedApprovers().length, 1);
});

test('a saved indent goes to every linked approver as a PDF, and the first decision stands', async () => {
  const { store, telegram, approval, contact, press } = setup();
  const indent = doc();
  assert.equal(await approval.requested(indent), 0, 'nobody has linked Telegram yet');
  assert.deepEqual(approval.decision(indent.id), { status: 'pending', label: 'Awaiting approval', detail: 'Waiting for an approver in Diesel' });
  await contact(11, '9876543210'); await contact(22, '9123456780'); telegram.take();

  assert.equal(await approval.requested(indent), 2);
  const sent = telegram.take().filter(call => call.method === 'sendDocument');
  assert.deepEqual(sent.map(call => call.chatId).sort(), ['11', '22']);
  assert.equal(sent[0].fileName, 'CMLL-JOC-IND-26-27-001.pdf');
  assert.equal(Buffer.from(sent[0].bytes).subarray(0, 5).toString(), '%PDF-');
  assert.equal(sent[0].caption, 'Diesel indent CMLL/JOC/IND/26-27/001\nSite: Jayant OC\nQuantity: 12,000 litres\nRequired: 26-11-2026\nRequested by: Ravi Kumar · E001');
  assert.deepEqual(sent[0].keyboard[0].map(button => button.callback_data), ['indent:approve:' + indent.id, 'indent:decline:' + indent.id]);
  assert.equal(approval.decision(indent.id).detail, 'Sent to 2 approvers on Telegram');

  await press(33, 'approve', indent.id);
  assert.match(telegram.take()[0].text, /not on the Diesel indent approver list/);
  assert.equal(store.request(indent.id).status, 'pending');

  // Approve asks for the sanction quantity first; nothing is decided until a valid quantity arrives.
  const text = (chat, words, to) => approval.update({ message: { chat: { id: chat, type: 'private' }, from: { id: chat }, text: words, ...(to ? { reply_to_message: { message_id: to } } : {}) } });
  await press(22, 'approve', indent.id);
  const ask = telegram.take().find(call => call.method === 'sendMessage');
  assert.match(ask.text, /Approving CMLL\/JOC\/IND\/26-27\/001 · requested 12,000 litres\.\nSend the sanction quantity in litres to approve\./);
  assert.equal(store.request(indent.id).status, 'pending');
  await text(22, 'ok');
  assert.match(telegram.take()[0].text, /Enter the sanction quantity as a number of litres/);
  await text(22, '10,000 litres');
  const closed = telegram.take();
  const edits = closed.filter(call => call.method === 'editMessageCaption');
  assert.equal(edits.length, 2, 'both copies lose their buttons');
  assert.ok(edits.every(call => /✅ Approved by Bina Rao · 24-11-2026.*\nSanctioned: 10,000 litres/.test(call.caption) && call.reply_markup.inline_keyboard.length === 0));
  assert.equal(closed.find(call => call.method === 'sendMessage').text, 'Approved CMLL/JOC/IND/26-27/001. Sanctioned 10,000 litres.');
  assert.equal(approval.decision(indent.id).label, 'Approved');
  assert.equal(approval.decision(indent.id).sanctioned, 10000);
  assert.match(approval.decision(indent.id).detail, /^by Bina Rao · .* · sanctioned 10,000 litres$/);
  await text(22, '500');
  assert.doesNotMatch(telegram.take()[0].text, /Approved/, 'a later number decides nothing');

  await press(11, 'decline', indent.id);
  assert.equal(telegram.take().find(call => call.method === 'answerCallbackQuery').text, 'Already approved by Bina Rao.');
  assert.equal(store.request(indent.id).status, 'approved');
  await press(11, 'approve', randomUUID());
  assert.match(telegram.take()[0].text, /no longer waiting/);
});

test('a decline may carry a reason, and an edited indent asks again', async () => {
  const { store, telegram, approval, contact, press } = setup();
  await contact(11, '9876543210'); await contact(22, '9123456780');
  const indent = doc();
  await approval.requested(indent); telegram.take();
  await press(11, 'decline', indent.id);
  const prompt = telegram.take().find(call => call.method === 'sendMessage');
  assert.match(prompt.text, /Reply to this message with a reason, or ignore it/);
  assert.equal(prompt.reply_markup.force_reply, true);
  assert.equal(approval.decision(indent.id).label, 'Declined');

  const reply = (chat, text, to) => approval.update({ message: { chat: { id: chat, type: 'private' }, from: { id: chat }, text, reply_to_message: { message_id: to } } });
  const { message_id } = prompt.result;
  await reply(22, 'Not mine to give', message_id);
  assert.equal(store.request(indent.id).reason, null, 'only the person who declined can give the reason');
  telegram.take();
  await reply(11, '  Tanker already ordered  ', message_id);
  const after = telegram.take();
  assert.equal(store.request(indent.id).reason, 'Tanker already ordered');
  assert.ok(after.filter(call => call.method === 'editMessageCaption').every(call => /Reason: Tanker already ordered/.test(call.caption)));
  assert.match(approval.decision(indent.id).detail, /Tanker already ordered$/);

  assert.equal(await approval.requested({ ...indent, rev: 2, data: { ...indent.data, litres: 9000 } }), 2);
  const again = telegram.take();
  assert.equal(again.filter(call => call.method === 'editMessageCaption' && /was edited/.test(call.caption)).length, 2);
  assert.match(again.find(call => call.method === 'sendDocument').caption, /9,000 litres/);
  assert.deepEqual([store.request(indent.id).status, store.request(indent.id).rev, store.request(indent.id).reason], ['pending', 2, null]);
});

test('the indent summary reads older and incomplete indents without failing', () => {
  const summary = indentSummary(doc({ requester: undefined, requestedBy: 'maker', data: { litres: 2, unit: 'KL', requiredBy: '2026-11-30' } }));
  assert.match(summary.caption, /Quantity: 2,000 litres\nRequired: 30-11-2026\nRequested by: maker/);
  assert.equal(new Map(summary.rows).get('Reason'), '');
});

test('administrators manage approvers, Telegram calls need the bot secret, and Entry shows the outcome', async t => {
  const shared = new DatabaseSync(':memory:'), entryDb = openDieselDatabase(':memory:');
  const telegramCalls = [];
  const fetcher = async (url, options) => {
    const method = String(url).split('/').pop();
    telegramCalls.push({ method, body: typeof options.body === 'string' ? JSON.parse(options.body) : Object.fromEntries(options.body) });
    return Response.json({ ok: true, result: method === 'getMe' ? { username: 'dieselindent_bot' } : { message_id: 500 + telegramCalls.length } });
  };
  const app = express();
  let login = 'admin';
  const approval = registerIndentApproval(app, { db: shared, fetcher, publicOrigin: 'https://diesel.test', env: { DIESEL_INDENT_BOT_TOKEN: token },
    getProfile: async () => login ? { login, name: login } : null, isAdmin: profile => profile.login === 'admin', startSignIn: response => response.redirect(303, '/pulse') });
  const maker = { id: 'maker', site: 'Jayant', profile: roleKey('Site In-charge') };
  app.use('/entries', (request, _response, next) => { request.dieselActor = { ...maker }; next(); }, createEntriesRouter(entryDb, { indentApproval: approval }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); shared.close(); entryDb.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = (path, body, headers = {}) => fetch(origin + path, { method: 'POST', redirect: 'manual', body, headers });
  const formPost = (path, fields, from = 'https://diesel.test') => post(path, new URLSearchParams(fields), { Origin: from });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(telegramCalls.find(call => call.method === 'setWebhook').body.allowed_updates, ['message', 'callback_query']);
  assert.equal(telegramCalls.find(call => call.method === 'setWebhook').body.url, 'https://diesel.test' + indentWebhookPath);

  assert.match(await (await fetch(origin + '/indent-approvers')).text(), /Telegram bot connected: <strong>@dieselindent_bot/);
  assert.equal((await formPost('/indent-approvers', { name: 'Anil Sharma', phone: '9876543210', pulseLogin: 'anil' }, 'https://elsewhere.test')).status, 403);
  assert.equal((await formPost('/indent-approvers', { name: 'Anil Sharma', phone: '9876543210', pulseLogin: 'anil' })).status, 303);
  const invalid = await formPost('/indent-approvers', { name: 'Anil Sharma', phone: '9876543210', pulseLogin: 'anil' });
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /already on the list/);
  assert.match(await (await fetch(origin + '/indent-approvers')).text(), /Anil Sharma<\/td><td>9876543210<\/td><td>anil<\/td>\s*<td><span class="waiting">/);
  login = 'someone';
  assert.equal((await fetch(origin + '/indent-approvers')).status, 403);
  assert.equal((await formPost('/indent-approvers', { name: 'Self Added', phone: '9000000009', pulseLogin: 'someone' })).status, 403);
  login = '';
  assert.equal((await fetch(origin + '/indent-approvers', { redirect: 'manual' })).status, 303);
  login = 'admin';

  const secret = createTelegram(token).webhookSecret;
  const hook = (update, given = secret) => post(indentWebhookPath, JSON.stringify(update), { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': given });
  assert.equal((await hook({ message: { chat: { id: 11, type: 'private' }, from: { id: 11 }, contact: { phone_number: '9876543210', user_id: 11 } } }, 'wrong')).status, 403);
  assert.equal((await hook({ message: { chat: { id: 11, type: 'private' }, from: { id: 11 }, contact: { phone_number: '9876543210', user_id: 11 } } })).status, 200);
  assert.match(await (await fetch(origin + '/indent-approvers')).text(), /<span class="linked">Linked<\/span>/);
  assert.equal((await hook({ unexpected: true })).status, 200);

  const id = randomUUID(), headers = { 'Content-Type': 'application/json' };
  const save = (rev, litres) => fetch(origin + '/entries/record/' + id, { method: 'POST', headers,
    body: JSON.stringify({ actor: 'maker', type: 'E1', rev, day: businessDay(), action: 'Save indent', site: 'Jayant', data: { litres, requiredBy: 3 } }) });
  telegramCalls.length = 0;
  assert.equal((await save(0, 100)).status, 200);
  await new Promise(resolve => setTimeout(resolve, 150));
  const document = telegramCalls.find(call => call.method === 'sendDocument');
  assert.equal(document.body.chat_id, '11');
  assert.match(document.body.caption, /^Diesel indent CMLL\/IND\/JOC\/\d\d-\d\d\/00001\nSite: Jayant\nQuantity: 100 litres/);
  assert.ok(document.body.document instanceof Blob);

  const list = await (await fetch(origin + '/entries/type/E1')).text();
  assert.match(list, /<span class="status-pill waiting">Awaiting approval<\/span>\s*<small class="approval-detail">Sent to 1 approver on Telegram<\/small> <a class="approval-edit" href="\/entries\/record\/[a-f0-9-]+">Edit<\/a>/);
  await hook({ callback_query: { id: 'q1', data: 'indent:decline:' + id, message: { chat: { id: 11 }, message_id: 1 } } });
  assert.match(await (await fetch(origin + '/entries/type/E1')).text(), /<span class="status-pill returned">Declined<\/span>\s*<small class="approval-detail">by Anil Sharma · /);
  assert.match(await (await fetch(origin + '/entries/record/' + id)).text(), /<span class="indent-approval is-declined"><strong>Declined<\/strong> by Anil Sharma/);
  assert.equal(approval.status().failures.length, 0);
});

test('without a bot token nothing is sent and indents stay Saved', async () => {
  const app = express(), shared = new DatabaseSync(':memory:');
  const approval = registerIndentApproval(app, { db: shared, env: {}, publicOrigin: 'https://diesel.test', getProfile: async () => null, isAdmin: () => false,
    startSignIn: () => {}, fetcher: async () => { throw Error('Telegram must not be called'); } });
  const indent = doc();
  assert.equal(await approval.requested(indent), null);
  assert.equal(approval.decision(indent.id), null);
  assert.equal(approval.status().bot.configured, false);
});

test('the administrator page says exactly why the bot is not connected, without showing the token', async t => {
  let reply = () => Response.json({ ok: false, error_code: 401 });
  const start = async env => {
    const app = express(), shared = new DatabaseSync(':memory:');
    registerIndentApproval(app, { db: shared, env, publicOrigin: 'https://diesel.test', getProfile: async () => ({ login: 'admin', name: 'Admin' }), isAdmin: () => true,
      startSignIn: () => {}, fetcher: async url => reply(String(url).split('/').pop()) });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.close(); shared.close(); });
    return () => fetch('http://127.0.0.1:' + server.address().port + '/indent-approvers').then(response => response.text());
  };
  const quoted = await (await start({ DIESEL_INDENT_BOT_TOKEN: '"' + token + '"' }))();
  assert.match(quoted, /does not look like a bot token. It is 48 characters and has quote marks around it/);
  assert.doesNotMatch(quoted, new RegExp(token.slice(12)));
  assert.match(await (await start({ DIESEL_INDENT_BOT_TOKEN: 'dieselindent' }))(), /12 characters and has no colon/);
  assert.match(await (await start({ DIESEL_INDENT_BOT_TOKEN: '9000000001:short' }))(), /16 characters; a token is about 46/);

  const page = await start({ DIESEL_INDENT_BOT_TOKEN: token });
  assert.match(await page(), /Telegram does not recognise the token/);
  reply = () => { throw Error('offline'); };
  assert.match(await page(), /could not reach Telegram just now/);

  // Telegram limiting the bot's name lookup must not stop the bot working: the webhook is what matters.
  const methods = [];
  reply = method => { methods.push(method); return method === 'getMe' ? Response.json({ ok: false, error_code: 429, description: 'Too Many Requests: retry after 32' })
    : Response.json({ ok: true, result: true }); };
  const limited = await start({ DIESEL_INDENT_BOT_TOKEN: token });
  assert.match(await limited(), /<p class="bot">Telegram bot connected<\/p>/);
  assert.deepEqual(methods, ['setWebhook', 'getMe']);
  await limited(); await limited();
  assert.deepEqual(methods, ['setWebhook', 'getMe'], 'a refused call is retried on Telegram’s timer, not on every page view');

  reply = method => Response.json(method === 'setWebhook' ? { ok: false, error_code: 429, description: 'Too Many Requests: retry after 32' } : { ok: true, result: { username: 'dieselindent_bot' } });
  const waiting = await (await start({ DIESEL_INDENT_BOT_TOKEN: token }))();
  assert.match(waiting, /Telegram has not accepted the connection yet. Details: Telegram refused setWebhook \(429\): Too Many Requests: retry after 32. Diesel has called Telegram 1 time since it started and retries by itself/);
  reply = method => Response.json({ ok: true, result: method === 'getMe' ? { username: 'dieselindent_bot' } : true });
  assert.match(await (await start({ DIESEL_INDENT_BOT_TOKEN: token }))(), /Telegram bot connected: <strong>@dieselindent_bot<\/strong> · Link to send: <a class=\"bot-link\" href=\"https:\/\/t\.me\/dieselindent_bot\?start=diesel\"/);
});

test('an approver at a computer decides inside Diesel, and only a listed Pulse username can', async () => {
  const { store, telegram, approval, contact, press } = setup();
  await contact(11, '9876543210'); await contact(22, '9123456780');
  const indent = doc();
  await approval.requested(indent); telegram.take();
  const bina = store.approverByLogin(' Bina.Rao ');
  assert.equal(bina.name, 'Bina Rao');
  assert.equal(store.approverByLogin('stranger'), undefined);
  await assert.rejects(approval.decide(indent.id, { decision: 'approve', sanctioned: '' }, bina), /Enter the sanction quantity/);
  assert.deepEqual(store.pending().map(request => request.doc), [indent.id]);
  const decided = await approval.decide(indent.id, { decision: 'approve', sanctioned: '15000.5' }, bina);
  assert.deepEqual([decided.status, decided.sanctioned, decided.decided_login], ['approved', 15000.5, 'bina.rao']);
  assert.equal(telegram.take().filter(call => call.method === 'editMessageCaption' && /Approved by Bina Rao[^]*Sanctioned: 15,000.5 litres/.test(call.caption)).length, 2, 'Telegram copies close too');
  await assert.rejects(approval.decide(indent.id, { decision: 'decline' }, bina), /Already approved by Bina Rao/);
  await press(11, 'approve', indent.id);
  assert.equal(telegram.take().find(call => call.method === 'answerCallbackQuery').text, 'Already approved by Bina Rao.');
  assert.deepEqual([store.pending().length, store.recent().length], [0, 1]);

  const second = { ...doc(), number: 'JOC/IND/26-27/002' };
  await approval.requested(second); telegram.take();
  const declined = await approval.decide(second.id, { decision: 'decline', reason: ' Stock is enough ' }, bina);
  assert.deepEqual([declined.status, declined.reason, declined.sanctioned], ['declined', 'Stock is enough', null]);
});

test('the approval page in Diesel opens only for listed approvers and takes the decision without a bot', async t => {
  const shared = new DatabaseSync(':memory:');
  const app = express();
  let login = 'admin';
  const approval = registerIndentApproval(app, { db: shared, env: {}, publicOrigin: 'https://diesel.test',
    getProfile: async () => login ? { login, name: login } : null, isAdmin: profile => profile.login === 'admin', startSignIn: response => response.redirect(303, '/pulse') });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); shared.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const formPost = (path, fields, from = 'https://diesel.test') => fetch(origin + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields), headers: { Origin: from } });
  const indent = doc();
  assert.equal(await approval.requested(indent), null, 'with no bot and no approver the indent stays Saved');
  assert.equal((await formPost('/indent-approvers', { name: 'Bina Rao', phone: '9123456780', pulseLogin: 'Bina.Rao' })).status, 303);
  assert.equal(await approval.requested(indent), 0);
  assert.equal(approval.decision(indent.id).detail, 'Waiting for an approver in Diesel');
  assert.deepEqual([approval.mayDecide('bina.rao'), approval.mayDecide('admin'), approval.mayDecide(undefined)], [true, false, false]);

  assert.equal((await fetch(origin + '/indent-approvals')).status, 403, 'an administrator who is not an approver does not get in');
  login = 'bina.rao';
  const page = await (await fetch(origin + '/indent-approvals')).text();
  assert.match(page, /Waiting \(1\)/);
  assert.match(page, /CMLL\/JOC\/IND\/26-27\/001<\/a>/);
  assert.match(page, /name="sanctioned" type="number"[^>]* placeholder="Requested 12,000"/);
  const fields = { doc: indent.id, decision: 'approve', sanctioned: '13000', back: '/entries/record/' + indent.id };
  assert.equal((await formPost('/indent-approvals/decide', fields, 'https://elsewhere.test')).status, 403);
  const refused = await formPost('/indent-approvals/decide', { ...fields, sanctioned: '' });
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /Enter the sanction quantity/);
  const done = await formPost('/indent-approvals/decide', fields);
  assert.deepEqual([done.status, done.headers.get('location')], [303, '/entries/record/' + indent.id]);
  assert.deepEqual([approval.decision(indent.id).label, approval.decision(indent.id).sanctioned], ['Approved', 13000]);
  assert.match(await (await fetch(origin + '/indent-approvals')).text(), /Waiting \(0\)[^]*Recently decided[^]*13,000 L/);
  login = 'stranger';
  assert.equal((await formPost('/indent-approvals/decide', fields)).status, 403);
});

test('purchase orders have their own approver list, bot and pages, and are approved without a quantity', async t => {
  const { orderKind } = await import('./approval-kinds.mjs');
  const shared = new DatabaseSync(':memory:');
  const app = express();
  let login = 'admin';
  const sent = [];
  const fetcher = async (url, options) => {
    const method = String(url).split('/').pop(), body = options.body instanceof FormData ? Object.fromEntries([...options.body].filter(([, value]) => typeof value === 'string')) : JSON.parse(options.body);
    sent.push({ method, ...body });
    return Response.json({ ok: true, result: method === 'getMe' ? { username: 'DieselPObot' } : { message_id: sent.length } });
  };
  const options = { db: shared, fetcher, publicOrigin: 'https://diesel.test', getProfile: async () => login ? { login, name: login } : null,
    isAdmin: profile => profile.login === 'admin', startSignIn: response => response.redirect(303, '/pulse') };
  const indents = registerIndentApproval(app, { ...options, env: {} });
  const orders = registerIndentApproval(app, { ...options, env: { DIESEL_PO_BOT_TOKEN: token } }, orderKind);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); shared.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const formPost = (path, fields) => fetch(origin + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields), headers: { Origin: 'https://diesel.test' } });
  const webhook = update => fetch(origin + '/telegram/po-approval', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': createTelegram(token).webhookSecret }, body: JSON.stringify(update) });

  assert.equal(orders.active(), true);
  assert.equal((await formPost('/po-approvers', { name: 'Asha Rao', phone: '9123456780', pulseLogin: 'asha.rao' })).status, 303);
  assert.deepEqual([orders.mayDecide('asha.rao'), indents.mayDecide('asha.rao')], [true, false], 'the two lists are separate');
  const page = await (await fetch(origin + '/po-approvers')).text();
  assert.match(page, /<h1>Purchase order approvers<\/h1>/);
  assert.match(page, /selects <strong>Save PO<\/strong>, each linked person below gets the purchase order as a PDF/);
  assert.doesNotMatch(page, /sanction quantity/);
  await webhook({ message: { chat: { id: 77, type: 'private' }, from: { id: 77 }, contact: { user_id: 77, phone_number: '+919123456780' } } });

  const po = { id: 'po-1', rev: 1, type: 'E2', site: 'Jayant', day: '2026-11-25', number: 'CMLL/CMP/PO/26-27/001', status: 'Awaiting approval', createdBy: 'Buyer',
    data: { supplier: 'SANDEEP GASOLENES', litres: 500, rateAfter: 92.5, basis: 'Delivered' } };
  sent.length = 0;
  assert.equal(await orders.requested(po, [po]), 1);
  const document = sent.find(call => call.method === 'sendDocument');
  assert.match(document.caption, /^Purchase order CMLL\/CMP\/PO\/26-27\/001\nLocation: CMPL Madhya Pradesh · Site: Jayant\nVendor: SANDEEP GASOLENES\nQuantity: 500 litres\nP\.O\. Amount: Rs\. 46,250\.00\nCreated by: Buyer\n\n🔑 Your OTP: \d{6}\nValid till .+ Give it to Buyer only if you approve this purchase order/);
  assert.match(document.reply_markup, /po:decline:po-1/);
  assert.doesNotMatch(document.reply_markup, /po:approve/, 'no Approve button: approving is giving the OTP');
  assert.deepEqual([orders.decision('po-1').label, orders.decision('po-1').detail], ['Waiting for OTP', 'Waiting for OTP from Asha Rao']);
  const code = /Your OTP: (\d{6})/.exec(document.caption)[1], wrong = code === '000000' ? '111111' : '000000';

  // The person who saved it types the OTP the approver gave them. A wrong one is refused; the right one approves.
  assert.match((await orders.confirm('po-1', 1, { p9123456780: wrong })).problems.join(' '), /OTP from Asha Rao is wrong/);
  await assert.rejects(orders.confirm('po-1', 2, { p9123456780: code }), /changed after the OTPs were sent/);
  assert.equal((await orders.confirm('po-1', 1, { p9123456780: code })).approved, true);
  assert.deepEqual([orders.decision('po-1').status, orders.decision('po-1').by], ['approved', 'Asha Rao (OTP)']);
  assert.ok(sent.some(call => call.method === 'editMessageCaption' && /✅ Approved by Asha Rao \(OTP\)/.test(call.caption) && !/Your OTP/.test(call.caption)), 'the OTP leaves the message');

  // Reject on Telegram asks for the reason first, and the reason returns the order.
  const rejected = { ...po, id: 'po-r', number: 'CMLL/CMP/PO/26-27/009' };
  await orders.requested(rejected, [rejected]);
  await webhook({ callback_query: { id: 'q2', data: 'po:decline:po-r', message: { message_id: 6, chat: { id: 77 } } } });
  assert.equal(orders.decision('po-r').status, 'pending', 'nothing is decided until the reason comes');
  const ask = sent.findLast(call => call.method === 'sendMessage' && /Send the reason/.test(call.text));
  await webhook({ message: { message_id: 90, chat: { id: 77, type: 'private' }, from: { id: 77 }, text: 'Rate too high', reply_to_message: { message_id: sent.indexOf(ask) + 1 } } });
  assert.deepEqual([orders.decision('po-r').status, orders.waiting('po-r').reason, orders.decision('po-r').label], ['declined', 'Rate too high', 'Declined']);

  // In Diesel: the list opens only for a listed approver, and a decline needs no quantity either.
  const second = { ...po, id: 'po-2', number: 'CMLL/CMP/PO/26-27/002' };
  await orders.requested(second, [second]);
  assert.equal((await fetch(origin + '/po-approvals')).status, 403);
  login = 'asha.rao';
  const list = await (await fetch(origin + '/po-approvals')).text();
  assert.match(list, /<h1>Purchase orders for my approval<\/h1>[^]*Waiting \(1\)[^]*CMLL\/CMP\/PO\/26-27\/002<\/a>/);
  assert.doesNotMatch(list, /name="sanctioned"/);
  const declined = await formPost('/po-approvals/decide', { doc: 'po-2', decision: 'decline', reason: 'Rate too high', back: '/entries/record/po-2' });
  assert.deepEqual([declined.status, declined.headers.get('location')], [303, '/entries/record/po-2']);
  assert.deepEqual([orders.waiting('po-2').status, orders.waiting('po-2').reason], ['declined', 'Rate too high']);

  // Taking an order back to edit withdraws its request.
  const third = { ...po, id: 'po-3', number: 'CMLL/CMP/PO/26-27/003' };
  await orders.requested(third, [third]); sent.length = 0;
  await orders.withdraw('po-3');
  assert.equal(orders.decision('po-3'), null);
  assert.ok(sent.some(call => call.method === 'editMessageCaption' && /being edited/.test(call.caption)));
});

test('Save PO asks the listed approvers, and their decision posts or returns the order in Entry', async t => {
  const { orderKind } = await import('./approval-kinds.mjs');
  const { createEntryStore } = await import('../entries/entry-store.mjs');
  const { review } = await import('../entries/review-masters.mjs');
  const shared = new DatabaseSync(':memory:'), entryDb = openDieselDatabase(':memory:');
  const app = express();
  const orders = registerIndentApproval(app, { db: shared, env: {}, publicOrigin: 'https://diesel.test',
    getProfile: async () => ({ login: 'admin', name: 'admin' }), isAdmin: () => true, startSignIn: response => response.redirect(303, '/pulse') }, orderKind);
  let role = 'Procurement Executive', login = 'buyer';
  const actor = name => ({ id: 'Jayant-' + roleKey(name), site: 'Jayant', profile: roleKey(name) });
  app.use('/entries', (request, _response, next) => { request.dieselActor = { ...actor(role), login }; next(); }, createEntriesRouter(entryDb, { orderApproval: orders }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); shared.close(); entryDb.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const write = (id, body) => fetch(origin + '/entries/record/' + id, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: actor(role).id, ...body }) });
  const formPost = (path, fields) => fetch(origin + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields), headers: { Origin: 'https://diesel.test' } });
  const store = createEntryStore(entryDb), day = businessDay();
  let indent = store.write(randomUUID(), actor('Site In-charge'), { type: 'E1', rev: 0, day, action: 'Submit', data: { litres: 5000, requiredBy: 0, remarks: 'x' } });
  while (indent.status === 'Awaiting approval') indent = store.write(indent.id, actor(indent.result.approvals[indent.stage]), { action: 'Approve', rev: indent.rev });
  const data = { indent: indent.id, type: 'Bulk', supplier: review.supplier, depot: 'IOCL', basis: 'Delivered', terms: 'Credit', undersigned: 'Buyer', transactionType: 'Intra State',
    supplyNature: 'Non-GST Supplies', loadingOnGross: 'Yes', litres: 1000, rateBefore: 93, rateAfter: 92.5, tolerance: 0, shortageFrom: 'Vendor', shortageMethod: 'None' };
  await formPost('/po-approvers', { name: 'Asha Rao', phone: '9123456780', pulseLogin: 'asha.rao' });

  const id = randomUUID();
  const saved = await write(id, { type: 'E2', action: 'Submit', rev: 0, day, data });
  assert.equal(saved.status, 200, await saved.clone().text());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(orders.decision(id).label, 'Waiting for OTP');
  // The person who saved it sees one OTP box per approver, and a wrong OTP is refused with the reason.
  const makerPage = await (await fetch(origin + '/entries/record/' + id)).text();
  assert.match(makerPage, /Enter an OTP to approve[^]*Asha Rao[^]*data-otp-key="p9123456780"[^]*Confirm OTP[^]*Resend OTP/);
  const otpPost = (step, body) => fetch(origin + '/entries/record/' + id + '/otp/' + step, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: actor(role).id, ...body }) });
  const refused = await otpPost('confirm', { codes: { p9123456780: '12345' } });
  assert.deepEqual([refused.status, (await refused.json()).error], [422, 'The OTP from Asha Rao must be 6 digits. Still waiting for: Asha Rao.']);
  // The review roles can no longer approve it; only the list can.
  role = 'Head – Procurement';
  const byRole = await write(id, { action: 'Approve', rev: store.read(id, 'Jayant').rev });
  assert.equal(byRole.status, 422);
  assert.match((await byRole.json()).error, /people on the purchase order approver list/);
  login = 'asha.rao';
  assert.match(await (await fetch(origin + '/entries/record/' + id)).text(), /Approve this purchase order/);
  login = 'someone';
  assert.doesNotMatch(await (await fetch(origin + '/entries/record/' + id)).text(), /Approve this purchase order/);

  // Declined: back with its maker, who saves it again for a fresh request.
  await orders.requested({ id, rev: 1, type: 'E2', site: 'Jayant', day, number: 'x', data }, []);
  shared.prepare("UPDATE po_approval_requests SET status='declined', decided_by='Asha Rao', reason='Rate too high', decided_at=? WHERE doc=?").run(new Date().toISOString(), id);
  role = 'Procurement Executive'; login = 'buyer';
  assert.match(await (await fetch(origin + '/entries/type/E2')).text(), /Declined/);
  let po = store.read(id, 'Jayant');
  assert.equal(po.status, 'Returned');
  const again = await write(id, { type: 'E2', action: 'Submit', rev: po.rev, day, data });
  assert.equal(again.status, 200, await again.clone().text());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(orders.decision(id).status, 'pending');

  // Approved: posted, and final.
  shared.prepare("UPDATE po_approval_requests SET status='approved', decided_by='Asha Rao', decided_at=? WHERE doc=?").run(new Date().toISOString(), id);
  const page = await (await fetch(origin + '/entries/record/' + id)).text();
  po = store.read(id, 'Jayant');
  assert.deepEqual([po.status, po.result.approvedBy], ['Posted', 'Asha Rao']);
  assert.match(page, /<strong><span class="status-pill posted">Approved<\/span><\/strong>/);
  assert.doesNotMatch(page, /value="Edit"/);
  assert.equal((await write(id, { action: 'Edit', rev: po.rev })).status, 422);
});

test('an edited indent goes to Telegram again saying what was approved, what changed and what is asked now', () => {
  const edited = doc({ data: { litres: 12000, requiredBy: 3, reason: 'Operational demand', sanctionQuantity: 20000 },
    result: { litres: 12000, editedBy: 'Praful', editedAt: '2026-12-18T11:40:00.000Z',
      previous: { litres: 10000, sanctioned: 15000, approvedBy: 'Suyog', approvedAt: '2026-12-18T10:30:00.000Z', requiredDate: '2026-11-26', reason: 'Operational demand', remarks: '' } } });
  const { caption, rows } = indentSummary(edited);
  assert.match(caption, /^✏️ Diesel indent .* · EDITED, approve again/);
  assert.match(caption, /Earlier\nRequested: 10,000 litres\nApproved by Suyog · .*\nSanctioned: 15,000 litres \(5,000 L more than requested\)/);
  assert.match(caption, /Changed by Praful on .*\nQuantity: 10,000 litres → 12,000 litres\nSanction quantity \(proposed\): 15,000 litres → 20,000 litres/);
  assert.match(caption, /Now asked\nQuantity: 12,000 litres\nSanction proposed: 20,000 litres \(8,000 L more than requested\)/);
  assert.match(caption, /The earlier approval no longer stands\.$/);
  assert.ok(new Map(rows).has('Earlier'));
});
