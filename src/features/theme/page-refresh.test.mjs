import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { themeToggle, themeSwitch, pageRefresh } from './theme-toggle.mjs';
import { mastersPage } from '../masters/page.mjs';
import { loginPage } from '../sign-in/page.mjs';

const asset = name => readFileSync(new URL('./assets/' + name, import.meta.url), 'utf8');

test('every signed-in page carries one Refresh button in its top bar, beside the day and night switch', () => {
  assert.match(pageRefresh, /^<button type="button" class="page-refresh" data-page-refresh title="Refresh this page to load the latest data" aria-label="Refresh this page">/);
  assert.equal(themeToggle, pageRefresh + themeSwitch, 'pages that show the switch show the button before it');
  const page = mastersPage({ master: 'item-master', account: 'Guest', guest: true });
  assert.equal(page.split('data-page-refresh').length - 1, 1, 'a master page has the button once');
  assert.ok(page.indexOf('data-page-refresh') < page.indexOf('class="theme-toggle"'));
});

test('the button reloads the page from the script every page loads, and is styled by the stylesheet every page loads', () => {
  assert.match(asset('theme.js'), /closest\?\.\('\[data-page-refresh\]'\)[\s\S]{0,200}location\.reload\(\)/);
  assert.match(asset('theme.css'), /\.page-refresh \{[^}]*display: inline-flex;/);
  assert.match(asset('theme.css'), /@media print \{ \.page-refresh \{ display: none !important; \} \}/);
});

test('the sign-in page keeps the switch alone', () => {
  const page = loginPage({});
  assert.match(page, /class="theme-toggle"/);
  assert.doesNotMatch(page, /data-page-refresh/);
});
