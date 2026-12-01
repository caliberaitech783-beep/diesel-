import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';
import { createApp } from '../../server.mjs';

async function serve(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

function get(url, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = request(url, { headers, method }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

test('public assets load without Pulse validation; Entry records still require it', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diesel-delivery-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let validations = 0;
  const base = await serve(t, {
    entryReviewDirectory: directory,
    env: { DIESEL_ACCESS_MODE: 'pulse', DIESEL_PUBLIC_ORIGIN: 'https://diesel.test', DIESEL_SSO_CLIENT_SECRET: 's'.repeat(43) },
    fetcher: async () => { validations++; return new Response(null, { status: 401 }); },
  });
  const headers = { Cookie: '__Host-diesel_session=' + 'g'.repeat(43) };
  for (const path of ['/entries/assets/workspace.css', '/entries/assets/entry-form.js', '/entries/assets/qr-decoder.js',
    '/masters/assets/master-form.js', '/master-data/assets/download.js', '/theme/assets/theme.js', '/masters/item-files/xlsx.mjs', '/sign-in.css']) {
    for (const cookie of [{}, headers]) {
      const response = await get(base + path, cookie);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers['set-cookie'], undefined, path);
      assert.equal(response.headers['cache-control'], 'public, max-age=0, must-revalidate', path);
    }
  }
  assert.equal((await get(base + '/entries/assets/missing.js', headers)).status, 404);
  assert.equal(validations, 0, 'Code and styles must never wait for Pulse');
  for (const path of ['/entries/record/private', '/entries/file/private', '/entries/export.csv']) {
    const response = await get(base + path, { ...headers, Accept: 'application/json' });
    assert.equal(response.status, 401, path);
    assert.equal(response.headers['cache-control'], 'no-store', path);
  }
  assert.equal(validations, 3, 'Every protected request still verifies the session');
});

test('unchanged public files return 304 without a body, including the large export libraries', async t => {
  const base = await serve(t, { env: {} });
  for (const path of ['/entries/assets/workspace.css', '/theme/assets/theme.js', '/masters/assets/workspace.css',
    '/master-data/assets/download.js', '/masters/item-files/pdf-lib.mjs', '/sign-in.css']) {
    const initial = await get(base + path);
    assert.equal(initial.status, 200, path);
    assert.ok(initial.headers.etag, path);
    const cached = await get(base + path, { 'If-None-Match': initial.headers.etag });
    assert.equal(cached.status, 304, path);
    assert.equal(cached.body.length, 0, path);
    assert.equal(cached.headers['cache-control'], 'public, max-age=0, must-revalidate', path);
  }
});

test('gzip shrinks styles and HTML while preserving the response and page privacy', async t => {
  const base = await serve(t, { env: {} });
  for (const path of ['/entries/assets/workspace.css', '/?master=item-master']) {
    const plain = await get(base + path, { 'Accept-Encoding': 'identity' });
    const compressed = await get(base + path, { 'Accept-Encoding': 'gzip' });
    assert.equal(compressed.status, 200);
    assert.equal(compressed.headers['content-encoding'], 'gzip');
    assert.match(compressed.headers.vary, /Accept-Encoding/);
    assert.deepEqual(gunzipSync(compressed.body), plain.body);
    assert.ok(compressed.body.length < plain.body.length / 2, path + ' should transfer less than half as much data');
    if (path.startsWith('/?')) assert.equal(compressed.headers['cache-control'], 'no-store');
    const head = await get(base + path, { 'Accept-Encoding': 'gzip' }, 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);
  }
});
