import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { openDb } from '@meterac/core';

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const script = path.join(root, 'scripts', 'snapshot-db.mjs');

test('snapshot-db записва дневен snapshot на размера и записите', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meterac-snapshot-'));
  const dbPath = path.join(dir, 'test.db');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const db = openDb(dbPath);
  db.prepare("INSERT INTO nodes (id, name, online) VALUES ('N25', 'Troyan', 1)").run();
  const bf = db.prepare(
    "INSERT INTO backfill (node_id, status, rows) VALUES (?, 'done', ?)"
  );
  bf.run('N25', 100);
  bf.run('N06', 50);
  db.prepare(
    "INSERT INTO readings (node_id, ts, t, source) VALUES ('N25', 1, 2, 'current')"
  ).run();
  db.close();

  const run = () =>
    execFileAsync(process.execPath, [script], {
      cwd: root,
      env: { ...process.env, METERAC_DB: dbPath }
    });
  const res = await run();
  assert.match(res.stdout, /snapshot \d{4}-\d{2}-\d{2}/);

  const check = openDb(dbPath);
  const rows = check.prepare('SELECT * FROM db_snapshots').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].records, 151); // 100 + 50 backfill + 1 current
  assert.ok(rows[0].db_bytes > 0);
  check.close();

  // повторно пускане в същия ден обновява същия ред, без дубликат
  await run();
  const check2 = openDb(dbPath);
  assert.equal(check2.prepare('SELECT COUNT(*) AS n FROM db_snapshots').get().n, 1);
  check2.close();
});
