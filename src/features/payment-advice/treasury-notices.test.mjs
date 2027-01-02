import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import express from 'express';
import { registerPaymentGroups, treasuryNotice } from './payment-groups.mjs';

const advice = (status, result = {}) => ({ id: 'a1', type: 'E3', status, site: 'Sasti', number: 'CMLL/E3/SOC/26-27/00007', data: { location: 'CMPL Chandrapur', party: 'ABC Fuels' },
  result: { supplier: 'ABC Fuels', amount: 1000, net: 990, paymentApprovedBy: 'Akshay Dixit', bankFileAt: '2026-12-29T08:00:00.000Z', ...result } });

test('the Treasury people are told on Telegram when an advice reaches their step, each once', async () => {
  const db = new DatabaseSync(':memory:'), sent = [], chats = { 9000000001: 'c-vinod', 9000000003: 'c-suraj' };
  const groups = registerPaymentGroups(express(), { db, publicOrigin: 'https://diesel.test', getProfile: async () => null, isAdmin: () => false, startSignIn: () => {},
    telegram: () => ({ send: async (method, body) => { sent.push([method, body.chat_id, body.text]); } }), contactChat: phone => chats[phone] ?? null });
  const waiting = advice('Awaiting Treasury');
  assert.equal(await groups.waiting(waiting), 0, 'nobody has a number saved yet');
  groups.notices.set('vinodjaiswal', '+91 90000 00001', 'Admin', 'now'); groups.notices.set('himanshudomkundwar', '9000000002', 'Admin', 'now'); groups.notices.set('surajmoon', '9000000003', 'Admin', 'now');
  assert.throws(() => groups.notices.set('someone', '9000000009', 'Admin', 'now'), /Treasury people/); assert.throws(() => groups.notices.set('surajmoon', '123', 'Admin', 'now'), /10-digit/);
  assert.ok(groups.listed('9000000001')); assert.equal(groups.listed('9000000009'), false);
  // Vinod is linked, Himanshu has not shared his number with the bot, and Suraj Moon is told whom to ask.
  assert.equal(await groups.waiting(waiting), 2);
  assert.deepEqual(sent.map(row => row.slice(0, 2)), [['sendMessage', 'c-vinod'], ['sendMessage', 'c-suraj']]);
  assert.match(sent[1][2], /^✅ Payment advice approved by Akshay Dixit\nAdvice: .*00007\nVendor: ABC Fuels\nNet to pay: ₹ 990\.00\nLocation: CMPL Chandrapur\n\nNext step: please ask Himanshu Domkundwar or Vinod Jaiswal to give the Treasury approval\. You do not have to do anything in Diesel yet\.$/);
  assert.match(treasuryNotice(advice('Awaiting Treasury', { paymentApprovedBy: 'Naresh Pittalwar (in Diesel)' }), 'x', { follow: true }), /approved by Naresh Pittalwar\n/);
  assert.match(sent[0][2], /waiting for your Treasury approval\nAdvice: .*00007\nVendor: ABC Fuels\nNet to pay: ₹ 990\.00\nLocation: CMPL Chandrapur\nApproved by: Akshay Dixit\n.*\nhttps:\/\/diesel\.test\/entries\/record\/a1$/);
  assert.equal(await groups.waiting(waiting), 0, 'the same step is not told twice');
  chats[9000000002] = 'c-himanshu';
  assert.equal(await groups.waiting(waiting), 1, 'one who links later is still told'); assert.equal(sent.at(-1)[1], 'c-himanshu');
  const approved = advice('Awaiting payment', { treasuryApprovedBy: 'Vinod Jaiswal', treasuryApprovedAt: '2026-12-29T09:00:00.000Z', treasuryPlan: { mode: 'NEFT', bank: 'HDFC CA' } });
  assert.equal(await groups.waiting(approved), 1); assert.equal(sent.at(-1)[1], 'c-suraj');
  assert.match(sent.at(-1)[2], /^🔔 Your turn: payment advice ready for you\nVinod Jaiswal has given the Treasury approval\.\n[\s\S]*Payment: NEFT from HDFC CA\n\nNext step: open Diesel, give the final approval and save the payment:\nhttps:/);
  // Sent back and approved again: a new approval is told again. A paid advice tells nobody.
  assert.equal(await groups.waiting(advice('Awaiting Treasury', { bankFileAt: '2026-12-30T08:00:00.000Z' })), 3);
  assert.equal(await groups.waiting(advice('Posted')), 0);
  assert.equal(treasuryNotice(approved, 'x').includes('UTR'), false);
});

test('a notice that Telegram refuses is tried again the next time', async () => {
  const db = new DatabaseSync(':memory:'); let fail = true, count = 0;
  const groups = registerPaymentGroups(express(), { db, publicOrigin: 'https://diesel.test', getProfile: async () => null, isAdmin: () => false, startSignIn: () => {},
    telegram: () => ({ send: async () => { if (fail) throw Error('blocked'); count += 1; } }), contactChat: () => 'chat' });
  groups.notices.set('surajmoon', '9000000003', 'Admin', 'now');
  const doc = advice('Awaiting payment', { treasuryApprovedAt: 't' });
  assert.equal(await groups.waiting(doc), 0); fail = false; assert.equal(await groups.waiting(doc), 1); assert.equal(count, 1);
});
