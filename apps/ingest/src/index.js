import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  openDb,
  defaultDbPath,
  fetchCurrent,
  fetchMetadata,
  fetchDaily,
  fetchCameraInfo,
  downloadRaw,
  parseRawFile,
  dewPoint,
  seaPressure
} from '@meterac/core';

const CAMERA_ACTIVE_WINDOW_MS = 14 * 24 * 3600_000;

const root = fileURLToPath(new URL('../../../', import.meta.url));
const rawDir = path.join(root, 'data', 'raw');
const db = openDb(process.env.METERAC_DB || defaultDbPath);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ statements

const upsertNodeCurrent = db.prepare(`
  INSERT INTO nodes (id, name, online, status_text, uptime30, altitude, updated_at)
  VALUES (@id, @name, @online, @status, @uptime30, @altitude, @now)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name,
    online = excluded.online,
    status_text = excluded.status_text,
    uptime30 = COALESCE(excluded.uptime30, nodes.uptime30),
    altitude = COALESCE(excluded.altitude, nodes.altitude),
    updated_at = excluded.updated_at
`);

const upsertMetadata = db.prepare(`
  INSERT INTO nodes (id, name, location, lat, lon, altitude, sensors)
  VALUES (@id, @name, @location, @lat, @lon, @altitude, @sensors)
  ON CONFLICT(id) DO UPDATE SET
    location = excluded.location,
    lat = excluded.lat,
    lon = excluded.lon,
    altitude = COALESCE(excluded.altitude, nodes.altitude),
    sensors = excluded.sensors
`);

const insertReading = db.prepare(`
  INSERT OR REPLACE INTO readings
    (node_id, ts, t, dew, p_raw, p_sea, rh, pm25, pm10, cpm, source)
  VALUES
    (@nodeId, @ts, @t, @dew, @pRaw, @pSea, @rh, @pm25, @pm10, @cpm, @source)
`);

const insertReadingIgnore = db.prepare(`
  INSERT OR IGNORE INTO readings
    (node_id, ts, t, dew, p_raw, p_sea, rh, pm25, pm10, cpm, source)
  VALUES
    (@nodeId, @ts, @t, @dew, @pRaw, @pSea, @rh, @pm25, @pm10, @cpm, @source)
`);

const insertDaily = db.prepare(`
  INSERT OR REPLACE INTO daily
    (node_id, date, t, p, p_sea, dew, rh, pm25, pm10, cpm)
  VALUES
    (@nodeId, @date, @t, @p, @pSea, @dew, @rh, @pm25, @pm10, @cpm)
`);

const upsertCamera = db.prepare(`
  INSERT INTO cameras (node_id, video_bytes, video_updated_at, snap_updated_at, active, checked_at)
  VALUES (@nodeId, @videoBytes, @videoUpdatedAt, @snapUpdatedAt, @active, @checkedAt)
  ON CONFLICT(node_id) DO UPDATE SET
    video_bytes = excluded.video_bytes,
    video_updated_at = excluded.video_updated_at,
    snap_updated_at = excluded.snap_updated_at,
    active = excluded.active,
    checked_at = excluded.checked_at
`);

const startRun = db.prepare(`INSERT INTO ingest_runs (kind, started_at, status) VALUES (?, ?, 'running')`);
const finishRun = db.prepare(`UPDATE ingest_runs SET finished_at = ?, status = ?, message = ? WHERE id = ?`);

async function run(kind, fn) {
  const info = startRun.run(kind, Date.now());
  const id = info.lastInsertRowid;
  try {
    const message = await fn();
    finishRun.run(Date.now(), 'ok', message ?? null, id);
    console.log(`[${kind}] ok${message ? ' · ' + message : ''}`);
  } catch (e) {
    finishRun.run(Date.now(), 'error', String(e?.message ?? e), id);
    console.error(`[${kind}] грешка:`, e?.message ?? e);
    throw e;
  }
}

// ------------------------------------------------------------------------ jobs

async function jobCurrent() {
  const list = await fetchCurrent();
  const bucket = Math.floor(Date.now() / 300_000) * 300_000;
  const now = Date.now();
  const tx = db.transaction((items) => {
    for (const n of items) {
      upsertNodeCurrent.run({
        id: n.id,
        name: n.name,
        online: n.online ? 1 : 0,
        status: n.statusText,
        uptime30: n.uptime30,
        altitude: n.altitude,
        now
      });
      if (!n.online) continue;
      insertReading.run({
        nodeId: n.id,
        ts: bucket,
        t: n.t,
        dew: n.dew ?? dewPoint(n.t, n.rh),
        pRaw: n.pRaw,
        pSea: n.pSea ?? seaPressure(n.pRaw, n.altitude, n.t),
        rh: n.rh,
        pm25: n.pm25,
        pm10: null,
        cpm: n.cpm,
        source: 'current'
      });
    }
  });
  tx(list);
  return `${list.length} станции`;
}

async function jobMetadata() {
  const map = await fetchMetadata();
  const tx = db.transaction((entries) => {
    for (const [id, m] of entries) {
      upsertMetadata.run({
        id,
        name: m.location || id,
        location: m.location,
        lat: m.lat,
        lon: m.lon,
        altitude: m.altitude,
        sensors: JSON.stringify(m.sensors)
      });
    }
  });
  tx([...map.entries()]);
  return `${map.size} записа`;
}

async function jobDaily(ids) {
  if (!ids.length) ids = db.prepare('SELECT id FROM nodes ORDER BY id').all().map((r) => r.id);
  const altitudeOf = db.prepare('SELECT altitude FROM nodes WHERE id = ?');
  let total = 0;
  let failed = 0;
  for (const id of ids) {
    try {
      const rows = await fetchDaily(id);
      const altitude = altitudeOf.get(id)?.altitude ?? null;
      const tx = db.transaction((items) => {
        for (const r of items) {
          insertDaily.run({
            nodeId: id,
            date: r.date,
            t: r.t,
            p: r.p,
            pSea: seaPressure(r.p, altitude, r.t),
            dew: dewPoint(r.t, r.rh),
            rh: r.rh,
            pm25: r.pm25,
            pm10: r.pm10,
            cpm: r.cpm
          });
        }
      });
      tx(rows);
      total += rows.length;
      process.stdout.write(`\r[daily] ${id}: ${rows.length} реда (общо ${total})   `);
    } catch (e) {
      failed++;
      process.stdout.write(`\r[daily] ${id}: пропуснат (${e?.message ?? e})   `);
    }
    await sleep(300);
  }
  process.stdout.write('\n');
  return `${total} реда${failed ? `, ${failed} неуспешни` : ''}`;
}

async function jobBackfill(ids, force = false, retryOnly = false) {
  if (!ids.length && retryOnly) {
    ids = db
      .prepare("SELECT node_id FROM backfill WHERE status <> 'done' ORDER BY node_id")
      .all()
      .map((r) => r.node_id);
    if (!ids.length) {
      console.log('[backfill-retry] няма неуспешни/незавършени backfill-и');
      return 'няма неуспешни';
    }
  }
  if (!ids.length) ids = db.prepare('SELECT id FROM nodes ORDER BY id').all().map((r) => r.id);
  const altitudeOf = db.prepare('SELECT altitude FROM nodes WHERE id = ?');
  const stateOf = db.prepare('SELECT status FROM backfill WHERE node_id = ?');
  const markBackfill = db.prepare(`
    INSERT INTO backfill (node_id, status, bytes, rows, downloaded_at)
    VALUES (?, 'done', ?, ?, ?)
    ON CONFLICT(node_id) DO UPDATE SET
      status = 'done', bytes = excluded.bytes, rows = excluded.rows,
      downloaded_at = excluded.downloaded_at, error = NULL
  `);
  const markBackfillError = db.prepare(`
    INSERT INTO backfill (node_id, status, error)
    VALUES (?, 'error', ?)
    ON CONFLICT(node_id) DO UPDATE SET status = 'error', error = excluded.error
  `);
  let failed = 0;

  for (const id of ids) {
    if (!force && stateOf.get(id)?.status === 'done') {
      console.log(`[backfill] ${id}: вече е в базата, пропускам`);
      continue;
    }
    const file = path.join(rawDir, `raw_${id}.csv`);
    try {
      const altitude = altitudeOf.get(id)?.altitude ?? null;

      if (force || !fs.existsSync(file)) {
        console.log(`[backfill] ${id}: изтегляне…`);
        await downloadRaw(id, file, (bytes) =>
          process.stdout.write(`\r[backfill] ${id}: ${(bytes / 1024 / 1024).toFixed(1)} MB`)
        );
        process.stdout.write('\n');
      } else {
        console.log(`[backfill] ${id}: ползвам кеширания файл ${file}`);
      }

      let rows = 0;
      let printed = 0;
      let batch = [];
      const flush = db.transaction((items) => {
        for (const r of items) {
          insertReadingIgnore.run({
            nodeId: id,
            ts: r.ts,
            t: r.t,
            dew: dewPoint(r.t, r.rh),
            pRaw: r.pRaw,
            pSea: seaPressure(r.pRaw, altitude, r.t),
            rh: r.rh,
            pm25: r.pm25,
            pm10: r.pm10,
            cpm: r.cpm,
            source: 'raw'
          });
        }
      });

      await parseRawFile(file, (r) => {
        batch.push(r);
        if (batch.length >= 5000) {
          flush(batch);
          rows += batch.length;
          batch = [];
          if (rows - printed >= 100_000) {
            printed = rows;
            process.stdout.write(`\r[backfill] ${id}: ${rows} реда в базата`);
          }
        }
      });
      if (batch.length) {
        flush(batch);
        rows += batch.length;
      }
      const bytes = fs.statSync(file).size;
      markBackfill.run(id, bytes, rows, Date.now());
      process.stdout.write(`\r[backfill] ${id}: готово · ${rows} реда\n`);
      if (process.env.KEEP_RAW !== '1') fs.rmSync(file, { force: true });
    } catch (e) {
      failed++;
      markBackfillError.run(id, String(e?.message ?? e).slice(0, 500));
      if (process.env.KEEP_RAW !== '1') {
        fs.rmSync(file, { force: true });
        fs.rmSync(`${file}.tmp`, { force: true });
      }
      console.error(`\n[backfill] ${id}: грешка · ${e?.message ?? e}`);
    }
  }
  return failed ? `${failed} неуспешни (ще бъдат повторени от backfill-retry)` : 'всички успешни';
}

async function jobCameras() {
  const ids = db.prepare('SELECT id FROM nodes ORDER BY id').all().map((r) => r.id);
  const checkedAt = Date.now();
  let active = 0;
  let done = 0;
  let i = 0;

  async function worker() {
    while (i < ids.length) {
      const id = ids[i++];
      const { video, snap } = await fetchCameraInfo(id);
      const isActive =
        video.ok && video.modified != null && video.modified > checkedAt - CAMERA_ACTIVE_WINDOW_MS
          ? 1
          : 0;
      if (isActive) active++;
      upsertCamera.run({
        nodeId: id,
        videoBytes: video.ok ? video.bytes : null,
        videoUpdatedAt: video.modified ?? null,
        snapUpdatedAt: snap.modified ?? null,
        active: isActive,
        checkedAt
      });
      done++;
      if (done % 10 === 0) process.stdout.write(`\r[cameras] ${done}/${ids.length} проверени, ${active} активни`);
    }
  }

  await Promise.all(Array.from({ length: 4 }, worker));
  process.stdout.write('\n');
  return `${active} активни от ${ids.length} станции`;
}

async function serve() {
  await run('metadata', jobMetadata);
  await run('current', jobCurrent);
  setInterval(() => run('current', jobCurrent).catch(() => {}), 5 * 60_000);
  setInterval(() => run('daily', () => jobDaily([])).catch(() => {}), 24 * 3600_000);
  setInterval(() => run('cameras', jobCameras).catch(() => {}), 6 * 3600_000);
  console.log('[serve] текущи данни на 5 мин, дневни на 24 ч, камери на 6 ч. Ctrl+C за спиране.');
  await new Promise(() => {});
}

// ------------------------------------------------------------------------ main

const [cmd = 'once', ...rest] = process.argv.slice(2);

try {
  switch (cmd) {
    case 'current':
      await run('current', jobCurrent);
      break;
    case 'metadata':
      await run('metadata', jobMetadata);
      break;
    case 'daily':
      await run('daily', () => jobDaily(rest));
      break;
    case 'backfill':
      await run('backfill', () => jobBackfill(rest));
      break;
    case 'backfill-force':
      await run('backfill', () => jobBackfill(rest, true));
      break;
    case 'backfill-retry':
      await run('backfill', () => jobBackfill(rest, false, true));
      break;
    case 'cameras':
      await run('cameras', jobCameras);
      break;
    case 'once':
      await run('metadata', jobMetadata);
      await run('current', jobCurrent);
      break;
    case 'serve':
      await serve();
      break;
    default:
      console.log(`Употреба: node src/index.js <command>

  once              метаданни + текущи стойности
  current           текущи стойности за всички станции
  metadata          nodes.csv
  daily [ID...]     дневни агрегати (всички или избрани)
  backfill [ID...]   пълна raw история (без ID = всички станции; кешираният файл се трие след запис)
  backfill-force ID...  преизтегля raw файла
  backfill-retry     само неуспешните/незавършени backfill-и (за cron)
  cameras           проверява кои камери са активни
  serve             непрекъснат ingest`);
      process.exitCode = 1;
  }
} finally {
  db.close();
}
