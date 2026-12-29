import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));

test('API отговаря на основните endpoint-и', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meterac-api-'));
  const child = spawn(process.execPath, ['apps/api/src/server.js'], {
    cwd: root,
    env: {
      ...process.env,
      METERAC_DB: path.join(dir, 'test.db'),
      PORT: '0',
      HOST: '127.0.0.1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  t.after(() => {
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const address = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('сървърът не стартира: ' + out)), 20_000);
    child.stdout.on('data', (d) => {
      out += d.toString();
      const m = /API listening on (http:\/\/\S+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    child.stderr.on('data', (d) => {
      out += d.toString();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`сървърът излезе (${code}): ${out}`));
    });
  });

  const get = async (p) => {
    const res = await fetch(address + p);
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    return { status: res.status, body };
  };
  const post = async (p, payload) => {
    const res = await fetch(address + p, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    return { status: res.status, body };
  };

  assert.equal((await get('/api/nodes')).status, 200);
  assert.deepEqual((await get('/api/nodes')).body, []);
  assert.equal((await get('/api/cameras')).status, 200);
  assert.equal((await get('/api/summary')).body.nodes, 0);
  assert.equal((await get('/api/nope')).status, 404);
  assert.equal((await get('/api/nodes/N25')).status, 404);
  assert.equal((await get('/api/nodes/N25/climate')).status, 404);
  assert.equal((await get('/api/nodes/N25/aqi')).status, 404);
  const net = await get('/api/network/series?metric=t&res=daily');
  assert.equal(net.status, 200);
  assert.deepEqual(net.body.points, []);
  assert.equal(net.body.nodeId, 'network');
  assert.equal((await get('/api/network/series?metric=nope')).status, 400);
  const adm = await get('/api/admin/suspects');
  assert.equal(adm.status, 200);
  assert.equal(adm.body.total, 0);
  assert.deepEqual(adm.body.suspects, []);
  assert.equal(
    (await get('/api/network/series?metric=t&res=raw&from=1000&to=' + Date.now())).status,
    400
  );
  const tl = await get('/api/timelapse?metric=t&hours=24');
  assert.equal(tl.status, 200);
  assert.deepEqual(tl.body.stations, []);
  assert.ok(tl.body.frames.length >= 287 && tl.body.frames.length <= 289);
  const tlPast = await get('/api/timelapse?metric=t&hours=1&to=1767225600000');
  assert.equal(tlPast.status, 200);
  assert.equal(tlPast.body.frames[tlPast.body.frames.length - 1].ts <= 1767225600000, true);
  assert.equal((await get('/api/timelapse?metric=nope')).status, 400);
  assert.equal((await get('/api/openapi.json')).body.openapi, '3.0.3');
  assert.match((await get('/api/docs')).body, /MeterAC/);
  // Празна база без ingest → health е 503 с обяснение.
  const health = await get('/api/health');
  assert.equal(health.status, 503);
  assert.equal(health.body.ok, false);
  assert.equal(health.body.checks.ingest.ok, false);

  // /api/status на празна база
  const status = await get('/api/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.health.ok, false);
  assert.equal(status.body.health.checks.database.ok, true);
  assert.equal(status.body.backfill.total, 0);
  assert.equal(status.body.alerts.configured, false);
  assert.equal(status.body.alerts.pushSubscriptions, 0);

  // Web Push: ключ, валидация, запис и изтриване на абонамент
  const pushKey = await get('/api/push/key');
  assert.equal(pushKey.status, 200);
  assert.ok(typeof pushKey.body.publicKey === 'string' && pushKey.body.publicKey.length > 40);
  assert.equal(
    (await post('/api/push/subscribe', { endpoint: 'http://x', keys: {} })).status,
    400
  );
  const sub = await post('/api/push/subscribe', {
    endpoint: 'https://push.example.com/abc',
    keys: { p256dh: 'x'.repeat(40), auth: 'y'.repeat(12) },
    stations: ['N25', 'bad-id'],
    lang: 'bg'
  });
  assert.equal(sub.status, 200);
  assert.equal((await get('/api/status')).body.alerts.pushSubscriptions, 1);
  assert.equal(
    (await post('/api/push/unsubscribe', { endpoint: 'https://push.example.com/abc' })).status,
    200
  );
  assert.equal((await get('/api/status')).body.alerts.pushSubscriptions, 0);
});
