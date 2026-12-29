import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { openDb } from '@meterac/core';

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const script = path.join(root, 'scripts', 'check-alerts.mjs');

function makeEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meterac-alerts-'));
  const dbPath = path.join(dir, 'test.db');
  const db = openDb(dbPath);
  db.prepare("INSERT INTO nodes (id, name, online) VALUES ('N25', 'Troyan', 1)").run();
  db.close();
  return { dir, dbPath, configPath: path.join(dir, 'alerts.json'), statePath: path.join(dir, 'state.json') };
}

async function startWebhook() {
  const texts = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      try {
        texts.push(JSON.parse(body).text);
      } catch {
        texts.push(body);
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return { texts, url: `http://127.0.0.1:${port}/hook`, close: () => server.close() };
}

async function runAlerts(env, webhookUrl) {
  const res = await execFileAsync(process.execPath, [script], {
    cwd: root,
    env: {
      ...process.env,
      METERAC_DB: env.dbPath,
      METERAC_ALERTS_CONFIG: env.configPath,
      METERAC_ALERTS_STATE: env.statePath,
      METERAC_ALERTS_WEBHOOK: webhookUrl
    }
  });
  return res.stdout;
}

function addReading(dbPath, ts, t) {
  const db = openDb(dbPath);
  db.prepare("INSERT INTO readings (node_id, ts, t, source) VALUES ('N25', ?, ?, 'current')").run(ts, t);
  db.close();
}

function readState(env) {
  try {
    return JSON.parse(fs.readFileSync(env.statePath, 'utf8'));
  } catch {
    return {};
  }
}

test('check-alerts: колебание около прага не праща recovery без изпратен trigger', async (t) => {
  const env = makeEnv();
  const hook = await startWebhook();
  t.after(() => {
    hook.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  });
  fs.writeFileSync(
    env.configPath,
    JSON.stringify({
      cooldownMin: 60,
      notifyRecovery: true,
      rules: [{ id: 't-high', type: 'threshold', station: 'N25', metric: 't', op: '>', value: 10 }]
    })
  );
  const base = Date.now() - 10 * 60_000;
  let seq = 0;

  // trigger (cooldown от 1970 е изтекъл)
  addReading(env.dbPath, base + ++seq * 1000, 11);
  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 1);
  assert.match(hook.texts[0], /trigger|T = 11/);
  assert.equal(readState(env)['t-high:N25'].firing, true);

  // пада под прага → recovery
  addReading(env.dbPath, base + ++seq * 1000, 9);
  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 2);
  assert.match(hook.texts[1], /възстановено|рамките на прага/);

  // пак над прага в рамките на cooldown → pending, без известие
  addReading(env.dbPath, base + ++seq * 1000, 11);
  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 2);
  assert.equal(readState(env)['t-high:N25'].pending, true);
  assert.equal(readState(env)['t-high:N25'].firing, true);

  // отново под прага преди да е изтекъл cooldown → тихо изчистване, БЕЗ recovery
  addReading(env.dbPath, base + ++seq * 1000, 9);
  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 2);
  assert.equal(readState(env)['t-high:N25'].firing, false);
  assert.equal(readState(env)['t-high:N25'].pending, false);
});

test('check-alerts: старо измерване не държи прагово правило задействано', async (t) => {
  const env = makeEnv();
  const hook = await startWebhook();
  t.after(() => {
    hook.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  });
  fs.writeFileSync(
    env.configPath,
    JSON.stringify({
      rules: [{ id: 't-high', type: 'threshold', station: 'N25', metric: 't', op: '>', value: 10, cooldownMin: 0 }]
    })
  );
  // старо измерване (преди 2 часа) над прага → не се задейства
  addReading(env.dbPath, Date.now() - 2 * 3600_000, 25);
  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 0);
  assert.equal(readState(env)['t-high:N25']?.firing ?? false, false);

  // ако е било задействано, при старо измерване се изчиства тихо (без recovery)
  fs.writeFileSync(
    env.statePath,
    JSON.stringify({ 't-high:N25': { firing: true, pending: false, lastNotifiedAt: 1, lastDay: null } })
  );
  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 0);
  assert.equal(readState(env)['t-high:N25'].firing, false);
});

test('check-alerts: заседнал сензор trigger → recovery и тихо изчистване при офлайн', async (t) => {
  const env = makeEnv();
  const hook = await startWebhook();
  t.after(() => {
    hook.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  });
  fs.writeFileSync(
    env.configPath,
    JSON.stringify({
      cooldownMin: 0,
      notifyRecovery: true,
      rules: [
        {
          id: 'stuck-t',
          type: 'stuck',
          station: 'N25',
          metric: 't',
          windowMin: 60,
          minSamples: 8,
          minSpanMin: 40
        }
      ]
    })
  );
  const now = Date.now();
  for (let i = 10; i >= 1; i--) addReading(env.dbPath, now - i * 5 * 60_000, 4.2);
  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 1);
  assert.match(hook.texts[0], /заседнал сензор/);
  assert.equal(readState(env)['stuck-t:N25'].firing, true);

  // още един цикъл — без повторение
  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 1);

  // стойността се променя → recovery
  addReading(env.dbPath, now - 30_000, 6.1);
  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 2);
  assert.match(hook.texts[1], /отново се променя/);
  assert.equal(readState(env)['stuck-t:N25'].firing, false);

  // офлайн (няма скорошни данни) → правилото се изчиства тихо, без recovery
  fs.writeFileSync(
    env.statePath,
    JSON.stringify({ 'stuck-t:N25': { firing: true, pending: false, lastNotifiedAt: 1, lastDay: null } })
  );
  const db = openDb(env.dbPath);
  db.prepare("DELETE FROM readings WHERE node_id = 'N25'").run();
  db.close();
  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 2);
  assert.equal(readState(env)['stuck-t:N25'].firing, false);
});

test('check-alerts: правило без station важи за всички станции', async (t) => {
  const env = makeEnv();
  const hook = await startWebhook();
  t.after(() => {
    hook.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  });
  fs.writeFileSync(
    env.configPath,
    JSON.stringify({
      cooldownMin: 60,
      rules: [{ id: 't-high', type: 'threshold', metric: 't', op: '>', value: 10 }]
    })
  );
  const db = openDb(env.dbPath);
  db.prepare("INSERT INTO nodes (id, name, online) VALUES ('N26', 'Sofia', 1)").run();
  const ts = Date.now() - 60_000;
  const ins = db.prepare(
    "INSERT INTO readings (node_id, ts, t, source) VALUES (?, ?, ?, 'current')"
  );
  ins.run('N25', ts, 12);
  ins.run('N26', ts, 13);
  db.close();

  await runAlerts(env, hook.url);
  assert.equal(hook.texts.length, 2);
  assert.ok(hook.texts.some((x) => x.includes('N25 Troyan')));
  assert.ok(hook.texts.some((x) => x.includes('N26 Sofia')));
  const state = readState(env);
  assert.equal(state['t-high:N25'].firing, true);
  assert.equal(state['t-high:N26'].firing, true);
});

test('check-alerts: неизвестна станция се пропуска с предупреждение', async (t) => {
  const env = makeEnv();
  const hook = await startWebhook();
  t.after(() => {
    hook.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  });
  fs.writeFileSync(
    env.configPath,
    JSON.stringify({
      rules: [{ id: 'ghost', type: 'offline', station: 'N999', afterMin: 15 }]
    })
  );
  const out = await runAlerts(env, hook.url);
  assert.match(out, /N999 не съществува/);
  assert.equal(hook.texts.length, 0);
  assert.ok(!Object.keys(readState(env)).some((k) => k.startsWith('ghost')));
});
