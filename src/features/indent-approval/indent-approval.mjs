import { formatIndentDate, formatIndentNumber, indentDueDate, indentFormData } from '../entries/indent-details.mjs';
import { indentPdf } from './indent-pdf.mjs';
import { indentKind } from './approval-kinds.mjs';
import { istDateTime } from '../date-format/date-format.mjs';

const istTime = { format: istDateTime };
const when = stamp => istTime.format(new Date(stamp)) + ' IST';
// An OTP request has one button, Reject: approving is done by giving the OTP to the person who saved the entry.
const buttons = (kind, doc) => kind.otp ? [[{ text: '❌ Reject', callback_data: kind.callback + ':decline:' + doc }]]
  : [[{ text: '✅ Approve', callback_data: kind.callback + ':approve:' + doc }, { text: '❌ Decline', callback_data: kind.callback + ':decline:' + doc }]];
const clock = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });

// The indent as the rows of its PDF and the caption under it.
export function indentSummary(doc) {
  const data = indentFormData(doc), number = formatIndentNumber(doc.number);
  const requester = doc.requester ? doc.requester.name + ' · ' + doc.requester.empId : doc.requestedBy ?? '';
  const litres = Number(data.litres);
  const quantity = Number.isFinite(litres) ? litres.toLocaleString('en-IN') + ' litres' : '';
  const due = formatIndentDate(indentDueDate({ ...doc, data }));
  const rows = [['Indent number', number], ['Indent date', formatIndentDate(doc.day)], ['Site / location', doc.site], ['Requested by', requester],
    ['Item', doc.indentItem?.name ?? doc.result?.item ?? 'Diesel'], ['Quantity', quantity], ...(Number(data.sanctionQuantity) > 0 ? [['Sanction quantity (proposed)', Number(data.sanctionQuantity).toLocaleString('en-IN') + ' litres']] : []),
    ['Required date', due], ['Reason', data.reason ?? ''], ['Remarks', data.remarks ?? '']];
  const previous = doc.result?.previous;
  if (previous) return { number, ...editedSummary(doc, { number, data, litres, due, requester, rows }), litres: Number.isFinite(litres) && litres > 0 ? litres : null };
  const caption = ['Diesel indent ' + number, 'Site: ' + doc.site, 'Quantity: ' + quantity,
    due && 'Required: ' + due, requester && 'Requested by: ' + requester].filter(Boolean).join('\n').slice(0, 700);
  return { number, rows, caption, litres: Number.isFinite(litres) && litres > 0 ? litres : null };
}

// An approved indent edited and saved again: what was approved, what changed (old → new) and what is asked now.
const L = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' litres';
const beyond = (sanction, asked) => Number(sanction) > Number(asked) ? ' (' + Number(Number(sanction) - Number(asked)).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' L more than requested)' : '';
function editedSummary(doc, { number, data, litres, due, requester, rows }) {
  const p = doc.result.previous, proposed = Number(data.sanctionQuantity) > 0 ? Number(data.sanctionQuantity) : null;
  const earlier = ['Requested: ' + L(p.litres),
    p.approvedBy ? 'Approved by ' + p.approvedBy + (p.approvedAt ? ' · ' + when(p.approvedAt) : '') : '',
    p.sanctioned != null ? 'Sanctioned: ' + L(p.sanctioned) + beyond(p.sanctioned, p.litres) : ''].filter(Boolean);
  const pairs = [['Quantity', L(p.litres), L(litres)], ['Sanction quantity (proposed)', p.sanctioned != null ? L(p.sanctioned) : '—', proposed != null ? L(proposed) : '—'],
    ['Required date', formatIndentDate(p.requiredDate), due], ['Reason', p.reason ?? '', data.reason ?? ''], ['Remarks', p.remarks ?? '', data.remarks ?? '']];
  const changed = pairs.filter(([, before, after]) => String(before ?? '') !== String(after ?? '')).map(([label, before, after]) => label + ': ' + (before || '—') + ' → ' + (after || '—'));
  const by = doc.result.editedBy ? ' by ' + doc.result.editedBy : '', at = doc.result.editedAt ? ' on ' + when(doc.result.editedAt) : '';
  const now = ['Quantity: ' + L(litres), proposed != null ? 'Sanction proposed: ' + L(proposed) + beyond(proposed, litres) : '', due && 'Required: ' + due, data.reason && 'Reason: ' + data.reason].filter(Boolean);
  const caption = ['✏️ Diesel indent ' + number + ' · EDITED, approve again', 'Site: ' + doc.site, requester && 'Requested by: ' + requester, '',
    'Earlier', ...earlier, '', 'Changed' + by + at, ...(changed.length ? changed : ['Saved again with no change']), '', 'Now asked', ...now, '',
    'The earlier approval no longer stands.'].filter(line => line !== false && line !== undefined).join('\n').slice(0, 1000);
  const extra = [['Edited', 'Approve again · the earlier approval no longer stands'], ['Earlier', earlier.join(' · ')], ['Changed' + by + at, changed.join(' · ') || 'No change']];
  return { rows: [...rows.slice(0, 4), ...extra, ...rows.slice(4)], caption };
}

export const litresText = value => Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' litres';
// The sanction quantity an approver gave, as litres, or the reason it cannot stand.
// It may be less or more than the quantity requested.
export function sanctionQuantity(text) {
  const value = Number(String(text ?? '').trim().replace(/,/g, '').replace(/\s*(l|ltr|ltrs|litres?|liters?)\.?$/i, ''));
  if (!Number.isFinite(value) || value <= 0) return { error: 'Enter the sanction quantity as a number of litres.' };
  return { value: Math.round(value * 100) / 100 };
}

export const decisionLine = request => request.status === 'approved' ? '✅ Approved by ' + request.decided_by + ' · ' + when(request.decided_at)
    + (request.sanctioned != null ? '\nSanctioned: ' + litresText(request.sanctioned) : '')
  : (request.otp_kind ? '❌ Rejected by ' : '❌ Declined by ') + request.decided_by + ' · ' + when(request.decided_at) + (request.reason ? '\nReason: ' + request.reason : '');

// What the Entry screens show for an indent: null until an approval has been requested.
export function decisionView(request) {
  if (!request) return null;
  if (request.status === 'pending') return { status: 'pending', label: request.otp ? 'Waiting for OTP' : 'Awaiting approval', detail: request.otp ? request.otp
    : request.sent ? 'Sent to ' + request.sent + ' approver' + (request.sent === 1 ? '' : 's') + ' on Telegram' : 'Waiting for an approver in Diesel' };
  return { status: request.status, label: request.status === 'approved' ? 'Approved' : 'Declined', sanctioned: request.sanctioned ?? undefined, by: request.decided_by,
    detail: 'by ' + request.decided_by + ' · ' + when(request.decided_at) + (request.sanctioned != null ? ' · sanctioned ' + litresText(request.sanctioned) : '')
      + (request.reason ? ' · ' + request.reason : '') };
}

export function createIndentApproval({ store, telegram, now = () => new Date().toISOString(), report = () => {}, kind = indentKind }) {
  const quietly = promise => promise.catch(error => report(error));
  // Every copy of the message loses its buttons and gains the outcome, so nobody decides twice.
  // Without a bot, approval still works inside Diesel: there are simply no messages to send or close.
  const close = (doc, request, text) => !telegram ? Promise.resolve() : Promise.all(store.messages(doc).map(({ chat_id, message_id }) => quietly(telegram.send('editMessageCaption', {
    chat_id, message_id, caption: (request.caption + '\n\n' + text).slice(0, 1000), reply_markup: { inline_keyboard: [] } }))));

  async function requested(doc, sources) {
    const { number, rows, caption, litres } = kind.summary ? kind.summary(doc, sources) : indentSummary(doc);
    const earlier = store.open({ doc: doc.id, rev: doc.rev, number, caption, litres }, now());
    if (!telegram && !kind.otp) return 0;
    if (telegram) await Promise.all(earlier.map(({ chat_id, message_id }) => quietly(telegram.send('editMessageCaption', {
      chat_id, message_id, caption: (caption + '\n\n✏️ This ' + kind.noun + ' was edited. A new approval request follows.').slice(0, 1000), reply_markup: { inline_keyboard: [] } }))));
    if (kind.otp) return sendOtps(doc, sources, { number, rows, caption });
    const approvers = store.linkedApprovers();
    if (!approvers.length) return 0;
    const bytes = kind.pdf ? await kind.pdf(doc, sources) : await indentPdf({ title: 'Diesel indent', number, rows, footer: 'Sent for approval ' + when(now()) + ' · Diesel, Caliber Pulse' });
    const fileName = number.replace(/[^\w-]+/g, '-') + '.pdf';
    await Promise.all(approvers.map(approver => quietly(telegram.sendDocument({ chatId: approver.chat_id, bytes, fileName, caption, keyboard: buttons(kind, doc.id) })
      .then(message => store.sent(doc.id, approver.chat_id, message.message_id)))));
    return store.request(doc.id).sent;
  }

  // OTP approval: each approver of the request gets the form and their own OTP, valid for an hour, with a Reject button.
  // Whoever does not have Telegram linked approves in Diesel instead. The approvers asked are the ones that must approve.
  async function sendOtps(doc, sources, { number, rows, caption }) {
    const people = (kind.approversFor ? await kind.approversFor(doc, store) : store.approvers()).map(person => ({
      key: person.key ?? 'p' + (person.phone || person.pulse_login || person.login), name: person.name, login: String(person.pulse_login ?? person.login ?? '').toLowerCase(),
      chat: person.chat_id ?? (person.phone ? store.contactChat(person.phone) : null) }));
    // Maker and checker: the person who saved a payment advice is never asked for its OTP, so they cannot approve it.
    const makerLogin = kind.makerMayNotApprove ? String(doc.makerLogin ?? '').toLowerCase() : '';
    const unique = [...new Map(people.filter(person => !makerLogin || person.login !== makerLogin).map(person => [person.key, person])).values()];
    const issued = store.issueOtps(doc.id, unique, now(), kind.otpMinutes ?? 60);
    if (!telegram) return 0;
    const reachable = issued.filter(person => person.chat);
    if (!reachable.length) return 0;
    const bytes = kind.pdf ? await kind.pdf(doc, sources) : await indentPdf({ title: kind.label, number, rows, footer: 'Sent for approval ' + when(now()) + ' · Diesel, Caliber Pulse' });
    const fileName = number.replace(/[^\w-]+/g, '-') + '.pdf', maker = doc.createdBy || 'the person who saved it';
    await Promise.all(reachable.map(person => quietly(telegram.sendDocument({ chatId: person.chat, bytes, fileName, keyboard: buttons(kind, doc.id),
      caption: (caption + '\n\n🔑 Your OTP: ' + person.code + '\nValid till ' + clock.format(new Date(person.expires)) + '. Give it to ' + maker
        + ' only if you approve this ' + kind.noun + '. One approver\'s OTP approves it. To refuse, tap Reject and send the reason.').slice(0, 1000) })
      .then(message => store.sent(doc.id, person.chat, message.message_id)))));
    return store.request(doc.id).sent;
  }
  // Who still has to approve, for the screens.
  function otpView(doc) {
    const request = store.request(doc);
    if (!kind.otp || !request) return null;
    const people = store.otps(doc);
    return { status: request.status, rev: request.rev, number: request.number, expires: people[0]?.expires_at ?? null,
      approvers: people.map(person => ({ key: person.approver, name: person.name, done: Boolean(person.done_at), how: person.done_how ?? '', locked: person.tries >= 3 })) };
  }
  // As soon as any one approver asked has given their OTP or approved in Diesel, the request is approved.
  function completeIfDone(doc) {
    const done = store.otps(doc).filter(person => person.done_at);
    if (!done.length) return null;
    const names = done.map(person => person.name + (person.done_how === 'OTP' ? ' (OTP)' : ' (in Diesel)')).join(', ');
    const result = store.decide(doc, 'approved', { name: names, pulse_login: '', chat_id: null }, now());
    return result?.decided ? result.request : null;
  }
  // The person who saved the entry types the OTPs the approvers gave them.
  async function confirm(doc, rev, codes = {}) {
    const request = store.request(doc);
    if (!request || request.status !== 'pending') throw Error(request ? 'This ' + kind.noun + ' is already ' + request.status + '.' : 'This ' + kind.noun + ' is not waiting for OTP approval.');
    if (Number(rev) !== request.rev) throw Error('This ' + kind.noun + ' was changed after the OTPs were sent. Use the new OTPs, or press Resend OTP.');
    const people = store.otps(doc), problems = [];
    for (const person of people) {
      const code = String(codes[person.approver] ?? '').trim();
      if (person.done_at || !code || store.otps(doc).some(row => row.done_at)) continue;
      if (!/^\d{6}$/.test(code)) { problems.push('The OTP from ' + person.name + ' must be 6 digits.'); continue; }
      const outcome = store.checkOtp(doc, person.approver, code, now());
      if (outcome === 'wrong') problems.push('The OTP from ' + person.name + ' is wrong. Check it with them' + (person.tries >= 2 ? '. That was the last try: press Resend OTP for a new one.' : ' and type it again.'));
      if (outcome === 'expired') problems.push('The OTP from ' + person.name + ' has expired. Press Resend OTP to send new OTPs.');
      if (outcome === 'locked') problems.push('The OTP from ' + person.name + ' was typed wrong 3 times. Press Resend OTP to send new OTPs.');
    }
    const approved = completeIfDone(doc);
    if (approved) await close(doc, approved, decisionLine(approved));
    const waiting = store.otps(doc).filter(person => !person.done_at).map(person => person.name);
    return { approved: Boolean(approved), waiting, problems };
  }

  // The approver behind a Telegram chat: on this list, or one of the people an OTP request was sent to.
  function asker(chatId, doc) {
    const listed = store.approverByChat(chatId);
    if (listed) return listed;
    const person = kind.otp && doc ? store.otps(doc).find(row => row.chat === String(chatId)) : null;
    return person ? { name: person.name, pulse_login: person.login ?? '', chat_id: String(chatId) } : null;
  }
  async function pressed(query) {
    const chatId = query.message?.chat?.id, [, action, doc] = new RegExp('^' + kind.callback + ':(approve|decline):([\\w-]{1,64})$').exec(query.data ?? '') ?? [];
    const answer = text => quietly(telegram.send('answerCallbackQuery', { callback_query_id: query.id, text, show_alert: true }));
    const approver = chatId === undefined ? null : asker(chatId, doc);
    if (!action || !approver) return answer('You are not on the ' + kind.label + ' approver list.');
    const waiting = store.request(doc);
    if (!waiting) return answer('This ' + kind.noun + ' is no longer waiting for approval.');
    if (kind.otp && action === 'decline' && waiting.status === 'pending') {
      await quietly(telegram.send('sendMessage', { chat_id: chatId, text: 'Rejecting ' + waiting.number + '.\nSend the reason. It goes to the person who saved it.',
        reply_markup: { force_reply: true, input_field_placeholder: 'Reason for rejecting' } }).then(message => store.promptReason(chatId, doc, message.message_id)));
      return quietly(telegram.send('answerCallbackQuery', { callback_query_id: query.id, text: 'Send the reason to reject.' }));
    }
    if (kind.quantity && action === 'approve' && waiting.status === 'pending') {
      // Approval needs the sanction quantity, so the decision is taken when the approver sends it.
      await quietly(telegram.send('sendMessage', { chat_id: chatId, text: 'Approving ' + waiting.number + (waiting.litres != null ? ' · requested ' + litresText(waiting.litres) : '')
        + '.\nSend the sanction quantity in litres to approve.', reply_markup: { force_reply: true, input_field_placeholder: 'Sanction quantity (litres)' } })
        .then(message => store.promptQuantity(chatId, doc, message.message_id)));
      return quietly(telegram.send('answerCallbackQuery', { callback_query_id: query.id, text: 'Send the sanction quantity to approve.' }));
    }
    const result = store.decide(doc, action === 'approve' ? 'approved' : 'declined', approver, now());
    const { request, decided } = result;
    if (!decided) {
      await quietly(telegram.send('editMessageCaption', { chat_id: chatId, message_id: query.message.message_id,
        caption: (request.caption + '\n\n' + (request.status === 'pending' ? '' : decisionLine(request))).slice(0, 1000), reply_markup: { inline_keyboard: [] } }));
      return answer('Already ' + request.status + ' by ' + request.decided_by + '.');
    }
    await close(doc, request, decisionLine(request));
    await answer(request.status === 'approved' ? 'Approved.' : 'Declined.');
    if (request.status === 'declined') {
      await quietly(telegram.send('sendMessage', { chat_id: chatId, text: 'Declined ' + request.number + '. Reply to this message with a reason, or ignore it.',
        reply_markup: { force_reply: true, input_field_placeholder: 'Reason (optional)' } }).then(message => store.promptReason(chatId, doc, message.message_id)));
    }
  }

  async function messaged(message) {
    const chatId = message.chat?.id;
    if (message.chat?.type !== 'private' || chatId === undefined) return false;
    const say = (text, extra = {}) => quietly(telegram.send('sendMessage', { chat_id: chatId, text, ...extra }));
    // A reason sent for Reject rejects the request, once.
    if (kind.otp && typeof message.text === 'string' && message.text.trim() && !message.text.startsWith('/')) {
      const replied = message.reply_to_message?.message_id, prompt = store.reasonPrompt(chatId, replied);
      if (prompt) {
        store.clearReasonPrompt(chatId);
        const request = store.request(prompt.doc);
        if (!request || request.status !== 'pending') { await say(request ? 'Already ' + request.status + '.' : 'This ' + kind.noun + ' is no longer waiting for approval.'); return true; }
        const person = asker(chatId, prompt.doc) ?? { name: 'Approver', pulse_login: '', chat_id: String(chatId) };
        const result = store.decide(prompt.doc, 'declined', person, now(), { reason: message.text.trim().slice(0, 500) });
        if (result?.decided) { await close(prompt.doc, result.request, decisionLine({ ...result.request, otp_kind: true })); await say('Rejected ' + result.request.number + '. The reason was sent to the person who saved it.'); }
        return true;
      }
    }
    // A list that shares another list's bot leaves linking and other messages to that bot's own list.
    if (kind.shared) return false;
    if (message.contact) {
      // Telegram only vouches for a contact that is the sender's own.
      if (message.contact.user_id !== message.from?.id) return say('Share your own number using the button below.');
      store.linkContact(message.contact.phone_number, chatId, now());
      const approver = store.link(message.contact.phone_number, chatId, now()), other = kind.alsoListed?.(message.contact.phone_number) ?? [];
      await say(approver ? 'Linked, ' + approver.name + '. ' + [kind.label + 's', ...other].join(', ') + ' will come here for your approval.'
        : other.length ? 'Linked. ' + other.join(', ') + ' will come here for your approval.'
        : 'This number is not on the ' + kind.label + ' approver list. Ask the administrator to add it, then send /start again.', { reply_markup: { remove_keyboard: true } });
      return true;
    }
    const replied = message.reply_to_message?.message_id;
    const asked = store.quantityPrompt(chatId), approver = store.approverByChat(chatId);
    if (asked && approver && typeof message.text === 'string' && !message.text.startsWith('/') && (replied === undefined || replied === asked.message_id)) {
      const request = store.request(asked.doc);
      if (!request || request.status !== 'pending') {
        store.clearQuantityPrompt(chatId);
        return say(request ? 'Already ' + request.status + ' by ' + request.decided_by + '.' : 'This ' + kind.noun + ' is no longer waiting for approval.');
      }
      const quantity = sanctionQuantity(message.text, request);
      if (quantity.error) return say(quantity.error + ' Send it again.');
      const result = store.decide(asked.doc, 'approved', approver, now(), { sanctioned: quantity.value });
      if (!result.decided) return say('Already ' + result.request.status + ' by ' + result.request.decided_by + '.');
      await close(asked.doc, result.request, decisionLine(result.request));
      return say('Approved ' + result.request.number + '. Sanctioned ' + litresText(quantity.value) + '.');
    }
    if (replied !== undefined && typeof message.text === 'string' && message.text.trim()) {
      const request = store.answerReason(chatId, replied, message.text.trim().slice(0, 500));
      if (request) { await close(request.doc, request, decisionLine(request)); return say('Reason recorded.'); }
    }
    const linked = store.approverByChat(chatId);
    if (linked) {
      // Recorded again, so lists sharing this bot (payment advices) find this person by their number.
      if (linked.phone) store.linkContact(linked.phone, chatId, now());
      return say('You are linked as ' + linked.name + '. ' + [kind.label + 's', ...(kind.alsoListed?.(linked.phone) ?? [])].join(', ') + ' will come here for your approval.');
    }
    return say('To approve ' + kind.label.toLowerCase() + 's here, share your mobile number. It must match the number on the approver list.',
      { reply_markup: { keyboard: [[{ text: 'Share my mobile number', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } });
  }

  // A decision taken inside Diesel by a listed approver. Throws the message to show when it cannot stand.
  async function decide(doc, { decision, sanctioned, reason }, approver) {
    const request = store.request(doc);
    if (!request) throw Error('This ' + kind.noun + ' is not waiting for approval.');
    if (request.status !== 'pending') throw Error('Already ' + request.status + ' by ' + request.decided_by + '.');
    let extra = { reason: String(reason ?? '').trim().slice(0, 500) || null };
    // A request sent before OTPs (no OTP rows) is still decided by the first approver, as before.
    if (kind.otp && decision === 'approve' && store.otps(doc).length) {
      // In Diesel, an approver's approval counts as their OTP, and one approval is enough.
      const mine = store.otps(doc).find(person => person.login && person.login === String(approver.pulse_login ?? '').toLowerCase());
      if (!mine) throw Error('This ' + kind.noun + ' was sent to other approvers. It waits for them.');
      store.markOtpDone(doc, mine.approver, 'Approved in Diesel', now());
      const done = completeIfDone(doc);
      if (done) await close(doc, done, decisionLine(done));
      return done ?? store.request(doc);
    }
    if (decision === 'approve') {
      extra = {};
      if (kind.quantity) {
        const quantity = sanctionQuantity(sanctioned, request);
        if (quantity.error) throw Error(quantity.error);
        extra = { sanctioned: quantity.value };
      }
    } else if (decision !== 'decline') throw Error('Choose Approve or Decline.');
    const result = store.decide(doc, decision === 'approve' ? 'approved' : 'declined', approver, now(), extra);
    if (!result.decided) throw Error('Already ' + result.request.status + ' by ' + result.request.decided_by + '.');
    await close(doc, result.request, decisionLine(result.request));
    return result.request;
  }

  // The record is being edited, so its request is taken back and every copy of the message says so.
  async function withdraw(doc) {
    const taken = store.withdraw(doc);
    if (!taken || !telegram) return;
    await Promise.all(taken.messages.map(({ chat_id, message_id }) => quietly(telegram.send('editMessageCaption', {
      chat_id, message_id, caption: (taken.request.caption + '\n\n✏️ This ' + kind.noun + ' is being edited. A new request follows when it is saved.').slice(0, 1000), reply_markup: { inline_keyboard: [] } }))));
  }

  return {
    requested,
    decide,
    withdraw,
    decision: doc => decisionView(store.request(doc)),
    // When a request still waiting was sent, else ''.
    askedAt: doc => { const request = store.request(doc); return request?.status === 'pending' ? request.requested_at : ''; },
    // Resolves to false when this list has nothing to do with the update, so a list sharing the bot can take it.
    update: async update => {
      if (update?.callback_query) {
        if (!new RegExp('^' + kind.callback + ':').test(update.callback_query.data ?? '')) return false;
        await pressed(update.callback_query); return true;
      }
      if (update?.message) return (await messaged(update.message)) !== false;
      return false;
    },
    confirm,
    otpView,
    // A new set of OTPs for the same request: the earlier ones stop working.
    resend: (doc, sources) => requested(doc, sources),
  };
}
