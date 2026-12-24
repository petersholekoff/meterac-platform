#!/usr/bin/env node
/**
 * Онлайн backup на SQLite базата към диск за бекъпи.
 *
 * - използва SQLite Online Backup API (better-sqlite3 `db.backup`), безопасно при работещ API/ingest;
 * - прави междинно копие на локалния диск (там `PRAGMA quick_check` е бърз), после го компресира
 *   директно към диска за бекъпи (sequential write вместо бавни random четения по FUSE/NTFS);
 * - проверява целостта на локалното копие с PRAGMA quick_check;
 * - записва sha256 и пази последните N (по подразбиране 2) архива, триейки по-старите;
 * - логва в data/backup.log.
 *
 * Env:
 *   METERAC_DB            път до базата (по подразбиране data/meterac.db)
 *   METERAC_BACKUP_DIR    директория за бекъпи (по подразбиране data/backups; на практика се задава в data/backup.env)
 *   METERAC_BACKUP_KEEP   брой пазени архиви (по подразбиране 2)
 *   METERAC_BACKUP_WORK_DIR  локална междинна директория (по подразбиране data/backup-work)
 *   METERAC_BACKUP_LOG    път до лога (по подразбиране data/backup.log)
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { defaultDbPath, defaultDataDir } from '@meterac/core';

const dbPath = process.env.METERAC_DB || defaultDbPath;
const backupDir = process.env.METERAC_BACKUP_DIR || path.join(defaultDataDir, 'backups');
const keep = Math.max(1, Number(process.env.METERAC_BACKUP_KEEP) || 2);
const logFile = process.env.METERAC_BACKUP_LOG || path.join(defaultDataDir, 'backup.log');
const workDir = process.env.METERAC_BACKUP_WORK_DIR || path.join(defaultDataDir, 'backup-work');

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.appendFileSync(logFile, line + '\n');
  } catch {
    /* логът не е критичен */
  }
}

function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('data', (d) => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

function human(bytes) {
  const mb = bytes / 1024 / 1024;
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
}

const today = localDate();
// PID в името: два едновременни процеса (или ръчен тест) не си трият взаимно файловете.
const localTmp = path.join(workDir, `meterac-${today}-${process.pid}.db`);
const finalFile = path.join(backupDir, `meterac-${today}.db.zst`);
const partFile = finalFile + '.part';
const shaFile = finalFile + '.sha256';

let db = null;
try {
  if (!fs.existsSync(dbPath)) throw new Error(`няма база на ${dbPath}`);
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });
  // Изчистваме стари междинни файлове от прекъснати/runtime-убити backup-и (> 24 ч).
  for (const f of fs.readdirSync(workDir)) {
    if (!/^meterac-.*\.db(-wal|-shm|-journal)?$/.test(f)) continue;
    const full = path.join(workDir, f);
    try {
      if (Date.now() - fs.statSync(full).mtimeMs > 24 * 3600_000) fs.rmSync(full, { force: true });
    } catch {}
  }
  fs.rmSync(localTmp, { force: true });
  fs.rmSync(partFile, { force: true });

  const srcSize = fs.statSync(dbPath).size;
  const st = fs.statfsSync(workDir);
  const freeBytes = st.bavail * st.bsize;
  if (freeBytes < srcSize + 1024 ** 3) {
    throw new Error(
      `недостатъчно място за междинно копие в ${workDir}: свободни ${human(freeBytes)}, нужни ~${human(srcSize)}`
    );
  }

  log(`старт: ${dbPath} (${human(srcSize)}) → ${backupDir}`);
  const t0 = Date.now();

  db = new Database(dbPath, { readonly: true, fileMustExist: true });
  // Фиксираме WAL snapshot с read транзакция: без нея SQLite Online Backup
  // рестартира от началото при всяко записване от API/ingest и не завършва.
  db.exec('BEGIN');
  db.prepare('SELECT 1 FROM nodes LIMIT 1').get();
  await db.backup(localTmp, {
    progress: ({ totalPages, remainingPages }) => {
      if (totalPages > 0 && (remainingPages % 500 === 0 || remainingPages === 0)) {
        const pct = ((totalPages - remainingPages) / totalPages) * 100;
        process.stdout.write(`\r  backup ${pct.toFixed(1)}%   `);
      }
    }
  });
  db.exec('COMMIT');
  db.close();
  db = null;
  process.stdout.write('\n');
  log(`копие готово за ${((Date.now() - t0) / 1000).toFixed(1)}s (${human(fs.statSync(localTmp).size)})`);

  // Проверка на целостта на локалното копие (бързо, без FUSE random I/O).
  const tCheck = Date.now();
  const checkDb = new Database(localTmp, { readonly: true, fileMustExist: true });
  const check = checkDb.pragma('quick_check', { simple: true });
  checkDb.close();
  if (check !== 'ok') throw new Error(`quick_check върна: ${check}`);
  log(`quick_check: ok (${((Date.now() - tCheck) / 1000).toFixed(1)}s)`);

  // Компресия директно към диска за бекъпи (последователен запис).
  const tZstd = Date.now();
  const zst = spawnSync('zstd', ['-T0', '-6', '-f', '-q', localTmp, '-o', partFile], {
    stdio: 'inherit'
  });
  if (zst.error) throw zst.error;
  if (zst.status !== 0) throw new Error(`zstd неуспешен (${zst.status})`);
  fs.renameSync(partFile, finalFile);
  fs.rmSync(localTmp, { force: true });
  log(`компресия: ${((Date.now() - tZstd) / 1000).toFixed(1)}s`);

  const compSize = fs.statSync(finalFile).size;
  const digest = await sha256(finalFile);
  fs.writeFileSync(shaFile, `${digest}  ${path.basename(finalFile)}\n`);
  log(
    `архив: ${path.basename(finalFile)} (${human(compSize)}, ${((100 * compSize) / srcSize).toFixed(1)}% от суровото) sha256=${digest.slice(0, 12)}…`
  );

  // Ротация: пази последните N архива.
  const archives = fs
    .readdirSync(backupDir)
    .filter((f) => /^meterac-\d{4}-\d{2}-\d{2}\.db\.zst$/.test(f))
    .sort();
  const old = archives.slice(0, Math.max(0, archives.length - keep));
  for (const f of old) {
    fs.rmSync(path.join(backupDir, f), { force: true });
    fs.rmSync(path.join(backupDir, f + '.sha256'), { force: true });
    log(`ротация: изтрит ${f}`);
  }
  log(`готово · общо ${((Date.now() - t0) / 1000).toFixed(1)}s · пазени ${Math.min(archives.length, keep)} архива`);
} catch (e) {
  try {
    db?.close();
  } catch {}
  for (const f of [localTmp, localTmp + '-wal', localTmp + '-shm', partFile, shaFile]) {
    try {
      fs.rmSync(f, { force: true });
    } catch {}
  }
  log(`ГРЕШКА: ${e?.message ?? e}`);
  process.exitCode = 1;
}
