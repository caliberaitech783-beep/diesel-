import test from 'node:test';
import assert from 'node:assert/strict';
import { botLink, inviteTools, whatsappLink } from './invite.mjs';
import { approversPage } from './approver-page.mjs';
import { orderKind } from './approval-kinds.mjs';

test('the invite opens the right bot with Start, ready to copy or send on WhatsApp', () => {
  assert.equal(botLink('CaliberPOBot'), 'https://t.me/CaliberPOBot?start=diesel');
  assert.equal(botLink(''), '');
  assert.match(whatsappLink('98765 43210', 'Hi'), /^https:\/\/wa\.me\/919876543210\?text=Hi$/);
  assert.match(whatsappLink('', 'Hi'), /^https:\/\/wa\.me\/\?text=Hi$/);
  const cell = inviteTools({ username: 'CaliberPOBot', name: 'Ramesh', phone: '9876543210', purpose: 'purchase orders for your approval' });
  assert.match(cell, /Not connected yet/);
  assert.match(cell, /value="https:\/\/t\.me\/CaliberPOBot\?start=diesel"/);
  assert.match(cell, /class="invite-copy" data-copy="Hi Ramesh, please open this link in Telegram/);
  assert.match(cell, /href="https:\/\/wa\.me\/919876543210\?text=Hi%20Ramesh/);
  assert.doesNotMatch(cell, /style=|onclick/);
  assert.match(inviteTools({ username: '', name: 'Ramesh' }), /Waiting for Start in the bot/);
});

test('approver list shows the invite beside people who have not linked and the bot link at the top', () => {
  const page = approversPage({ name: 'Admin', kind: orderKind, bot: { configured: true, webhook: true, username: 'CaliberPOBot' },
    approvers: [{ id: 1, name: 'Ramesh', phone: '9876543210', pulse_login: 'ramesh' }, { id: 2, name: 'Sita', phone: '9876500000', pulse_login: 'sita', chat_id: '5', linked_at: '2026-12-16T06:00:00Z' }] });
  assert.match(page, /Link to send: <a class="bot-link" href="https:\/\/t\.me\/CaliberPOBot\?start=diesel"/);
  assert.equal((page.match(/class="invite-copy"/g) ?? []).length, 1);
  assert.match(page, /<script src="\/po-approvers\/assets\/invite\.js" defer><\/script>/);
  assert.match(page, /Linked<\/span> · 16-12-2026/);
});

test('a person linked to the PO bot before payment approvals existed counts for the payment list by their number', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { createIndentApprovalStore } = await import('./approval-store.mjs');
  const db = new DatabaseSync(':memory:');
  const orders = createIndentApprovalStore(db, 'po', { bot: 'DIESEL_PO_BOT_TOKEN' });
  orders.addApprover({ name: 'Siddharth', phone: '9755562298', pulseLogin: 'siddharthhoonka' }, 'Admin', '2026-12-01T00:00:00Z');
  orders.link('9755562298', '5551', '2026-12-01T00:00:00Z');
  db.exec('DELETE FROM telegram_contacts');
  // Linked only on the PO list (as before the contacts table): the next start of Diesel records the number for the bot.
  createIndentApprovalStore(db, 'po', { bot: 'DIESEL_PO_BOT_TOKEN' });
  const payments = createIndentApprovalStore(db, 'pay', { bot: 'DIESEL_PO_BOT_TOKEN' });
  payments.addApprover({ name: 'Siddharth', phone: '9755562298', pulseLogin: 'siddharthhoonka' }, 'Admin', '2026-12-16T00:00:00Z');
  assert.equal(payments.approvers()[0].chat_id, '5551');
});
