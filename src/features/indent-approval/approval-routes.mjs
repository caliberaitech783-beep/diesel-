import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createIndentApprovalStore, phoneKey } from './approval-store.mjs';
import { approvalsDenied, approvalsPage, approversDenied, approversPage } from './approver-page.mjs';
import { botOf, indentKind } from './approval-kinds.mjs';
import { createIndentApproval, decisionView } from './indent-approval.mjs';
import { createTelegram, validBotToken } from './telegram.mjs';

const assets = fileURLToPath(new URL('./assets/', import.meta.url));
export const indentWebhookPath = '/telegram/indent-approval';

// getProfile(request) → the signed-in Pulse profile or null; isAdmin(profile) → may change the approver list.
// Returns what Entry needs: requested(doc) after Save indent, and decision(docId) for its screens.
// `kind` says what is being approved: indents by default, or purchase orders with their own approvers, bot and pages.
export function registerIndentApproval(app, { db, env, fetcher, publicOrigin, getProfile, isAdmin, startSignIn, now = () => new Date().toISOString(), alsoOnBot = () => [] }, listKind = indentKind) {
  const { kind, note } = botOf(listKind, env);
  const { approversPath, approvalsPath } = kind, webhookPath = kind.webhookPath;
  const store = createIndentApprovalStore(db, kind.tables, { bot: kind.tokenName });
  const token = env[kind.tokenName]?.trim();
  const telegram = validBotToken(token) ? createTelegram(token, fetcher) : null;
  const bot = { configured: Boolean(token), username: '', webhook: undefined, calls: 0, since: now() };
  // Only the lists that send on this bot are passed its button presses; a list with its own bot has its own webhook.
  if (note) bot.note = note;
  const failures = [];
  // Categories only, for the administrator page and logs: never a token, chat or message.
  const report = error => { failures.push(String(error?.message ?? error).slice(0, 120)); if (failures.length > 20) failures.shift(); };
  const approval = createIndentApproval({ store, telegram, now, report, kind });

  // Tells Telegram where to deliver button presses and replies, then learns the bot's name. Telegram limits
  // these calls hard on shared hosting addresses, so a refusal is retried after the wait Telegram asks for,
  // in the background, and never more often than that.
  let connecting, retry;
  const retryAfter = message => Math.min(3600, Math.max(30, Number(/retry after (\d+)/.exec(message)?.[1] ?? 0) + 5));
  async function attempt(method, body, done) {
    bot.calls = (bot.calls ?? 0) + 1;
    try { done(await telegram.send(method, body)); return true; }
    catch (error) {
      bot.problem = /refused \w+ \((401|404)\)/.test(error.message) ? 'refused' : /reached/.test(error.message) ? 'unreachable' : 'failed';
      bot.detail = String(error.message).slice(0, 160);
      report(error);
      if (bot.problem !== 'refused') {
        clearTimeout(retry);
        retry = setTimeout(connect, retryAfter(error.message) * 1000);
        retry.unref();
      }
      return false;
    }
  }
  const connect = () => connecting ??= (async () => {
    try {
      // Telegram delivers only to a public HTTPS address; without one the bot can still send.
      // A list that shares another list's bot only learns the bot's name: the webhook belongs to that other list.
      if (webhookPath && bot.webhook !== true && publicOrigin.startsWith('https:')) {
        const set = await attempt('setWebhook', { url: publicOrigin + webhookPath, secret_token: telegram.webhookSecret, allowed_updates: ['message', 'callback_query'] },
          () => { bot.webhook = true; });
        if (!set) return;
      }
      if (!bot.username && await attempt('getMe', {}, me => { bot.username = me.username ?? ''; })) bot.problem = '';
    } finally { connecting = undefined; }
  })();
  // What is wrong with the saved value, without showing it: only its length and whether it has the two parts of a token.
  if (token && !telegram) Object.assign(bot, { problem: 'format', length: token.length, quoted: /^["'].*["']$/.test(token), parts: token.split(':').length });

  // A list that shares another list's bot (Payment Advice and Inter Unit Transfer use the PO bot) only sends with it:
  // that list's webhook passes it the button presses and replies that are its own.
  if (telegram && !kind.shared) {
    connect();
    app.post(webhookPath, express.json({ limit: '256kb' }), async (request, response) => {
      const given = Buffer.from(String(request.get('x-telegram-bot-api-secret-token') ?? '')), expected = Buffer.from(telegram.webhookSecret);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return response.sendStatus(403);
      // Always acknowledged, so one bad update is not redelivered for hours.
      try {
        let handled = false;
        for (const other of alsoOnBot()) if (!handled && !other.ownBot) handled = await other.update(request.body);
        if (!handled) await approval.update(request.body);
      } catch (error) { report(error); }
      response.sendStatus(200);
    });
  }

  // The approver pages' styles; a list without its own pages (Inter Unit Transfer) still styles the page it shares.
  app.use(approversPath + '/assets', express.static(assets, { index: false }));
  const admin = handler => async (request, response, next) => {
    try {
      const profile = await getProfile(request);
      if (!profile) return request.method === 'GET' ? startSignIn(response, approversPath) : response.sendStatus(401);
      const name = profile.name || profile.login;
      if (!isAdmin(profile)) return response.status(403).type('html').send(approversDenied(name, kind));
      if (request.method !== 'GET' && (request.get('origin') !== publicOrigin || request.get('sec-fetch-site') === 'cross-site')) return response.sendStatus(403);
      response.set('Cache-Control', 'no-store');
      await handler(request, response, { name, login: profile.login.trim().toLowerCase() });
    } catch (error) { next(error); }
  };
  const show = (response, person, error) => response.status(error ? 422 : 200).type('html')
    .send(approversPage({ name: person.name, approvers: store.approvers(), bot, error, kind }));
  const form = express.urlencoded({ extended: false, limit: '2kb' });
  if (kind.pages !== false) app.get(approversPath, admin(async (_request, response, person) => {
    // The page shows the current state at once; a retry already waiting is left to its own time.
    if (telegram && !bot.username && !retry) await connect();
    show(response, person);
  }));
  if (kind.pages !== false) app.post(approversPath, form, admin((request, response, person) => {
    const { name, phone, pulseLogin } = request.body ?? {};
    try {
      store.addApprover({ name: String(name ?? '').trim(), phone: String(phone ?? ''), pulseLogin: String(pulseLogin ?? '').trim() }, person.login, now());
    } catch (error) { return show(response, person, error.message); }
    response.redirect(303, approversPath);
  }));
  if (kind.pages !== false) app.post(approversPath + '/remove', form, admin((request, response) => {
    const id = Number(request.body?.id);
    if (Number.isSafeInteger(id)) store.removeApprover(id);
    response.redirect(303, approversPath);
  }));

  // Approval inside Diesel, for an approver at a computer. Only a person whose Pulse username is on the list gets in.
  const approver = handler => async (request, response, next) => {
    try {
      const profile = await getProfile(request);
      if (!profile) return request.method === 'GET' ? startSignIn(response, approvalsPath) : response.sendStatus(401);
      const person = store.approverByLogin(profile.login);
      if (!person) return response.status(403).type('html').send(approvalsDenied(profile.name || profile.login, kind));
      if (request.method !== 'GET' && (request.get('origin') !== publicOrigin || request.get('sec-fetch-site') === 'cross-site')) return response.sendStatus(403);
      response.set('Cache-Control', 'no-store');
      await handler(request, response, person);
    } catch (error) { next(error); }
  };
  const list = (response, person, error) => response.status(error ? 422 : 200).type('html')
    .send(approvalsPage({ name: person.name, pending: store.pending(), recent: store.recent(), error, kind }));
  if (kind.pages !== false) app.get(approvalsPath, approver((_request, response, person) => list(response, person)));
  if (kind.pages !== false) app.post(approvalsPath + '/decide', form, approver(async (request, response, person) => {
    const { doc, decision, sanctioned, reason, back } = request.body ?? {};
    try { await approval.decide(String(doc ?? ''), { decision, sanctioned, reason }, person); }
    catch (error) { return list(response, person, error.message); }
    response.redirect(303, typeof back === 'string' && /^\/entries\/record\/[\w-]{1,64}$/.test(back) ? back : approvalsPath);
  }));

  return {
    // Whether this Pulse username may approve indents, and what is waiting, for the Entry screens.
    mayDecide: login => Boolean(login && store.approverByLogin(login)),
    waiting: doc => store.request(doc),
    // Sends the saved indent for approval. Resolves to how many people received it; never rejects into the save.
    // With no bot and nobody on the list there is no one to ask, so the indent simply stays Saved.
    requested: (doc, sources) => telegram || store.approvers().length || kind.approversFor ? approval.requested(doc, sources).catch(error => { report(error); return 0; }) : Promise.resolve(null),
    // Whether anyone can be asked at all. With no bot and no approvers, nothing is sent for approval.
    active: () => kind.otp && listKind.shared ? store.approvers().length > 0 : Boolean(telegram || store.approvers().length),
    withdraw: doc => approval.withdraw(doc).catch(report),
    kind,
    // True once this list has a bot of its own instead of the PO bot.
    ownBot: Boolean(listKind.shared && !kind.shared),
    // An OTP request says whom it still waits for.
    decision: doc => {
      const request = store.request(doc);
      if (request && kind.otp) {
        request.otp_kind = true;
        const waiting = store.otps(doc).filter(person => !person.done_at).map(person => person.name);
        if (request.status === 'pending') request.otp = waiting.length ? 'Waiting for OTP from ' + waiting.join(', ') : 'Sent for approval';
      }
      return decisionView(request);
    },
    update: update => approval.update(update),
    contactChat: phone => store.contactChat(phone),
    listed: phone => store.approvers().some(row => row.phone === phoneKey(phone)),
    // OTP approval: the maker types the OTPs; Resend sends new ones; the view lists who has approved.
    confirm: (doc, rev, codes) => approval.confirm(doc, rev, codes),
    resend: (doc, sources) => approval.resend(doc, sources),
    otpView: doc => approval.otpView(doc),
    status: () => ({ bot: { ...bot }, failures: [...failures] }),
    // The people on this list, with their Telegram chat where linked (a breakdown fuel issue OTP is sent to them).
    people: () => store.approvers().map(person => ({ name: person.name, chat: person.chat_id ?? (person.phone ? store.contactChat(person.phone) : null) })),
    // The bot itself, for lists that send on it (payment groups). Holds no token in view.
    telegram,
  };
}
