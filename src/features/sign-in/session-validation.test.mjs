import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionValidation } from './session-validation.mjs';

const grant = 'g'.repeat(43);
// Every page waits for Pulse, as with DIESEL_PAGE_CHECKS=every.
const strict = { fresh: 0, recent: 0 };
const verified = { profile: { login: 'maker', dieselMasterAccess: [{ site: 'Jayant', role: 'maker' }] } };

test('managed Diesel menu permissions never fall back to an older grant during a Pulse outage',async()=>{
  let unavailable=false;
  const sessions=createSessionValidation({pause:0,validate:async()=>{if(unavailable)throw new Error('offline');return {profile:{login:'operator',dieselAccess:true,dieselDesktopAccess:['Dashboard'],dieselMobileAccess:[]}};}});
  await sessions.verify({method:'GET'},grant);
  unavailable=true;
  await assert.rejects(sessions.verify({method:'POST'},grant),/offline/);
});

test('handlers in one request share one in-flight Pulse validation; later requests recheck', async () => {
  let calls = 0, finish;
  const sessions = createSessionValidation({ ...strict, validate() {
    calls++;
    return new Promise(resolve => { finish = resolve; });
  } });
  const request = { method: 'GET' };
  const first = sessions.verify(request, grant);
  const second = sessions.verify(request, grant);
  assert.equal(first, second);
  await Promise.resolve();
  assert.equal(calls, 1);
  finish(verified);
  assert.equal(await first, verified);
  assert.equal(await sessions.verify(request, grant), verified);
  const next = sessions.verify({ method: 'GET' }, grant);
  await Promise.resolve();
  assert.equal(calls, 2);
  finish(null);
  assert.equal(await next, null, 'revocation is observed on the next request');
});

test('callback verification is reused only for the immediate page and expires after five seconds', async () => {
  let calls = 0, now = 0;
  const sessions = createSessionValidation({ ...strict, now: () => now, validate: async () => { calls++; return null; } });
  sessions.remember(grant, verified);
  assert.equal(await sessions.verify({ method: 'GET' }, 'o'.repeat(43)), null, 'another grant cannot use the handoff');
  assert.equal(await sessions.verify({ method: 'GET' }, grant), verified);
  assert.equal(calls, 1);
  assert.equal(await sessions.verify({ method: 'GET' }, grant), null, 'the handoff is consumed');
  sessions.remember(grant, verified);
  now = 5000;
  assert.equal(await sessions.verify({ method: 'GET' }, grant), null, 'an expired handoff must recheck');
  assert.equal(calls, 3);
});

test('writes and sign-out discard handoffs; after sign-out an error never falls back to the remembered session', async () => {
  let fail = false, calls = 0;
  const sessions = createSessionValidation({ pause: 0, validate: async () => {
    calls++;
    if (fail) throw new Error('Pulse unavailable');
    return null;
  } });
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    sessions.remember(grant, verified);
    assert.equal(await sessions.verify({ method }, grant), null);
    assert.equal(await sessions.verify({ method: 'GET' }, grant), null);
  }
  sessions.remember(grant, verified);
  sessions.forget(grant);
  fail = true;
  await assert.rejects(sessions.verify({ method: 'GET' }, grant), /Pulse unavailable/);
  assert.equal(calls, 10, 'the failed check was tried twice');
  assert.equal(sessions.verify({ method: 'GET' }, 'bad-cookie'), null);
});

test('one failed Pulse call is shared by a request without caching failure for another request', async () => {
  let calls = 0;
  const sessions = createSessionValidation({ pause: 0, validate: async () => {
    if (++calls <= 2) throw new Error('Pulse unavailable');
    return verified;
  } });
  const request = { method: 'GET' };
  await assert.rejects(sessions.verify(request, grant), /Pulse unavailable/);
  await assert.rejects(sessions.verify(request, grant), /Pulse unavailable/);
  assert.equal(calls, 2, 'one check, tried twice, shared by the request');
  assert.equal(await sessions.verify({ method: 'GET' }, grant), verified);
  assert.equal(calls, 3);
});

test('a Pulse check that gets no answer is tried again, then a person confirmed minutes ago carries on', async () => {
  let now = 0, calls = 0, mode = 'ok';
  const sessions = createSessionValidation({ ...strict, now: () => now, pause: 0, validate: async () => {
    calls++;
    if (mode === 'down' || (mode === 'blip' && calls % 2 === 1)) throw new Error('Pulse sign-in service unavailable.');
    return mode === 'revoked' ? null : verified;
  } });
  await assert.rejects(async () => { mode = 'down'; await sessions.verify({ method: 'GET' }, grant); }, /unavailable/, 'nobody is let in unconfirmed');
  mode = 'ok'; calls = 0;
  assert.equal(await sessions.verify({ method: 'GET' }, grant), verified);
  mode = 'blip'; calls = 0;
  assert.equal(await sessions.verify({ method: 'POST' }, grant), verified, 'one failed attempt is retried');
  assert.equal(calls, 2);
  mode = 'down'; now = 9 * 60_000;
  assert.equal(await sessions.verify({ method: 'POST' }, grant), verified, 'Pulse down: the last confirmation holds for a few minutes');
  await assert.rejects(sessions.verify({ method: 'GET' }, 'o'.repeat(43)), /unavailable/, 'another session is not covered');
  now = 21 * 60_000;
  await assert.rejects(sessions.verify({ method: 'GET' }, grant), /unavailable/, 'the confirmation has run out');
  mode = 'ok'; assert.equal(await sessions.verify({ method: 'GET' }, grant), verified);
  mode = 'revoked'; assert.equal(await sessions.verify({ method: 'GET' }, grant), null, 'Pulse saying no signs the person out');
  mode = 'down'; await assert.rejects(sessions.verify({ method: 'GET' }, grant), /unavailable/, 'and a refusal is never bridged');
  mode = 'ok'; await sessions.verify({ method: 'GET' }, grant); sessions.forget(grant);
  mode = 'down'; await assert.rejects(sessions.verify({ method: 'GET' }, grant), /unavailable/, 'signing out ends it');
});

test('a person Pulse confirmed just before Diesel restarted keeps working while Pulse does not answer', async () => {
  const { openDieselDatabase } = await import('../../data/database.mjs');
  const { createSessionMemory } = await import('./session-memory.mjs');
  const db = openDieselDatabase(':memory:'), grant = 'g'.repeat(43);
  let now = 1_000_000, up = true;
  const validate = async () => { if (!up) throw Error('Pulse did not answer'); return { profile: { login: 'ashish' } }; };
  const before = createSessionValidation({ now: () => now, pause: 0, validate, memory: createSessionMemory(db, { now: () => now }) });
  assert.equal((await before.verify({ method: 'POST' }, grant)).profile.login, 'ashish');
  // Diesel restarts (a new instance with no memory of its own) and Pulse is slow for a moment.
  up = false; now += 60_000;
  const after = createSessionValidation({ now: () => now, pause: 0, validate, memory: createSessionMemory(db, { now: () => now }) });
  assert.equal((await after.verify({ method: 'POST' }, grant)).profile.login, 'ashish');
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM sign_in_confirmations').all()).includes(grant), 'only a hash of the grant is kept');
  // Past the grace, a check Pulse does not answer is still refused.
  now += 11 * 60_000;
  await assert.rejects(() => after.verify({ method: 'POST' }, grant));
});

test('pages reuse a recent Pulse confirmation; saves always ask, and a refusal or sign-out ends it', async () => {
  let now = 1_000_000, calls = 0, answer = verified, hold;
  const sessions = createSessionValidation({ now: () => now, pause: 0, validate: async () => { calls++; if (hold) await hold; if (answer instanceof Error) throw answer; return answer; } });
  const page = () => sessions.verify({ method: 'GET' }, grant), save = () => sessions.verify({ method: 'POST' }, grant), settle = () => new Promise(resolve => setTimeout(resolve, 5));
  await page(); for (let i = 0; i < 5; i++) assert.equal(await page(), verified);
  assert.equal(calls, 1, 'five more pages within a minute ask nothing');
  await save(); assert.equal(calls, 2, 'a save asks');
  // After a minute the page opens at once and Pulse is asked once behind it, however slow Pulse is.
  let release; hold = new Promise(resolve => { release = resolve; }); now += 90_000;
  assert.equal(await page(), verified); assert.equal(await page(), verified); assert.equal(calls, 3);
  answer = null; release(); hold = undefined; await settle();
  assert.equal(await page(), null, 'access removed in Pulse: the next page is refused');
  answer = verified; await page(); const before = calls; now += 6 * 60_000; answer = null;
  assert.equal(await page(), null, 'after a longer break the page waits for Pulse'); assert.equal(calls, before + 1);
  // Signed out while a check is still on its way: it does not come back.
  answer = verified; await page(); now += 90_000; hold = new Promise(resolve => { release = resolve; });
  await page(); sessions.forget(grant); release(); hold = undefined; await settle(); answer = null;
  assert.equal(await page(), null);
});
