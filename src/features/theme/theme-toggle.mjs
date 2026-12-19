import { appInstallHead } from '../app-install/app-install.mjs';
import { updateNoticeHead } from '../update-notice/update-notice.mjs';

// The one head snippet every page carries, so the update notice rides on it.
export const themeHead = `<script src="/theme/assets/theme.js"></script>${appInstallHead}<script src="/theme/assets/smart-search.js"></script><script defer src="/theme/assets/dates.js"></script><script defer src="/theme/assets/site-ticks.js"></script><script defer src="/theme/assets/enter-next.js"></script><script type="module" src="/entries/assets/smart-pick.js"></script><script defer src="/theme/assets/number-align.js"></script><script defer src="/theme/assets/register-search.js"></script>
  <link rel="preload" href="/theme/assets/fonts/dm-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/theme/assets/fonts.css"><link rel="stylesheet" href="/theme/assets/theme.css">${updateNoticeHead()}`;

export const themeToggle = `<button type="button" class="theme-toggle" role="switch" aria-label="Night mode" aria-checked="false" hidden>
  <span class="theme-toggle-track" aria-hidden="true"><span class="theme-toggle-thumb"></span></span>
  <span class="theme-toggle-label" aria-hidden="true"><span>Day</span><span>Night</span></span>
</button>`;
