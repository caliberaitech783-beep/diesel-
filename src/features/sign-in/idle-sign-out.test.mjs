import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createApp } from '../../server.mjs';
import { openDieselDatabase } from '../../data/database.mjs';
import { createIdleWatch } from './idle-sign-out.mjs';
import { themeHead } from '../theme/theme-toggle.mjs';

const grant = 'g'.repeat(43);

test('a sign-in not used for 15 minutes has ended, and stays ended over a restart', () => {
  const db = openDieselDatabase(':memory:'); let now = 1_000_000;
  const watch = createIdleWatch({ db, now: () => now });
  assert.equal(watch.expired(grant), false, 'a sign-in not seen yet starts its count'); assert.equal(watch.known(grant), false);
  watch.touch(grant); now += 14 * 60_000; assert.equal(watch.expired(grant), false);
  watch.touch(grant); now += 15 * 60_000 + 1; assert.equal(watch.expired(grant), true);
  watch.touch('h'.repeat(43)); now += 5 * 60_000;
  const restarted = createIdleWatch({ db, now: () => now });
  assert.equal(restarted.expired('h'.repeat(43)), false); now += 11 * 60_000; assert.equal(restarted.expired('h'.repeat(43)), true, 'the count carried over the restart');
  restarted.end(grant); restarted.touch(grant); assert.equal(createIdleWatch({ db, now: () => now }).expired(grant), true, 'ended stays ended');
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM sign_in_activity').all()).includes(grant), 'only a hash of the grant is kept');
  db.close();
});

test('Diesel ends an idle sign-in in Pulse too, takes the page’s word for use, and ends a sign-in opened in a new tab', async t => {
  const calls = [], secret = 's'.repeat(43);
  const app = createApp({ env: { WEBSITE_SITE_NAME: 'diesel', DIESEL_PUBLIC_ORIGIN: 'https://diesel.test', DIESEL_SSO_CLIENT_SECRET: secret, DIESEL_IDLE_MINUTES: '0.004', DIESEL_ALLOWED_PULSE_LOGINS: 'maker' },
    fetcher: async (url, options) => { const step = url.pathname.split('/').pop(), body = JSON.parse(options.body); calls.push([step, body]);
      return step === 'validate' ? (calls.some(([name, sent]) => name === 'revoke' && sent.grant === body.grant) ? new Response('', { status: 401 }) : Response.json({ profile: { login: 'maker', name: 'Maker' } })) : new Response(null, { status: 204 }); } });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port, wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const call = (path, { method = 'GET', session = grant, tab = '', document = true } = {}) => fetch(base + path, { method, redirect: 'manual',
    headers: { Origin: 'https://diesel.test', ...(document && method === 'GET' ? { 'Sec-Fetch-Dest': 'document' } : {}), cookie: '__Host-diesel_session=' + session + (tab ? '; __Host-diesel_tab=' + tab : '') } });
  const revoked = () => calls.filter(([step]) => step === 'revoke').map(([, body]) => body);
  // A sign-in from before the tab mark gets one on its next page; a background request never sets it.
  const first = await call('/'), cookies = first.headers.getSetCookie().join('\n');
  assert.match(cookies, /__Host-diesel_tab=[\w-]{43}; Path=\/; Secure; SameSite=Lax/); assert.match(cookies, /__Host-diesel_tab_new=[\w-]{43}; Max-Age=60/); assert.doesNotMatch(cookies, /diesel_tab[^;]*;[^\n]*HttpOnly/);
  assert.equal((await call('/', { tab: 't'.repeat(43) })).headers.getSetCookie().some(cookie => cookie.includes('diesel_tab')), false);
  // Use told by the page keeps it going past the limit (0.24 s here); with no use it ends, in Pulse as well.
  for (let i = 0; i < 4; i++) { await wait(120); assert.equal((await call('/api/sign-in/active', { method: 'POST' })).status, 204); }
  assert.notEqual((await call('/')).headers.get('location')?.startsWith('https://pulse.cmll.in/?dieselSignIn=1'), true); assert.deepEqual(revoked(), []);
  await wait(300);
  assert.match((await call('/')).headers.get('location'), /^https:\/\/pulse\.cmll\.in\/\?dieselSignIn=1/); assert.deepEqual(revoked(), [{ grant, signOut: true }]);
  await call('/api/sign-in/active', { method: 'POST' }); assert.match((await call('/')).headers.get('location'), /dieselSignIn=1/, 'telling of use does not bring it back');
  // The guard of a new tab ends the sign-in: only from Diesel's own pages, and the site and role cookies are left.
  const other = 'o'.repeat(43);
  assert.equal((await fetch(base + '/api/sign-in/end', { method: 'POST', headers: { Origin: 'https://evil.test', cookie: '__Host-diesel_session=' + other } })).status, 403);
  const ended = await call('/api/sign-in/end', { method: 'POST', session: other });
  assert.equal(ended.status, 204); assert.deepEqual(revoked()[1], { grant: other, signOut: true });
  const cleared = ended.headers.getSetCookie().join('\n'); for (const name of ['__Host-diesel_session=;', '__Host-diesel_tab=;', '__Host-diesel_tab_new=;']) assert.ok(cleared.includes(name), name);
  assert.match((await call('/', { session: other })).headers.get('location'), /dieselSignIn=1/);
});

test('every page loads the sign-in guard first, with the idle limit', async () => {
  assert.match(themeHead, /^<script src="\/theme\/assets\/tab-guard\.js" data-idle="15"><\/script>/);
  const guard = await readFile(new URL('../theme/assets/tab-guard.js', import.meta.url), 'utf8');
  for (const part of ['/api/sign-in/end', '/api/sign-in/active', 'sessionStorage', "end('tab')", "end('idle')"]) assert.ok(guard.includes(part), part);
});
