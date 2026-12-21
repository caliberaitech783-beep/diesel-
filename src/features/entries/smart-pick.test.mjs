import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const asset = name => readFileSync(new URL('./assets/' + name, import.meta.url), 'utf8');

// The site's security policy (style-src 'self') blocks a <style> added by script. When the floating rule lived only in
// such a block, an open list stayed "absolute" inside its box and landed far from it, on every form.
test('the open search list is placed by the stylesheet every entry page loads, not by a style added from script', () => {
  const script = asset('smart-pick.js'), css = asset('workspace.css');
  assert.match(script, /list\.classList\.add\('is-floating'\)/, 'the script still marks an open list as floating');
  assert.match(css, /\.smart-pick-list\.is-floating\s*\{[^}]*position:\s*fixed;[^}]*\}/, 'workspace.css fixes a floating list to the place the script works out');
  assert.ok(css.indexOf('.smart-pick-list.is-floating') > css.indexOf('.smart-pick-list {'), 'the floating rule comes after the base rule');
  assert.doesNotMatch(script, /createElement\('style'\)|insertRule/, 'no styles are added from script, where the security policy would block them');
});
