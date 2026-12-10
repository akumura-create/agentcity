import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../server.js';

test('serves the app and refuses outside callers', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentcity-'));
  const { server } = createApp({ dataDir: dir, outbox: path.join(dir, 'out'), demo: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;

  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/vendor/three.core.js')).status, 200);
  assert.equal((await fetch(base + '/..%2fserver.js')).status, 404);
  assert.equal((await fetch(base + '/api/state', { headers: { origin: 'http://evil.example' } })).status, 403);
  assert.equal((await fetch(base + '/api/shift', { method: 'POST', body: '{}', headers: { 'content-type': 'text/plain' } })).status, 415);

  const badHost = await new Promise(r => http.get({ host: '127.0.0.1', port: server.address().port, path: '/api/state', headers: { host: 'evil.example' } }, res => { res.resume(); r(res.statusCode); }));
  assert.equal(badHost, 403);

  const r = await fetch(base + '/api/revenue', { method: 'POST', body: '{"amount":5}', headers: { 'content-type': 'application/json' } });
  assert.equal(r.status, 200);
  assert.equal((await (await fetch(base + '/api/state')).json()).revenue, 5);
});
