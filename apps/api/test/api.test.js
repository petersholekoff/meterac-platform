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

  assert.equal((await get('/api/nodes')).status, 200);
  assert.deepEqual((await get('/api/nodes')).body, []);
  assert.equal((await get('/api/cameras')).status, 200);
  assert.equal((await get('/api/summary')).body.nodes, 0);
  assert.equal((await get('/api/nope')).status, 404);
  assert.equal((await get('/api/nodes/N25')).status, 404);
  assert.equal((await get('/api/openapi.json')).body.openapi, '3.0.3');
  assert.match((await get('/api/docs')).body, /MeterAC/);
  // Празна база без ingest → health е 503 с обяснение.
  const health = await get('/api/health');
  assert.equal(health.status, 503);
  assert.equal(health.body.ok, false);
  assert.equal(health.body.checks.ingest.ok, false);
});
