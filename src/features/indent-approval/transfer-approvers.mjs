// Who approves and dispatches an Inter Unit Transfer for each site. A Diesel administrator keeps the list;
// the people on it are told in Diesel when a request reaches their site, and only they can approve it.
import express from 'express';
import { canonicalSite } from '../pulse-masters/site-names.mjs';
import { entrySites } from '../entries/entry-sites.mjs';
import { approverShell } from './approver-page.mjs';
import { botLink, inviteTools } from './invite.mjs';

export const transferApproversPath = '/iut-approvers';
const kind = { approversPath: '/indent-approvers', register: ['/entries/type/E19', 'Inter Unit Transfers'] };
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const everySite = 'All sites';

export function createTransferApprovers(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS iut_approvers (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, pulse_login TEXT NOT NULL, site TEXT NOT NULL, added_by TEXT NOT NULL, added_at TEXT NOT NULL,
    UNIQUE (pulse_login, site))`);
  // The mobile number links the person to Telegram (the PO bot), where Inter Unit Transfer OTPs are sent.
  if (!db.prepare('PRAGMA table_info(iut_approvers)').all().some(column => column.name === 'phone')) db.exec('ALTER TABLE iut_approvers ADD COLUMN phone TEXT');
  const all = () => db.prepare('SELECT * FROM iut_approvers ORDER BY site COLLATE NOCASE, name COLLATE NOCASE, id').all();
  return {
    all,
    // Pulse usernames of the people who approve for a site: those listed for it and those listed for all sites.
    logins: site => [...new Set(all().filter(row => row.site === everySite || canonicalSite(row.site) === canonicalSite(site)).map(row => row.pulse_login))],
    // The people who approve for a site, for sending its requests their OTPs.
    people: site => all().filter(row => row.site === everySite || canonicalSite(row.site) === canonicalSite(site)),
    add({ name, pulseLogin, site, phone }, addedBy, now) {
      const person = String(name ?? '').trim(), login = String(pulseLogin ?? '').trim().toLowerCase(), place = String(site ?? '').trim();
      const mobile = String(phone ?? '').replace(/\D/g, '').slice(-10);
      if (mobile && !/^[6-9]\d{9}$/.test(mobile)) throw Error('Enter a 10-digit Indian mobile number, or leave it empty.');
      if (!person || person.length > 80) throw Error('Enter the person’s name.');
      if (!/^[a-z0-9._@-]{2,80}$/.test(login)) throw Error('Enter the Pulse username the person signs in with, without spaces.');
      if (!place) throw Error('Choose the site this person approves for.');
      if (all().some(row => row.pulse_login === login && row.site === place)) throw Error(person + ' is already listed for ' + place + '.');
      db.prepare('INSERT INTO iut_approvers(name,pulse_login,site,added_by,added_at,phone) VALUES(?,?,?,?,?,?)').run(person, login, place, addedBy, now, mobile || null);
    },
    remove(id) { db.prepare('DELETE FROM iut_approvers WHERE id=?').run(id); },
  };
}

export function transferApproversPage({ name, approvers, sites, error, contactChat, botName = '' }) {
  const rows = approvers.map(person => `<tr><td>${escape(person.site)}</td><td>${escape(person.name)}</td><td>${escape(person.pulse_login)}</td><td>${person.phone ? escape(person.phone) + (contactChat?.(person.phone) ? ' · <span class="linked">Telegram linked</span>' : inviteTools({ username: botName, name: person.name, phone: person.phone, purpose: 'Inter Unit Transfer requests for your approval' })) : '—'}</td>
    <td><form method="post" action="${transferApproversPath}/remove"><input type="hidden" name="id" value="${person.id}"><button aria-label="Remove ${escape(person.name)} from ${escape(person.site)}">Remove</button></form></td></tr>`).join('');
  return approverShell(name, `<h1>Inter Unit Transfer approvers</h1>
    <p>When a site sends an Inter Unit Transfer request, the people listed below for the site that gives the diesel get a notification in Diesel, on the bell at the top of the page. Only they can open <strong>Approve &amp; Dispatch</strong> for that request.</p>
    <p>With a mobile number, the person also gets each request on Telegram from the PO bot with their own OTP, to give to the person who asked. They link once by sending /start to the PO bot and sharing their number; send them the link beside their name.${botLink(botName) ? ` PO bot link: <a class="bot-link" href="${escape(botLink(botName))}" target="_blank" rel="noopener">${escape(botLink(botName))}</a>` : ''} Reject on Telegram asks for a reason, which goes back to the requester.</p>
    <p>A site with nobody listed is not stuck: anyone who works at that site in Diesel can approve its requests until you add a name for it.</p>
    <h2>Add a person</h2>
    ${error ? `<p role="alert">${escape(error)}</p>` : ''}
    <form class="approver-form" method="post" action="${transferApproversPath}">
      <label>Site they approve for<select name="site" required><option value="">Select site</option>${[everySite, ...sites].map(site => `<option>${escape(site)}</option>`).join('')}</select></label>
      <label>Name<input name="name" required maxlength="80" autocomplete="off"></label>
      <label>Pulse username<input name="pulseLogin" required maxlength="80" autocomplete="off"></label>
      <label>Mobile (for Telegram OTP)<input name="phone" inputmode="numeric" maxlength="14" autocomplete="off" placeholder="10-digit mobile"></label>
      <button>Add</button>
    </form>
    <h2>People who approve (${approvers.length})</h2>
    ${approvers.length ? `<table><thead><tr><th>Site</th><th>Name</th><th>Pulse username</th><th>Mobile</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No one has been added yet.</p>'}`,
  'Inter Unit Transfer approvers', kind);
}

// Registers the administrator's page and returns the list for Entry to consult.
export function registerTransferApprovers(app, { db, publicOrigin, getProfile, isAdmin, startSignIn, now = () => new Date().toISOString(), contactChat, botName = () => '' }) {
  const store = createTransferApprovers(db), sites = entrySites.map(site => site.name);
  const admin = handler => async (request, response, next) => {
    try {
      const profile = await getProfile(request);
      if (!profile) return request.method === 'GET' ? startSignIn(response, transferApproversPath) : response.sendStatus(401);
      const name = profile.name || profile.login;
      if (!isAdmin(profile)) return response.status(403).type('html').send(approverShell(name, `<h1>Inter Unit Transfer approvers</h1>
        <p role="alert">Only a Diesel administrator can change who approves Inter Unit Transfers. Ask an administrator, or ask for your Pulse username to be added to the Diesel administrator list.</p>`, 'Inter Unit Transfer approvers', kind));
      if (request.method !== 'GET' && (request.get('origin') !== publicOrigin || request.get('sec-fetch-site') === 'cross-site')) return response.sendStatus(403);
      response.set('Cache-Control', 'no-store');
      await handler(request, response, { name, login: profile.login.trim().toLowerCase() });
    } catch (error) { next(error); }
  };
  const show = (response, person, error) => response.status(error ? 422 : 200).type('html').send(transferApproversPage({ name: person.name, approvers: store.all(), sites, error, contactChat, botName: botName() }));
  const form = express.urlencoded({ extended: false, limit: '2kb' });
  app.get(transferApproversPath, admin((_request, response, person) => show(response, person)));
  app.post(transferApproversPath, form, admin((request, response, person) => {
    try { store.add(request.body ?? {}, person.login, now()); } catch (error) { return show(response, person, error.message); }
    response.redirect(303, transferApproversPath);
  }));
  app.post(transferApproversPath + '/remove', form, admin((request, response) => {
    const id = Number(request.body?.id);
    if (Number.isSafeInteger(id)) store.remove(id);
    response.redirect(303, transferApproversPath);
  }));
  return store;
}
