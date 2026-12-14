import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { themeHead } from './theme-toggle.mjs';

test('every page loads Diesel\'s own fonts, and the security policy lets them load', () => {
  assert.match(themeHead, /<link rel="stylesheet" href="\/theme\/assets\/fonts\.css">/);
  const css = readFileSync(new URL('./assets/fonts.css', import.meta.url), 'utf8');
  for (const [, file] of css.matchAll(/url\(\/theme\/assets\/fonts\/([^)]+\.woff2)\)/g)) assert.ok(existsSync(new URL('./assets/fonts/' + file, import.meta.url)), file + ' is shipped');
  assert.match(css, /input, select, textarea, button[^{]*\{ font-family: var\(--font\) !important; \}/, 'boxes and buttons use the page font');
  for (const file of ['../../server.mjs', '../entries/routes.mjs', '../local-workspace/session.mjs', '../masters/records-routes.mjs'])
    for (const policy of readFileSync(new URL(file, import.meta.url), 'utf8').match(/default-src 'none';[^"`]*/g)) assert.match(policy, /font-src 'self'/, file);
});
