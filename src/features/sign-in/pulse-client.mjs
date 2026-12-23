import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const newProof = () => randomBytes(32).toString('base64url');
export const isProof = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export const challengeFor = verifier => createHash('sha256').update(verifier).digest('base64url');
export const sameProof = (first, second) => isProof(first) && isProof(second)
  && timingSafeEqual(Buffer.from(first), Buffer.from(second));

export function createPulseClient({ origin, secret, fetcher }) {
  if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(origin.hostname)) {
    throw new Error('PULSE_ORIGIN must use HTTPS.');
  }

  return {
    authorizationUrl(state, verifier) {
      // Pulse's interactive handoff can display and resume required onboarding.
      const url = new URL('/', origin);
      url.searchParams.set('dieselSignIn', '1');
      url.searchParams.set('state', state);
      url.searchParams.set('code_challenge', challengeFor(verifier));
      return url.toString();
    },
    // The Site, Region, Equipment, Employee and Driver masters, for a person signed in to Pulse now.
    async masters(grant) {
      // Pulse may read the ERP driver list first, so this waits longer than a sign-in check.
      const result = await this.request('masters', { grant }, 20_000);
      if (!result?.masters) throw new Error('Pulse refused this sign-in or sent no masters.');
      return result;
    },
    async request(operation, payload, timeout = 8000) {
      const response = await fetcher(new URL(`/api/diesel-sso/${operation}`, origin), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
      });
      if ([401, 403, 428].includes(response.status)) return null;
      if (response.status === 204) return {};
      if (!response.ok) throw new Error('Pulse sign-in service unavailable (' + response.status + ').');
      return response.json();
    },
  };
}
