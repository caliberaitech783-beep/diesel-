import { appInstallHead } from '../app-install/app-install.mjs';
import { idleMinutes } from '../sign-in/idle-sign-out.mjs';
import { updateNoticeHead } from '../update-notice/update-notice.mjs';
import { oneTabHead } from '../caliber-one/one-tab.mjs';

// The one head snippet every page carries, so the update notice rides on it.
export const themeHead = `<script src="/theme/assets/tab-guard.js" data-idle="${idleMinutes}"></script>${oneTabHead}<script src="/theme/assets/theme.js"></script>${appInstallHead}<script src="/theme/assets/smart-search.js"></script><script defer src="/theme/assets/dates.js"></script><script defer src="/theme/assets/attachment-preview.js"></script><script defer src="/theme/assets/site-ticks.js"></script><script defer src="/theme/assets/enter-next.js"></script><script type="module" src="/entries/assets/smart-pick.js"></script><script defer src="/theme/assets/number-align.js"></script><script defer src="/theme/assets/register-search.js"></script>
  <link rel="preload" href="/theme/assets/fonts/dm-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/theme/assets/fonts.css"><link rel="stylesheet" href="/theme/assets/theme.css">${updateNoticeHead()}`;

// The day and night switch on its own, for the pages before sign-in.
export const themeSwitch = `<button type="button" class="theme-toggle" role="switch" aria-label="Night mode" aria-checked="false" hidden>
  <span class="theme-toggle-track" aria-hidden="true"><span class="theme-toggle-thumb"></span></span>
  <span class="theme-toggle-label" aria-hidden="true"><span>Day</span><span>Night</span></span>
</button>`;

// One Refresh button in the top bar of every module, beside the day and night switch: it loads the page again with the latest data.
export const pageRefresh = `<span class="page-refresh-wrap"><button type="button" class="page-refresh" data-page-refresh title="Refresh this page (Alt + R)" aria-label="Refresh this page" aria-keyshortcuts="Alt+R">
  <svg class="page-refresh-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.4L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.4L20 15.5"/><path d="M20 20v-4.5h-4.5"/></svg><span class="page-refresh-label">Refresh</span>
</button></span>`;
// What every signed-in page puts in its top bar.
export const themeToggle = pageRefresh + themeSwitch;
