import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

export const defaultDbPath = fileURLToPath(new URL('../../../data/meterac.db', import.meta.url));
export const defaultDataDir = fileURLToPath(new URL('../../../data', import.meta.url));

export function openDb(file = process.env.METERAC_DB || defaultDbPath) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 15000');
  db.pragma('foreign_keys = ON');
  db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));

  // Леки миграции за вече създадени бази.
  const nodeCols = db.prepare('PRAGMA table_info(nodes)').all().map((c) => c.name);
  if (!nodeCols.includes('uptime30')) {
    db.exec('ALTER TABLE nodes ADD COLUMN uptime30 REAL');
  }

  return db;
}
