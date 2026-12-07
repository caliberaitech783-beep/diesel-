import manifest from '../../../package.json' with { type: 'json' };
import { fileURLToPath } from 'node:url';
import { staticAssets } from '../page-delivery/response-delivery.mjs';

// Owner, 7 December 2026: a page left open after a release says "Update available" with Reload now and
// Later, as Pulse, Pulse-II and HR Pulse do. The page never reloads by itself.
const releasePattern = /^[0-9a-f]{7,64}$/i;

// Every page carries this through the theme head. A build with no release commit (local preview) has no notice.
export function updateNoticeHead(commit = manifest.releaseCommit) {
  if (!releasePattern.test(commit ?? '')) return '';
  return `<link rel="stylesheet" href="/update-notice/assets/update-notice.css"><script defer src="/update-notice/assets/update-notice.js" data-release="${commit}"></script>`;
}

export function registerUpdateNotice(app, { commit = manifest.releaseCommit } = {}) {
  app.use('/update-notice/assets', staticAssets(fileURLToPath(new URL('./assets/', import.meta.url))));
  // Only the release commit: /healthz reads master data, and an open page asks every two minutes.
  app.get('/update-notice/release', (_request, response) => {
    response.json({ commit: releasePattern.test(commit ?? '') ? commit : null });
  });
}
