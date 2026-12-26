import { isProof } from './pulse-client.mjs';

// Reuse a verification within one HTTP request, and once for the page immediately
// following a successful callback.
//
// Opening a page does not wait for Pulse each time: a confirmation of the last minute answers at once, and one of the
// last five minutes answers at once while Pulse is asked again behind the page. Pulse saying "no" ends it for the next
// page. A save, and a page after a longer break, always waits for Pulse.
//
// Pulse restarts and has slow moments. A check that fails to get an answer is tried once more, and if Pulse still does
// not answer, a person Pulse confirmed in the last few minutes carries on working. Pulse saying "no" always signs them out.
export function createSessionValidation({ validate, now = Date.now, grace = 10 * 60_000, pause = 400, memory, fresh = 60_000, recent = 5 * 60_000 }) {
  const requests = new WeakMap();
  const handoffs = new Map();
  const handoffLifetime = 5000;
  const handoffLimit = 128;
  const confirmed = new Map();
  const confirmedLimit = 512;
  // Sessions signed out here: an answer still on its way from Pulse never brings one back.
  const ended = new Set(), behind = new Map();
  const lastOf = grant => {
    let last = confirmed.get(grant);
    if (!last) { try { last = memory?.get(grant); } catch { last = undefined; } }
    return last;
  };
  // One question to Pulse at a time for each session, shared by the pages that need it.
  function recheck(grant) {
    let pending = behind.get(grant);
    if (!pending) {
      pending = check(grant).finally(() => behind.delete(grant));
      behind.set(grant, pending);
    }
    return pending;
  }
  function forPage(grant) {
    const last = ended.has(grant) ? undefined : lastOf(grant), age = last ? now() - last.at : Infinity;
    if (!(age >= 0 && age < recent)) return recheck(grant);
    if (age >= fresh) recheck(grant).catch(() => { /* The next page asks again. */ });
    return last.result;
  }
  async function check(grant) {
    let result;
    try { result = await validate(grant); }
    catch {
      await new Promise(resolve => setTimeout(resolve, pause));
      try { result = await validate(grant); }
      catch (error) {
        // Diesel restarts after every update; the confirmation kept in its database carries over the restart.
        const last = ended.has(grant) ? undefined : lastOf(grant);
        if (last && !Object.hasOwn(last.result?.profile || {}, 'dieselAccess') && now() - last.at < grace) return last.result;
        throw error;
      }
    }
    confirmed.delete(grant);
    if (!result?.profile?.login) { try { memory?.delete(grant); } catch { /* As below. */ } }
    else if (!ended.has(grant)) {
      if (confirmed.size >= confirmedLimit) confirmed.delete(confirmed.keys().next().value);
      confirmed.set(grant, { result, at: now() });
      try { memory?.set(grant, { result, at: now() }); } catch { /* Memory is a convenience; the check stands without it. */ }
    }
    return result;
  }

  return {
    verify(request, grant) {
      if (!isProof(grant)) return null;
      if (requests.has(request)) return requests.get(request);
      const handoff = handoffs.get(grant);
      // A write always verifies again, and cannot leave a prior handoff reusable.
      handoffs.delete(grant);
      const page = request.method === 'GET' || request.method === 'HEAD';
      const result = page && handoff?.until > now() ? Promise.resolve(handoff.result)
        : Promise.resolve().then(() => page ? forPage(grant) : check(grant));
      requests.set(request, result);
      return result;
    },
    remember(grant, result) {
      if (!isProof(grant) || !result?.profile?.login) return;
      for (const [key, handoff] of handoffs) {
        if (handoff.until <= now()) handoffs.delete(key);
      }
      handoffs.delete(grant);
      if (handoffs.size >= handoffLimit) handoffs.delete(handoffs.keys().next().value);
      handoffs.set(grant, { result, until: now() + handoffLifetime });
      confirmed.delete(grant);
      confirmed.set(grant, { result, at: now() });
      try { memory?.set(grant, { result, at: now() }); } catch { /* As above. */ }
    },
    forget(grant) { if (ended.size >= 2048) ended.delete(ended.values().next().value); ended.add(grant); handoffs.delete(grant); confirmed.delete(grant); try { memory?.delete(grant); } catch { /* As above. */ } },
  };
}
