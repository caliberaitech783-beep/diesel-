import { mastersPage } from '../masters/page.mjs';
import { themeHead, themeSwitch } from '../theme/theme-toggle.mjs';

const escaped = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export function signInPage({ profile, message, guest, master, masterDataEnabled, masterDataPath } = {}) {
  if (guest || profile) {
    const account = guest ? 'Guest' : `<span>Signed in as ${escaped(profile.name || profile.login)}.</span>
      <form method="post" action="/api/sign-out"><button>Sign out</button></form>`;
    return mastersPage({ master, account, guest, masterDataEnabled, masterDataPath });
  }

  return loginPage({ message });
}

// After Log out. The pages allow a form to go only to Diesel (form-action 'self'), and the browser holds a redirect
// after the form to that too: a redirect to Pulse was stopped and the old page stayed until it was refreshed. So
// Diesel answers with this page, which goes on to Pulse by itself.
export function signedOutPage(next) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="0;url=${escaped(next)}">
  <title>Signed out · Caliber Diesel</title>
  <link rel="stylesheet" href="/sign-in.css">
</head>
<body>
  <main>
    <header><span>CALIBER PULSE</span></header>
    <section aria-labelledby="page-title">
      <h1 id="page-title">You are logged out</h1>
      <a href="${escaped(next)}">Go to sign in</a>
    </section>
  </main>
</body>
</html>`;
}

export function loginPage({ message, guest } = {}) {
  const action = guest ? '<a href="/">Open masters</a>' :
    '<a href="https://pulse.cmll.in/?login=diesel">Back to Diesel sign in</a>';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Caliber Diesel</title>
  ${themeHead}
  <link rel="stylesheet" href="/sign-in.css">
</head>
<body>
  <main>
    <header><span>CALIBER PULSE</span>${themeSwitch}</header>
    <section aria-labelledby="page-title">
      <h1 id="page-title">Diesel</h1>
      ${message ? `<p role="alert">${escaped(message)}</p>` : ''}
      ${action}
    </section>
  </main>
</body>
</html>`;
}
