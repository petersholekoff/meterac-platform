import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '@meterac/core';

test('openDb създава схемата и миграциите', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meterac-db-'));
  const db = openDb(path.join(dir, 'test.db'));

  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((r) => r.name);
  for (const t of ['nodes', 'readings', 'daily', 'backfill', 'ingest_runs', 'cameras']) {
    assert.ok(tables.includes(t), `липсва таблица ${t}`);
  }

  const cols = db.prepare('PRAGMA table_info(nodes)').all().map((c) => c.name);
  assert.ok(cols.includes('uptime30'));

  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
