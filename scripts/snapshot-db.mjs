#!/usr/bin/env node
/**
 * Дневен snapshot на размера на базата и броя записи (таблица db_snapshots).
 *
 * Env:
 *   METERAC_DB  път до базата (по подразбиране data/meterac.db)
 */
import fs from 'node:fs';
import { defaultDbPath, openDb } from '@meterac/core';

const dbPath = process.env.METERAC_DB || defaultDbPath;
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

function fileSize(p) {
  try {
    return fs.statSync(p).size;
  } catch {
    return 0;
  }
}

if (!fs.existsSync(dbPath)) {
  console.error(`[${now.toISOString()}] ГРЕШКА: няма база на ${dbPath}`);
  process.exit(1);
}

const db = openDb(dbPath);
try {
  const raw = db.prepare('SELECT COALESCE(SUM(rows), 0) AS n FROM backfill').get().n;
  const current = db
    .prepare("SELECT COUNT(*) AS n FROM readings WHERE source = 'current'")
    .get().n;
  const records = raw + current;
  const dbBytes = fileSize(dbPath);
  const walBytes = fileSize(dbPath + '-wal');
  db.prepare(
    `INSERT INTO db_snapshots (day, db_bytes, wal_bytes, records, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(day) DO UPDATE SET
       db_bytes = excluded.db_bytes,
       wal_bytes = excluded.wal_bytes,
       records = excluded.records,
       created_at = excluded.created_at`
  ).run(day, dbBytes, walBytes, records, Date.now());
  console.log(
    `[${now.toISOString()}] snapshot ${day}: ${(dbBytes / 1024 ** 3).toFixed(2)} GB` +
      ` (WAL ${(walBytes / 1024 ** 2).toFixed(1)} MB), ${records.toLocaleString('bg-BG')} записа`
  );
} finally {
  db.close();
}
