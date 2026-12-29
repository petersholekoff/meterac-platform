import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '@meterac/core';

const root = fileURLToPath(new URL('../../../', import.meta.url));

const sofiaDate = (d) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);

test('нови станции автоматично получават bias / pmStuck / rhStuck и се крият от картите', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meterac-quality-'));
  const dbPath = path.join(dir, 'test.db');
  const db = openDb(dbPath);
  const now = Date.now();
  const bucket = Math.floor(now / 300_000) * 300_000;

  // Всички на еднаква височина (0 m), за да е чиста температурната съпоставка.
  const nodes = [
    ['N901', 'BaseA', 42.7, 23.2],
    ['N902', 'BaseB', 42.7, 23.35],
    ['N903', 'BaseC', 42.8, 23.275],
    ['N904', 'NewWarm', 42.6, 23.275], // систематично +7 °C
    ['N905', 'NewStuck', 42.75, 23.2] // RH ~100% и PM2.5 ~1
  ];
  const nodeStmt = db.prepare(
    `INSERT INTO nodes (id, name, location, lat, lon, altitude, online, status_text, uptime30, sensors, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, 1, '✔ 60 s', 99, '{}', ?)`
  );
  for (const [id, name, lat, lon] of nodes) nodeStmt.run(id, name, name, lat, lon, now);

  const readingStmt = db.prepare(
    `INSERT INTO readings (node_id, ts, t, dew, p_raw, p_sea, rh, pm25, pm10, cpm, source)
     VALUES (?, ?, ?, ?, 1013, 1013, ?, ?, NULL, 25, 'current')`
  );
  readingStmt.run('N901', bucket, 5, 0, 60, 15);
  readingStmt.run('N902', bucket, 5, 0, 65, 16);
  readingStmt.run('N903', bucket, 5, 0, 70, 17);
  readingStmt.run('N904', bucket, 12, 7, 65, 12);
  readingStmt.run('N905', bucket, 5, 5, 100, 1);

  const dailyStmt = db.prepare(
    `INSERT INTO daily (node_id, date, t, p, p_sea, dew, rh, pm25, pm10, cpm)
     VALUES (?, ?, ?, 1013, 1013, 0, ?, ?, NULL, 25)`
  );
  for (let i = 0; i < 25; i++) {
    const date = sofiaDate(new Date(now - i * 86_400_000));
    dailyStmt.run('N901', date, 5, 60, 15);
    dailyStmt.run('N902', date, 5, 65, 16);
    dailyStmt.run('N903', date, 5, 70, 17);
    dailyStmt.run('N904', date, 12, 65, 12);
    dailyStmt.run('N905', date, 5, 100, 1);
  }
  db.close();

  const child = spawn(process.execPath, ['apps/api/src/server.js'], {
    cwd: root,
    env: {
      ...process.env,
      METERAC_DB: dbPath,
      PORT: '0',
      HOST: '127.0.0.1',
      TZ: 'Europe/Sofia'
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

  const get = async (p) => (await fetch(address + p)).json();
  const list = await get('/api/nodes');
  const byId = new Map(list.map((n) => [n.id, n]));

  // Новата топла станция се маркира автоматично с bias (без hardcode на ID).
  const warm = byId.get('N904');
  assert.equal(warm.suspect, 1);
  assert.deepEqual(warm.quality_flags, ['bias']);

  // Новата станция със заседнали PM2.5 и RH сензори получава двата флага.
  const stuck = byId.get('N905');
  assert.equal(stuck.suspect, 1);
  assert.ok(stuck.quality_flags.includes('pmStuck'));
  assert.ok(stuck.quality_flags.includes('rhStuck'));

  // Базовите станции остават чисти.
  for (const id of ['N901', 'N902', 'N903']) {
    assert.equal(byId.get(id).suspect, 0, `${id} не бива да е съмнителна`);
    assert.deepEqual(byId.get(id).quality_flags, []);
  }

  // Изключване от картите/таймлапса: bias → всички метрики; pmStuck → pm25; rhStuck → rh.
  const tlT = await get('/api/timelapse?metric=t&hours=24');
  assert.ok(!tlT.stations.some((s) => s.id === 'N904'), 'bias станцията не е в t таймлапса');
  const tlPm = await get('/api/timelapse?metric=pm25&hours=24');
  assert.ok(!tlPm.stations.some((s) => s.id === 'N905'), 'pmStuck не е в pm25 таймлапса');
  const tlRh = await get('/api/timelapse?metric=rh&hours=24');
  assert.ok(!tlRh.stations.some((s) => s.id === 'N905'), 'rhStuck не е в rh таймлапса');
  assert.ok(tlT.stations.some((s) => s.id === 'N905'), 'N905 остава в t таймлапса');
});
