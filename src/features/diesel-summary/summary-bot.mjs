// The Diesel summary bot: daily, weekly, 15-day and monthly summaries on Telegram for the people an administrator lists,
// each for the sites they look after. A person links once by sharing their mobile number with the bot.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { createTelegram, validBotToken } from '../indent-approval/telegram.mjs';
import { approverShell } from '../indent-approval/approver-page.mjs';
import { botLink, inviteTools } from '../indent-approval/invite.mjs';
import { phoneKey } from '../indent-approval/approval-store.mjs';
import { indentPdf } from '../indent-approval/indent-pdf.mjs';
import { entrySites } from '../entries/entry-sites.mjs';
import { locations } from '../entries/site-locations.mjs';
import { periodOf, periodTitle, siteFigures, sitesFor, summaryText } from './summary-figures.mjs';

export const summaryPath = '/summary-recipients', summaryWebhookPath = '/telegram/diesel-summary', tokenName = 'DIESEL_SUMMARY_BOT_TOKEN';
const kinds = ['daily', 'weekly', 'fortnight', 'monthly'];
const defaults = { daily: '20:00', weekly: '09:00', fortnight: '09:00', monthly: '09:00', days: '4', shortage: '50' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const kind = { approversPath: summaryPath, register: ['/entries/dashboard', 'Dashboard'] };
const assets = fileURLToPath(new URL('../indent-approval/assets/', import.meta.url));
// The time in India now: its date, its weekday (Monday 1) and HH:MM.
export function indiaNow(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false })
    .formatToParts(now).map(part => [part.type, part.value]));
  return { day: parts.year + '-' + parts.month + '-' + parts.day, time: parts.hour.replace('24', '00') + ':' + parts.minute, weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday) + 1 };
}
// Which summaries are due at this moment, on the day they belong to.
export function dueKinds(settings, at) {
  const date = Number(at.day.slice(8, 10));
  return kinds.filter(name => at.time >= (settings[name] || defaults[name])
    && (name === 'daily' || (name === 'weekly' && at.weekday === 1) || (name === 'fortnight' && (date === 1 || date === 16)) || (name === 'monthly' && date === 1)));
}

export function createSummaryStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS summary_recipients (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, pulse_login TEXT,
      scope TEXT NOT NULL, kinds TEXT NOT NULL, added_by TEXT NOT NULL, added_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS summary_sent (kind TEXT NOT NULL, period TEXT NOT NULL, recipient INTEGER NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY (kind, period, recipient));
    CREATE TABLE IF NOT EXISTS summary_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS telegram_contacts (bot TEXT NOT NULL, phone TEXT NOT NULL, chat_id TEXT NOT NULL, linked_at TEXT NOT NULL, PRIMARY KEY (bot, phone));`);
  const chatOf = phone => db.prepare('SELECT chat_id FROM telegram_contacts WHERE bot=? AND phone=?').get(tokenName, phoneKey(phone))?.chat_id ?? null;
  const all = () => db.prepare('SELECT * FROM summary_recipients ORDER BY name COLLATE NOCASE, id').all().map(row => ({ ...row, kinds: row.kinds.split(',').filter(Boolean), chat: chatOf(row.phone) }));
  return {
    all,
    settings: () => ({ ...defaults, ...Object.fromEntries(db.prepare('SELECT key, value FROM summary_settings').all().map(row => [row.key, row.value])) }),
    saveSettings(values) {
      for (const name of kinds) if (values[name] !== undefined) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(values[name]))) throw Error('Enter the ' + periodTitle[name].toLowerCase() + ' time as HH:MM.');
        db.prepare('INSERT OR REPLACE INTO summary_settings VALUES (?,?)').run(name, String(values[name]));
      }
      for (const name of ['days', 'shortage']) if (values[name] !== undefined) {
        if (!(Number(values[name]) >= 0)) throw Error('Enter the ' + (name === 'days' ? 'days of stock' : 'shortage litres') + ' as a number.');
        db.prepare('INSERT OR REPLACE INTO summary_settings VALUES (?,?)').run(name, String(Number(values[name])));
      }
    },
    add({ name, phone, pulseLogin, scope, kinds: chosen }, by, now) {
      const person = String(name ?? '').trim(), mobile = phoneKey(phone), picked = [chosen].flat().filter(item => kinds.includes(item));
      if (!person || person.length > 80) throw Error('Enter the person’s name.');
      if (!/^[6-9]\d{9}$/.test(mobile)) throw Error('Enter a 10-digit Indian mobile number. The person links Telegram by sharing this number with the bot.');
      if (!scope) throw Error('Choose the sites this person gets.');
      if (!picked.length) throw Error('Tick at least one summary.');
      if (db.prepare('SELECT 1 FROM summary_recipients WHERE phone=?').get(mobile)) throw Error('This mobile number is already on the list.');
      db.prepare('INSERT INTO summary_recipients (name, phone, pulse_login, scope, kinds, added_by, added_at) VALUES (?,?,?,?,?,?,?)')
        .run(person, mobile, String(pulseLogin ?? '').trim().toLowerCase() || null, String(scope), picked.join(','), by, now);
    },
    remove: id => db.prepare('DELETE FROM summary_recipients WHERE id=?').run(id),
    link: (phone, chatId, now) => {
      db.prepare('DELETE FROM telegram_contacts WHERE bot=? AND chat_id=? AND phone<>?').run(tokenName, String(chatId), phoneKey(phone));
      db.prepare('INSERT OR REPLACE INTO telegram_contacts VALUES (?,?,?,?)').run(tokenName, phoneKey(phone), String(chatId), now);
      return db.prepare('SELECT * FROM summary_recipients WHERE phone=?').get(phoneKey(phone)) ?? null;
    },
    // Marks a summary as sent to a person for its period; false when it already was, so nothing goes twice.
    claim: (name, period, recipient, now) => db.prepare('INSERT OR IGNORE INTO summary_sent VALUES (?,?,?,?)').run(name, period, recipient, now).changes > 0,
  };
}

// The message and PDF rows for one person and one kind of summary.
export function buildSummary(store, person, name, today, settings) {
  const { from, to } = periodOf(name, today);
  const docs = store.everyEntry(), moves = store.stockMovements();
  const figures = sitesFor(person.scope).map(site => siteFigures({ site, from, to, moves, docs, limits: { days: Number(settings.days), shortage: Number(settings.shortage) } }))
    .filter(f => f.opening || f.inward || f.issued || f.closing || f.pending.length || f.billCount || f.paymentCount);
  return { from, to, text: summaryText({ kind: name, from, to, figures: figures.length ? figures : [] }) + (figures.length ? '' : '\n\nNo diesel movement at these sites.'), figures };
}

export function registerSummaryBot(app, { db, env, fetcher, publicOrigin, getProfile, isAdmin, startSignIn, liveStore, now = () => new Date(), every = 60_000 }) {
  const store = createSummaryStore(db), token = env[tokenName]?.trim();
  const telegram = validBotToken(token) ? createTelegram(token, fetcher) : null;
  const status = { configured: Boolean(token), webhook: false, last: '', username: '', problem: token && !telegram ? 'The token saved in Azure is not in the form BotFather gives.' : '' };
  const quietly = promise => promise.catch(error => { status.problem = String(error?.message ?? error).slice(0, 160); });

  async function send(person, name, today, settings) {
    const records = liveStore?.();
    if (!records || !person.chat) return false;
    const { from, to, text, figures } = buildSummary(records, person, name, today, settings);
    for (let index = 0; index < text.length; index += 3900) await telegram.send('sendMessage', { chat_id: person.chat, text: text.slice(index, index + 3900) });
    if (figures.length) {
      const rows = figures.flatMap(f => [['Site', f.name], ['Opening', Math.round(f.opening) + ' L'], ['Received', Math.round(f.inward) + ' L'], ['Issued', Math.round(f.issued) + ' L'],
        ['Closing', Math.round(f.closing) + ' L'], ['Fills / vehicles', f.fills + ' / ' + f.vehicleCount], ['Bills passed', 'Rs. ' + f.bills.toFixed(2)], ['Payments approved', 'Rs. ' + f.paid.toFixed(2)]]);
      const bytes = await indentPdf({ title: 'Diesel ' + periodTitle[name].toLowerCase() + ' summary', number: from === to ? to : from + ' to ' + to, rows, footer: 'Caliber Pulse · Diesel' });
      await telegram.sendDocument({ chatId: person.chat, bytes, fileName: 'diesel-' + name + '-summary-' + to + '.pdf', caption: periodTitle[name] + ' summary · ' + person.scope });
    }
    return true;
  }
  // Every minute: each summary that is due goes once to each person who gets it and has linked Telegram.
  async function tick() {
    if (!telegram || !liveStore) return;
    const at = indiaNow(now()), settings = store.settings();
    for (const name of dueKinds(settings, at)) for (const person of store.all().filter(row => row.kinds.includes(name) && row.chat)) {
      if (!store.claim(name, at.day, person.id, now().toISOString())) continue;
      await quietly(send(person, name, at.day, settings).then(() => { status.last = name + ' · ' + at.day + ' ' + at.time; }));
    }
  }
  const learnName = () => telegram && !status.username ? telegram.send('getMe', {}).then(me => { status.username = me?.username ?? ''; }).catch(() => {}) : Promise.resolve();
  if (telegram) {
    if (publicOrigin.startsWith('https:')) quietly(telegram.send('setWebhook', { url: publicOrigin + summaryWebhookPath, secret_token: telegram.webhookSecret, allowed_updates: ['message'] }).then(() => { status.webhook = true; }));
    // The bot's name, for the link sent to each person; asked again when the page opens without it.
    learnName();
    const timer = setInterval(() => { tick().catch(() => {}); }, every); timer.unref?.();
    app.post(summaryWebhookPath, express.json({ limit: '64kb' }), async (request, response) => {
      const given = Buffer.from(String(request.get('x-telegram-bot-api-secret-token') ?? '')), expected = Buffer.from(telegram.webhookSecret);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return response.sendStatus(403);
      const message = request.body?.message, chat = message?.chat?.id;
      if (message?.chat?.type === 'private' && chat !== undefined) {
        const say = (text, extra = {}) => quietly(telegram.send('sendMessage', { chat_id: chat, text, ...extra }));
        if (message.contact) {
          if (message.contact.user_id !== message.from?.id) await say('Share your own number using the button below.');
          else {
            const person = store.link(message.contact.phone_number, chat, now().toISOString());
            await say(person ? 'Linked, ' + person.name + '. Your diesel summaries (' + person.kinds.split(',').map(item => periodTitle[item]).join(', ') + ') will come here.'
              : 'Linked. You are not on the summary list yet: ask the Diesel administrator to add your number.', { reply_markup: { remove_keyboard: true } });
          }
        } else await say('To get diesel summaries here, share your mobile number. It must match the number on the summary list.',
          { reply_markup: { keyboard: [[{ text: 'Share my mobile number', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } });
      }
      response.sendStatus(200);
    });
  }

  // The administrator's page: who gets which summary for which sites, the times and the warning limits, and a test send.
  const admin = handler => async (request, response, next) => {
    try {
      const profile = await getProfile(request);
      if (!profile) return request.method === 'GET' ? startSignIn(response, summaryPath) : response.sendStatus(401);
      const name = profile.name || profile.login;
      if (!isAdmin(profile)) return response.status(403).type('html').send(approverShell(name, '<h1>Summary recipients</h1><p role="alert">Only a Diesel administrator can change who gets the diesel summaries. Ask an administrator.</p>', 'Summary recipients', kind));
      if (request.method !== 'GET' && (request.get('origin') !== publicOrigin || request.get('sec-fetch-site') === 'cross-site')) return response.sendStatus(403);
      response.set('Cache-Control', 'no-store');
      await handler(request, response, { name, login: profile.login.trim().toLowerCase() });
    } catch (error) { next(error); }
  };
  const scopes = ['All sites', ...locations.map(row => row.name), ...entrySites.map(row => row.name)];
  const show = (response, person, notice, bad) => {
    const settings = store.settings(), people = store.all();
    const rows = people.map(row => `<tr><td><b>${escape(row.name)}</b>${row.pulse_login ? `<small>${escape(row.pulse_login)}</small>` : ''}</td><td>${escape(row.phone)}</td><td>${escape(row.scope)}</td>
      <td>${row.kinds.map(item => `<span class="sum-chip">${periodTitle[item]}</span>`).join('')}</td>
      <td>${row.chat ? '<span class="linked">Connected ✓</span>' : inviteTools({ username: status.username, name: row.name, phone: row.phone, purpose: 'the diesel summaries', waiting: 'Not connected' })}</td>
      <td class="sum-actions"><form method="post" action="${summaryPath}/test"><input type="hidden" name="id" value="${row.id}"><button${row.chat && telegram ? '' : ' disabled title="Connects after the person presses Start in the bot"'}>Send test</button></form>
      <form method="post" action="${summaryPath}/remove"><input type="hidden" name="id" value="${row.id}"><button class="sum-remove" aria-label="Remove ${escape(row.name)}">Remove</button></form></td></tr>`).join('');
    const bot = !status.configured ? '<p class="bot off">The summary bot is not set up: add <code>DIESEL_SUMMARY_BOT_TOKEN</code> in Azure (App Service → Environment variables) and restart.</p>'
      : status.problem ? `<p class="bot off">${escape(status.problem)}</p>` : `<p class="bot"><span class="linked">● Summary bot connected</span>${status.username ? ' · <strong>@' + escape(status.username) + '</strong> · Link to send: <a class="bot-link" href="' + escape(botLink(status.username)) + '" target="_blank" rel="noopener">' + escape(botLink(status.username)) + '</a>' : ''}${status.last ? ' · Last sent: ' + escape(status.last) : ''}</p>`;
    const field = (label, control, wide = '') => `<label class="sum-field${wide}"><span>${label}</span>${control}</label>`;
    response.status(bad ? 422 : 200).type('html').send(approverShell(person.name, `<div class="summary-page"><h1>Summary recipients</h1>${bot}
      <p>Each person gets the summaries ticked for them, for their sites, on Telegram with a PDF. They link once: open the summary bot, press <b>Start</b> and share their mobile number.</p>
      ${notice ? `<p class="sum-notice${bad ? ' bad' : ''}" role="${bad ? 'alert' : 'status'}">${escape(notice)}</p>` : ''}
      <section class="sum-card"><h2>Add a person</h2><form class="sum-form" method="post" action="${summaryPath}">
        ${field('Name', '<input name="name" required maxlength="80" autocomplete="off" placeholder="Full name">')}
        ${field('Mobile', '<input name="phone" required inputmode="numeric" maxlength="14" autocomplete="off" placeholder="10-digit mobile">')}
        ${field('Pulse username <em>(optional)</em>', '<input name="pulseLogin" maxlength="80" autocomplete="off" placeholder="e.g. ashish.thakur">')}
        ${field('Sites', `<select name="scope" required>${scopes.map(item => `<option>${escape(item)}</option>`).join('')}</select>`)}
        <fieldset class="sum-kinds"><legend>Summaries</legend>${kinds.map(item => `<label class="sum-check"><input type="checkbox" name="kinds" value="${item}"${item === 'daily' ? ' checked' : ''}><span>${periodTitle[item]}</span></label>`).join('')}</fieldset>
        <div class="sum-submit"><button class="sum-primary">Add person</button></div></form></section>
      <section class="sum-card"><h2>People <small>${people.length}</small></h2>${people.length ? `<div class="sum-table"><table><thead><tr><th>Name</th><th>Mobile</th><th>Sites</th><th>Summaries</th><th>Telegram</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="sum-empty">No one has been added yet. Add a person above.</p>'}</section>
      <section class="sum-card"><h2>Times and warnings</h2><form class="sum-form sum-settings" method="post" action="${summaryPath}/settings">
        ${field('Daily, every day at', `<input type="time" name="daily" value="${escape(settings.daily)}">`)}
        ${field('Weekly, Monday at', `<input type="time" name="weekly" value="${escape(settings.weekly)}">`)}
        ${field('15-day, 1st and 16th at', `<input type="time" name="fortnight" value="${escape(settings.fortnight)}">`)}
        ${field('Monthly, 1st at', `<input type="time" name="monthly" value="${escape(settings.monthly)}">`)}
        ${field('Warn below days of stock', `<input type="number" min="0" step="any" name="days" value="${escape(settings.days)}">`)}
        ${field('Warn on GRN shortage above (L)', `<input type="number" min="0" step="any" name="shortage" value="${escape(settings.shortage)}">`)}
        <div class="sum-submit"><button class="sum-primary">Save times and warnings</button></div></form></section></div>`, 'Summary recipients', kind));
  };
  const form = express.urlencoded({ extended: false, limit: '4kb' });
  app.use(summaryPath + '/assets', express.static(assets, { index: false }));
  app.get(summaryPath, admin(async (_request, response, person) => { await learnName(); show(response, person); }));
  app.post(summaryPath, form, admin((request, response, person) => {
    try { store.add(request.body ?? {}, person.login, now().toISOString()); } catch (error) { return show(response, person, error.message, true); }
    response.redirect(303, summaryPath);
  }));
  app.post(summaryPath + '/remove', form, admin((request, response) => { const id = Number(request.body?.id); if (Number.isSafeInteger(id)) store.remove(id); response.redirect(303, summaryPath); }));
  app.post(summaryPath + '/settings', form, admin((request, response, person) => {
    try { store.saveSettings(request.body ?? {}); } catch (error) { return show(response, person, error.message, true); }
    response.redirect(303, summaryPath);
  }));
  app.post(summaryPath + '/test', form, admin(async (request, response, person) => {
    const target = store.all().find(row => row.id === Number(request.body?.id));
    if (!target || !telegram) return show(response, person, 'The test was not sent: ' + (!telegram ? 'the summary bot is not set up.' : 'that person is no longer on the list.'), true);
    if (!target.chat) return show(response, person, 'The test was not sent: ' + target.name + ' has not linked Telegram yet. Ask them to press Start in the bot and share their number.', true);
    try {
      const sent = await send(target, target.kinds[0], indiaNow(now()).day, store.settings());
      show(response, person, sent ? 'Test sent to ' + target.name + '.' : 'The test was not sent: the live records could not be read.', !sent);
    } catch (error) { show(response, person, 'The test was not sent: ' + error.message, true); }
  }));
  return { tick, status: () => ({ ...status }) };
}
