import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import express from 'express';
import { registerUpdateNotice, updateNoticeHead } from './update-notice.mjs';
import { themeHead } from '../theme/theme-toggle.mjs';
import { createApp } from '../../server.mjs';

const live = 'a'.repeat(40), next = 'b'.repeat(40), newer = 'c'.repeat(40);
const script = readFileSync(new URL('./assets/update-notice.js', import.meta.url), 'utf8');

test('a released page carries the notice with its commit; a local preview carries none', () => {
  assert.equal(updateNoticeHead(null), '');
  assert.equal(updateNoticeHead('"><script>'), '');
  assert.match(updateNoticeHead(live), new RegExp(`<script defer src="/update-notice/assets/update-notice.js" data-release="${live}"></script>`));
  assert.match(updateNoticeHead(live), /<link rel="stylesheet" href="\/update-notice\/assets\/update-notice\.css">/);
  assert.ok(themeHead.endsWith(updateNoticeHead()), 'every page head carries it');
});

test('the release address answers without sign-in, with the commit only, and the files are served', async t => {
  const app = express();
  registerUpdateNotice(app, { commit: live });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const at = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual(await (await fetch(at + '/update-notice/release')).json(), { commit: live });
  for (const file of ['update-notice.js', 'update-notice.css']) {
    const response = await fetch(`${at}/update-notice/assets/${file}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  }
  const whole = createApp({ env: {} }).listen(0, '127.0.0.1');
  t.after(() => whole.close());
  await new Promise(resolve => whole.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${whole.address().port}/update-notice/release`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { commit: null });
  assert.match(response.headers.get('content-security-policy'), /script-src 'self'; connect-src 'self'/);
});

// The browser script, run against a small stand-in page.
function page({ release = live } = {}) {
  let commit = release, visible = 'visible';
  const listeners = new Map(), timers = [], navigations = [], requests = [];
  const node = tag => ({ tag, children: [], attributes: {}, handlers: {}, textContent: '', className: '',
    append(child) { this.children.push(child); child.parent = this; },
    replaceChildren() { this.children = []; },
    remove() { this.parent.children = this.parent.children.filter(child => child !== this); },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, handler) { this.handlers[name] = handler; } });
  const body = node('body');
  const listen = (name, handler) => listeners.set(name, handler);
  const scope = {
    document: { currentScript: { dataset: { release } }, body, createElement: node, addEventListener: listen,
      get visibilityState() { return visible; } },
    window: { addEventListener: listen },
    location: { href: 'https://pulse-lll.cmll.in/entries/new/E11?site=JOC', replace: url => navigations.push(url) },
    setInterval: (handler, ms) => timers.push({ handler, ms }),
    fetch: async (url, options) => { requests.push([url, options]); if (commit === 'down') throw new Error('restarting'); return { ok: true, json: async () => ({ commit }) }; },
  };
  new Function(...Object.keys(scope), script)(...Object.values(scope));
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const text = item => item.textContent + item.children.map(text).join(' ');
  return { body, timers, navigations, requests, settle,
    release(value) { commit = value; }, hide() { visible = 'hidden'; }, show() { visible = 'visible'; },
    async tick() { await timers[0].handler(); await settle(); },
    notice: () => body.children[0], words: () => body.children[0] ? text(body.children[0]) : '',
    press(label) { body.children[0].children.find(child => child.tag === 'button' && child.textContent === label).handlers.click(); },
    buttons: () => body.children[0].children.filter(child => child.tag === 'button').map(child => child.textContent) };
}

test('the notice shows Reload now and Later only after a new release, and never reloads by itself', async () => {
  const view = page();
  await view.settle();
  assert.deepEqual(view.requests[0], ['/update-notice/release', { cache: 'no-store' }]);
  assert.deepEqual(view.timers.map(timer => timer.ms), [120000]);
  assert.equal(view.notice(), undefined, 'the same release stays quiet');
  view.release('down');
  await view.tick();
  assert.equal(view.notice(), undefined, 'a restart during the release shows nothing');
  view.release(next);
  await view.tick();
  assert.match(view.words(), /Update available/);
  assert.deepEqual(view.buttons(), ['Reload now', 'Later']);
  assert.equal(view.notice().attributes.role, 'status');
  for (let i = 0; i < 5; i++) await view.tick();
  assert.equal(view.body.children.length, 1, 'one notice only');
  assert.equal(view.navigations.length, 0);
});

test('Reload now asks first; No keeps the page, Yes loads the same address once', async () => {
  const view = page();
  view.release(next);
  await view.tick();
  view.press('Reload now');
  assert.match(view.words(), /Unsaved entries on this page will be lost\./);
  assert.deepEqual(view.buttons(), ['Yes, reload', 'No, keep working']);
  assert.equal(view.navigations.length, 0);
  view.press('No, keep working');
  assert.deepEqual(view.buttons(), ['Reload now', 'Later']);
  view.press('Reload now');
  view.press('Yes, reload');
  assert.deepEqual(view.navigations, ['https://pulse-lll.cmll.in/entries/new/E11?site=JOC']);
});

test('Later hides the notice for that release; it returns for a newer one, and goes if the release is rolled back', async () => {
  const view = page();
  view.release(next);
  await view.tick();
  view.press('Later');
  assert.equal(view.notice(), undefined);
  await view.tick();
  assert.equal(view.notice(), undefined, 'the same release stays hidden');
  view.release(newer);
  await view.tick();
  assert.deepEqual(view.buttons(), ['Reload now', 'Later']);
  view.release(live);
  await view.tick();
  assert.equal(view.notice(), undefined, 'the loaded release is live again');
  assert.equal(view.navigations.length, 0);
});

test('a hidden tab does not ask, and a page with no release commit does nothing', async () => {
  const view = page();
  await view.settle();
  const asked = view.requests.length;
  view.hide();
  await view.tick();
  assert.equal(view.requests.length, asked);
  const local = page({ release: '' });
  await local.settle();
  assert.equal(local.requests.length, 0);
  assert.equal(local.timers.length, 0);
});
