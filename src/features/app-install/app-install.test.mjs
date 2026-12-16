import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { registerAppInstall, manifest, serviceWorker, appInstallHead } from './app-install.mjs';
import { themeHead } from '../theme/theme-toggle.mjs';

test('Diesel installs as an app: manifest, icons, a worker named for the release, and the head on every page', async () => {
  assert.equal(manifest.name, 'Caliber Diesel');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'));
  assert.ok(themeHead.includes(appInstallHead));
  const worker = serviceWorker('abc1234');
  assert.match(worker, /diesel-assets-abc1234/);
  assert.match(worker, /request\.method !== 'GET'/, 'only reading is cached; saving always goes to the server');
  const app = express(); registerAppInstall(app, { release: 'abc1234' });
  const server = app.listen(0); const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const listed = await fetch(base + '/manifest.webmanifest');
    assert.equal(listed.status, 200); assert.match(listed.headers.get('content-type'), /manifest\+json/);
    const sw = await fetch(base + '/sw.js');
    assert.equal(sw.headers.get('service-worker-allowed'), '/');
    assert.equal((await fetch(base + '/app-install/assets/icon-512.png')).status, 200);
  } finally { server.close(); }
});
