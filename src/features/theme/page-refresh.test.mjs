import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { themeToggle, themeSwitch, pageRefresh } from './theme-toggle.mjs';
import { mastersPage } from '../masters/page.mjs';
import { loginPage } from '../sign-in/page.mjs';

const asset = name => readFileSync(new URL('./assets/' + name, import.meta.url), 'utf8');

test('every signed-in page carries one Refresh button in its top bar, beside the day and night switch', () => {
  assert.match(pageRefresh, /^<span class="page-refresh-wrap"><button type="button" class="page-refresh" data-page-refresh title="Refresh this page \(Alt \+ R\)" aria-label="Refresh this page" aria-keyshortcuts="Alt\+R">/);
  assert.match(pageRefresh, /<svg class="page-refresh-icon"[^>]*aria-hidden="true">/, 'a drawn icon, not a text character');
  assert.doesNotMatch(pageRefresh, /style=/, 'no inline styles, which the security policy blocks');
  assert.equal(themeToggle, pageRefresh + themeSwitch, 'pages that show the switch show the button before it');
  const page = mastersPage({ master: 'item-master', account: 'Guest', guest: true });
  assert.equal(page.split('data-page-refresh').length - 1, 1, 'a master page has the button once');
  assert.ok(page.indexOf('data-page-refresh') < page.indexOf('class="theme-toggle"'));
});

test('the button reloads the page from the script every page loads, and is styled by the stylesheet every page loads', () => {
  const script = asset('theme.js'), css = asset('theme.css');
  assert.match(script, /closest\?\.\('\[data-page-refresh\]'\)/);
  assert.match(script, /location\.reload\(\)/);
  assert.match(script, /event\.altKey[^\n]*event\.code === 'KeyR'/, 'Alt + R refreshes too');
  assert.match(script, /if \(!unsaved\) return reload\(button\);/, 'a page with nothing typed reloads at once');
  assert.match(script, /Keep editing[\s\S]*Refresh anyway/, 'typed and unsaved work is asked about first');
  assert.doesNotMatch(script, /\b(confirm|alert)\(/, 'no browser dialogs');
  assert.match(css, /button\.page-refresh \{[^}]*display: inline-flex;/);
  assert.match(css, /\.page-refresh-ask \{[^}]*position: absolute;/);
  assert.match(css, /@media print \{ \.page-refresh-wrap \{ display: none !important; \} \}/);
});

test('the sign-in page keeps the switch alone', () => {
  const page = loginPage({});
  assert.match(page, /class="theme-toggle"/);
  assert.doesNotMatch(page, /data-page-refresh/);
});
