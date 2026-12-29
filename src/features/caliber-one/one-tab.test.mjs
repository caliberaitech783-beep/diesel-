import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createApp } from '../../server.mjs';
import { themeHead } from '../theme/theme-toggle.mjs';
import { oneTabHead } from './one-tab.mjs';

const script = readFileSync(new URL('./assets/one-tab.js', import.meta.url), 'utf8');

// A Diesel page inside a frame: the browser says "visible" whatever the window around it shows.
function framedPage() {
  const state = { asked: [] };
  class Doc extends EventTarget { get visibilityState() { return 'visible'; } get hidden() { return false; } }
  const parent = { postMessage: (message, origin) => state.asked.push({ message, origin }) };
  const window = new EventTarget();
  Object.assign(window, { parent, Event });
  const document = new Doc();
  vm.runInNewContext(script, { window, document, Object, Set, Map });
  const tell = (open, origin = 'https://pulse.cmll.in', source = parent) => {
    const event = new Event('message');
    Object.assign(event, { data: { type: 'caliber-one:tab', open }, origin, source });
    window.dispatchEvent(event);
  };
  return { document, state, tell };
}

test('every Diesel page carries the Caliber One tab script right after the sign-in guard, and the file is served', async t => {
  assert.match(themeHead, /^<script src="\/theme\/assets\/tab-guard\.js"[^>]*><\/script><script src="\/caliber-one\/assets\/one-tab\.js"><\/script>/);
  assert.ok(themeHead.includes(oneTabHead));
  const server = createApp({ env: {} }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/caliber-one/assets/one-tab.js`);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), script);
});

test('a Diesel tab of Caliber One that is not the open one counts as a hidden page until it is opened', () => {
  const { document, state, tell } = framedPage();
  let events = 0;
  document.addEventListener('visibilitychange', () => events++);
  assert.deepEqual(JSON.parse(JSON.stringify(state.asked)), [{ message: { type: 'caliber-one:tab?' }, origin: 'https://pulse.cmll.in' }]);
  assert.equal(document.visibilityState, 'visible');
  tell(false);
  assert.equal(document.visibilityState, 'hidden');
  assert.equal(document.hidden, true);
  assert.equal(events, 1);
  tell(false, 'https://example.com');
  tell(true, 'https://example.com');
  assert.equal(document.visibilityState, 'hidden', 'only Caliber One is believed');
  tell(true);
  assert.equal(document.visibilityState, 'visible');
  assert.equal(events, 2);
});
