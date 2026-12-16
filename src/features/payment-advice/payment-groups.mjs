// Payment groups: the Telegram groups told when a payment advice is paid. The PO bot is added to a group and someone
// there sends /connect; a Diesel administrator then chooses the location the group is for. When Treasury confirms the
// UTR of an advice, each group of its location (and those for all locations) gets the message with the advice PDF.
// No OTP is ever sent to a group: OTPs go only to each approver's own chat.
import express from 'express';
import { indentPdf } from '../indent-approval/indent-pdf.mjs';
import { approverShell } from '../indent-approval/approver-page.mjs';
import { paymentKind } from '../indent-approval/approval-kinds.mjs';
import { locations, locationName } from '../entries/site-locations.mjs';
import { formatIndentNumber } from '../entries/indent-details.mjs';
import { istDate, istDateTime } from '../date-format/date-format.mjs';

export const paymentGroupsPath = '/payment-groups';
export const everyLocation = 'All locations';
const kind = { approversPath: '/po-approvers', register: ['/entries/payment-advice/to-pay', 'Payment advice · To pay'] };
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rupees = value => '₹ ' + Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = day => String(day ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');
const quietly = promise => promise.catch(() => null);

export function createPaymentGroups(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS payment_telegram_groups (chat_id TEXT PRIMARY KEY, title TEXT NOT NULL, location TEXT, connected_at TEXT NOT NULL, last_sent TEXT, last_problem TEXT)`);
  const all = () => db.prepare('SELECT * FROM payment_telegram_groups ORDER BY title COLLATE NOCASE').all();
  return {
    all,
    connect(chatId, title, now) {
      db.prepare('INSERT INTO payment_telegram_groups(chat_id,title,connected_at) VALUES(?,?,?) ON CONFLICT(chat_id) DO UPDATE SET title=excluded.title')
        .run(String(chatId), String(title || 'Telegram group').slice(0, 120), now);
    },
    place(chatId, location) {
      const place = String(location ?? '');
      if (place && place !== everyLocation && !locations.some(row => row.name === place)) throw Error('Choose a location from the list, or All locations.');
      db.prepare('UPDATE payment_telegram_groups SET location=? WHERE chat_id=?').run(place || null, String(chatId));
    },
    remove(chatId) { db.prepare('DELETE FROM payment_telegram_groups WHERE chat_id=?').run(String(chatId)); },
    // The groups told about a payment of this location.
    forLocation: location => all().filter(row => row.location && (row.location === everyLocation || row.location === location)),
    noted(chatId, sent, problem) { db.prepare('UPDATE payment_telegram_groups SET last_sent=?, last_problem=? WHERE chat_id=?').run(sent, problem ?? null, String(chatId)); },
  };
}

// The message for a paid advice: what was paid, to whom, how, and against what.
export function paidMessage(doc) {
  const r = doc.result ?? {}, d = doc.data ?? {}, number = formatIndentNumber(doc.number || '');
  const refs = (r.allocations ?? []).map(row => formatIndentNumber(row.number ?? '') + ' (' + rupees(row.amount) + ')').join(', ');
  return ['✅ Diesel payment done', 'Advice: ' + number + (r.onAccount ? ' (on account)' : ''), 'Vendor: ' + (r.supplier ?? d.party ?? ''),
    'Gross ' + rupees(r.amount) + (Number(r.tds) > 0 ? ' · TDS ' + rupees(r.tds) : ''), 'Paid: ' + rupees(r.net ?? r.amount) + (r.paymentMode ? ' (' + r.paymentMode + ')' : ''),
    'UTR: ' + (r.utr ?? ''), 'Paid on ' + dmy(r.paymentDate) + (r.paymentBank ? ' from ' + r.paymentBank : ''), refs && 'Against: ' + refs,
    'Location: ' + (d.location ?? doc.site), 'Saved by: ' + (doc.createdBy ?? '') + (r.paymentApprovedBy ? ' · Approved: ' + r.paymentApprovedBy : '') + (r.confirmedBy ? ' · UTR by: ' + r.confirmedBy : '')]
    .filter(Boolean).join('\n').slice(0, 1000);
}

export function registerPaymentGroups(app, { db, getProfile, isAdmin, startSignIn, publicOrigin, telegram, now = () => new Date().toISOString() }) {
  const store = createPaymentGroups(db);
  const bot = () => telegram?.();
  async function pdfOf(doc) {
    const summary = paymentKind.summary(doc), r = doc.result ?? {};
    const rows = [...summary.rows, ['UTR', r.utr ?? ''], ['Payment date', dmy(r.paymentDate)], ['Paying bank', r.paymentBank ?? ''], ['Payment voucher', r.paymentVoucher?.number ?? ''],
      ['Confirmed by', r.confirmedBy ?? '']];
    return indentPdf({ title: 'Payment advice · Paid', number: summary.number, rows, footer: 'Paid and closed ' + istDateTime(r.confirmedAt ?? now()) + ' IST · Diesel, Caliber Pulse' });
  }
  async function send(group, doc, caption) {
    const telegramBot = bot();
    if (!telegramBot) return false;
    const number = formatIndentNumber(doc.number || 'payment-advice');
    try {
      await telegramBot.sendDocument({ chatId: group.chat_id, bytes: await pdfOf(doc), fileName: number.replace(/[^\w-]+/g, '-') + '.pdf', caption });
      store.noted(group.chat_id, now(), null); return true;
    } catch (error) { store.noted(group.chat_id, group.last_sent, String(error?.message ?? error).slice(0, 160)); return false; }
  }
  // Telegram group messages for the PO bot: /connect records the group. Anything else in a group is left alone.
  async function update(body) {
    const message = body?.message, chat = message?.chat;
    if (!chat || !['group', 'supergroup'].includes(chat.type)) return false;
    if (typeof message.text === 'string' && /^\/connect(@\w+)?\b/.test(message.text.trim())) {
      store.connect(chat.id, chat.title, now());
      const placed = store.all().find(row => row.chat_id === String(chat.id))?.location;
      await quietly(bot()?.send('sendMessage', { chat_id: chat.id, text: placed ? 'This group gets Diesel payment notices for ' + placed + '.'
        : 'Connected to Diesel. A Diesel administrator now chooses the location this group is for, under Approvers › Payment groups. Payment notices then come here.' }) ?? Promise.resolve());
    }
    return true;
  }
  // Sends the paid advice to each group of its location. Never throws into the payment.
  async function paid(doc) {
    // Every location the advice paid at is told, each group once.
    const places = new Set([doc.data?.location ?? '', ...(doc.result?.allocations ?? []).map(row => row.site && locationName(row.site)).filter(Boolean)]);
    const groups = [...new Map([...places].flatMap(place => store.forLocation(place)).map(group => [group.chat_id, group])).values()];
    await Promise.all(groups.map(group => send(group, doc, paidMessage(doc))));
    return groups.length;
  }

  const admin = handler => async (request, response, next) => {
    try {
      const profile = await getProfile(request);
      if (!profile) return request.method === 'GET' ? startSignIn(response, paymentGroupsPath) : response.sendStatus(401);
      const name = profile.name || profile.login;
      if (!isAdmin(profile)) return response.status(403).type('html').send(approverShell(name, '<h1>Payment groups</h1><p role="alert">Only a Diesel administrator can choose which Telegram groups get payment notices. Ask an administrator.</p>', 'Payment groups', kind));
      if (request.method !== 'GET' && (request.get('origin') !== publicOrigin || request.get('sec-fetch-site') === 'cross-site')) return response.sendStatus(403);
      response.set('Cache-Control', 'no-store');
      await handler(request, response, name);
    } catch (error) { next(error); }
  };
  const show = (response, name, notice, bad) => {
    const groups = store.all(), places = [everyLocation, ...locations.map(row => row.name)];
    const rows = groups.map(group => `<tr><td><b>${esc(group.title)}</b><small> · ${esc(group.chat_id)}</small></td>
      <td><form method="post" action="${paymentGroupsPath}/place" class="group-place"><input type="hidden" name="chat" value="${esc(group.chat_id)}"><select name="location" aria-label="Location for ${esc(group.title)}"><option value="">Not chosen yet</option>${places.map(place => `<option${place === group.location ? ' selected' : ''}>${esc(place)}</option>`).join('')}</select><button>Save</button></form></td>
      <td>${group.last_problem ? `<span class="waiting">${esc(group.last_problem)}</span>` : group.last_sent ? '<span class="linked">Sent ' + esc(istDate(new Date(group.last_sent))) + '</span>' : '—'}</td>
      <td><form method="post" action="${paymentGroupsPath}/test"><input type="hidden" name="chat" value="${esc(group.chat_id)}"><button>Test send</button></form>
      <form method="post" action="${paymentGroupsPath}/remove"><input type="hidden" name="chat" value="${esc(group.chat_id)}"><button aria-label="Remove ${esc(group.title)}">Remove</button></form></td></tr>`).join('');
    response.status(bad ? 422 : 200).type('html').send(approverShell(name, `<h1>Payment groups</h1>
      <p>When Treasury confirms the UTR of a payment advice, the Telegram groups chosen below for its location get the payment with the advice as a PDF. OTPs never go to a group.</p>
      ${bot() ? '' : '<p class="bot off">The PO approval bot is not connected, so no group can be told yet. Add DIESEL_PO_BOT_TOKEN in the Diesel app settings.</p>'}
      ${notice ? `<p role="${bad ? 'alert' : 'status'}">${esc(notice)}</p>` : ''}
      <h2>How to add a group</h2><ol><li>In Telegram, add the PO approval bot to the group.</li><li>In the group, send <strong>/connect</strong>. The group appears below.</li><li>Choose its location and select <strong>Save</strong>. Use <strong>Test send</strong> to check.</li></ol>
      <h2>Groups (${groups.length})</h2>${groups.length ? `<table><thead><tr><th>Group</th><th>Location</th><th>Last message</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No group has sent /connect yet.</p>'}`, 'Payment groups', kind));
  };
  const form = express.urlencoded({ extended: false, limit: '2kb' });
  app.get(paymentGroupsPath, admin((_request, response, name) => show(response, name)));
  app.post(paymentGroupsPath + '/place', form, admin((request, response, name) => {
    try { store.place(request.body?.chat, request.body?.location); } catch (error) { return show(response, name, error.message, true); }
    response.redirect(303, paymentGroupsPath);
  }));
  app.post(paymentGroupsPath + '/remove', form, admin((request, response) => { store.remove(request.body?.chat); response.redirect(303, paymentGroupsPath); }));
  app.post(paymentGroupsPath + '/test', form, admin(async (request, response, name) => {
    const group = store.all().find(row => row.chat_id === String(request.body?.chat ?? ''));
    if (!group || !bot()) return show(response, name, 'The test was not sent: ' + (!bot() ? 'the PO approval bot is not connected.' : 'that group is no longer listed.'), true);
    try { await bot().send('sendMessage', { chat_id: group.chat_id, text: 'Test from Diesel: payment notices' + (group.location ? ' for ' + group.location : '') + ' will come to this group.' }); store.noted(group.chat_id, now(), null); show(response, name, 'Test sent to ' + group.title + '.'); }
    catch (error) { store.noted(group.chat_id, group.last_sent, String(error.message).slice(0, 160)); show(response, name, 'The test was not sent: ' + error.message + ' Check that the bot is still in the group.', true); }
  }));
  return { update, paid: doc => paid(doc).catch(() => 0), store };
}
