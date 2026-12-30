import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyCompress from '@fastify/compress';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  openDb,
  defaultDbPath,
  isPlausibleReading,
  seaPressure,
  round1,
  SEASON_TEMP_DEVIATION,
  buildAqiYear,
  buildClimateHistory,
  loadOrCreateVapid
} from '@meterac/core';
import { openapi, renderDocs } from './openapi.js';

const dbPath = process.env.METERAC_DB || defaultDbPath;
const db = openDb(dbPath);
const dataDir = path.dirname(dbPath);
const vapid = loadOrCreateVapid(dataDir);
const app = Fastify({
  logger: { level: 'warn' },
  // Доверяваме X-Forwarded-For само на локалния reverse proxy/tunnel,
  // за да не може клиент от LAN да подправи IP-то и да заобиколи rate limit-а.
  trustProxy: (address) =>
    address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
});

// ETag за кешираните JSON отговори (преди компресията — хешът е на некомпресирания payload).
app.addHook('onSend', async (req, reply, payload) => {
  if (String(req.url || '').startsWith('/api/')) {
    reply.header('X-Robots-Tag', 'noindex, nofollow');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return payload;
  if (typeof payload !== 'string' || payload.length === 0) return payload;
  const ct = String(reply.getHeader('content-type') || '');
  if (!ct.includes('application/json')) return payload;
  const cc = String(reply.getHeader('cache-control') || '');
  if (cc.includes('no-store')) return payload;
  const etag = `"${crypto.createHash('sha1').update(payload).digest('base64url').slice(0, 22)}"`;
  reply.header('etag', etag);
  const inm = String(req.headers['if-none-match'] || '');
  if (inm && inm.split(',').map((s) => s.trim()).includes(etag)) {
    reply.code(304);
    return '';
  }
  return payload;
});

await app.register(fastifyCompress, { global: true, threshold: 1024 });

await app.register(fastifyHelmet, {
  crossOriginEmbedderPolicy: false,
  // X-Frame-Options се слага в onSend hook-а по-долу (за /embed.html трябва да липсва).
  xFrameOptions: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: [
        "'self'",
        'data:',
        'blob:',
        'https://tile.openstreetmap.org',
        'https://tile.openstreetmap.de',
        'https://*.basemaps.cartocdn.com',
        'https://server.arcgisonline.com',
        'https://services.arcgisonline.com',
        'https://meter.ac'
      ],
      mediaSrc: ["'self'", 'https://meter.ac'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: null
    }
  }
});

await app.register(fastifyRateLimit, {
  global: true,
  max: 600,
  timeWindow: '1 minute'
});

// Леки in-memory метрики за API-то (показват се в демо администрацията).
const metricsState = {
  startedAt: Date.now(),
  requests: 0,
  errors4xx: 0,
  errors5xx: 0,
  rateLimited: 0,
  routes: new Map()
};
app.addHook('onResponse', async (req, reply) => {
  const pathname = String(req.url || '').split('?')[0];
  if (!pathname.startsWith('/api/') || pathname === '/api/admin/metrics') return;
  const route = (req.routeOptions && req.routeOptions.url) || pathname;
  const key = `${req.method} ${route}`;
  const status = reply.statusCode;
  const elapsed = Number(reply.elapsedTime) || 0;
  metricsState.requests++;
  if (status === 429) metricsState.rateLimited++;
  if (status >= 500) metricsState.errors5xx++;
  else if (status >= 400) metricsState.errors4xx++;
  let m = metricsState.routes.get(key);
  if (!m) {
    m = { count: 0, totalMs: 0, maxMs: 0, errors: 0 };
    metricsState.routes.set(key, m);
  }
  m.count++;
  m.totalMs += elapsed;
  if (elapsed > m.maxMs) m.maxMs = elapsed;
  if (status >= 400) m.errors++;
});

// /embed.html е предназначен за вграждане в iframe на други сайтове → разрешаваме
// framing само за него (иначе Helmet слага frame-ancestors 'none', X-Frame-Options и CORP).
app.addHook('onSend', async (req, reply, payload) => {
  const pathname = String(req.url || '').split('?')[0];
  if (pathname === '/embed.html') {
    const csp = String(reply.getHeader('content-security-policy') || '');
    if (csp) {
      reply.header(
        'content-security-policy',
        csp.replace("frame-ancestors 'none'", 'frame-ancestors *')
      );
    }
    reply.removeHeader('x-frame-options');
    reply.header('cross-origin-resource-policy', 'cross-origin');
  } else {
    reply.header('x-frame-options', 'SAMEORIGIN');
  }
  return payload;
});

const NODE_SELECT = `
  SELECT n.id, n.name, n.location, n.lat, n.lon, n.altitude, n.online, n.uptime30,
         n.status_text, n.sensors, n.updated_at,
         r.ts AS last_ts, r.t, r.dew, r.p_raw, r.p_sea, r.rh, r.pm25, r.cpm
  FROM nodes n
  LEFT JOIN readings r ON r.node_id = n.id
    AND r.ts = (SELECT MAX(ts) FROM readings r2 WHERE r2.node_id = n.id)
`;

const nodesStmt = db.prepare(`${NODE_SELECT} ORDER BY n.name COLLATE NOCASE`);
const backfillStmt = db.prepare(`SELECT * FROM backfill WHERE node_id = ?`);
const dailyStatsStmt = db.prepare(
  `SELECT COUNT(*) AS n, MIN(date) AS first, MAX(date) AS last FROM daily WHERE node_id = ?`
);
const rawRangeStmt = db.prepare(
  'SELECT MIN(ts) AS first, MAX(ts) AS last FROM readings WHERE node_id = ?'
);
const summaryStmt = db.prepare(`SELECT COUNT(*) AS n, SUM(online) AS online FROM nodes`);
const currentCountStmt = db.prepare(
  `SELECT COUNT(*) AS n FROM readings WHERE source = 'current'`
);
const backfillSumStmt = db.prepare(`SELECT COALESCE(SUM(rows), 0) AS n FROM backfill`);
const dailyMinStmt = db.prepare(`SELECT MIN(date) AS d FROM daily`);
const dailyArchiveStmt = db.prepare(
  `SELECT COUNT(*) AS n, MIN(date) AS first, MAX(date) AS last FROM daily`
);
const recentRunsStmt = db.prepare(
  `SELECT kind, status, started_at, finished_at, message FROM ingest_runs
   ORDER BY id DESC LIMIT 40`
);
const backfillStatsStmt = db.prepare(
  `SELECT status, COUNT(*) AS n, MAX(downloaded_at) AS last FROM backfill GROUP BY status`
);
const backfillErrorsStmt = db.prepare(
  `SELECT node_id, error, downloaded_at FROM backfill WHERE status <> 'done' ORDER BY node_id LIMIT 30`
);
const camerasStatsStmt = db.prepare(
  `SELECT COUNT(*) AS total, COALESCE(SUM(active), 0) AS active, MAX(checked_at) AS last FROM cameras`
);
const upsertPushStmt = db.prepare(`
  INSERT INTO push_subscriptions (endpoint, p256dh, auth, lang, stations, created_at, updated_at)
  VALUES (@endpoint, @p256dh, @auth, @lang, @stations, @now, @now)
  ON CONFLICT(endpoint) DO UPDATE SET
    p256dh = excluded.p256dh,
    auth = excluded.auth,
    lang = excluded.lang,
    stations = excluded.stations,
    updated_at = excluded.updated_at
`);
const deletePushStmt = db.prepare(`DELETE FROM push_subscriptions WHERE endpoint = ?`);
const countPushStmt = db.prepare(`SELECT COUNT(*) AS n FROM push_subscriptions`);
const perDayCountStmt = db.prepare(
  `SELECT COUNT(*) AS n FROM readings WHERE node_id = ? AND ts >= ? AND ts < ?`
);
const dailyCoverageStmt = db.prepare(
  `SELECT date, COUNT(*) AS n FROM daily WHERE date >= ? AND date <= ? GROUP BY date`
);
const upsertSnapshotStmt = db.prepare(`
  INSERT INTO db_snapshots (day, db_bytes, wal_bytes, records, created_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(day) DO UPDATE SET
    db_bytes = excluded.db_bytes,
    wal_bytes = excluded.wal_bytes,
    records = excluded.records,
    created_at = excluded.created_at
`);
const selectSnapshotsStmt = db.prepare(
  `SELECT day, db_bytes, wal_bytes, records, created_at FROM db_snapshots WHERE day >= ? ORDER BY day`
);
const lastRunStmt = db.prepare(
  `SELECT kind, status, finished_at FROM ingest_runs ORDER BY id DESC LIMIT 1`
);
const camerasStmt = db.prepare(`
  SELECT c.node_id, n.name, n.location, c.video_bytes, c.video_updated_at,
         c.snap_updated_at, c.active, c.checked_at
  FROM cameras c
  JOIN nodes n ON n.id = c.node_id
  WHERE c.active = 1
  ORDER BY n.name COLLATE NOCASE, c.node_id
`);
const activeCountStmt = db.prepare(`
  SELECT COUNT(*) AS n FROM nodes n
  WHERE (SELECT MAX(ts) FROM readings r WHERE r.node_id = n.id) > ?
`);
const prevReadingStmt = db.prepare(`
  SELECT ts, t, p_sea FROM readings
  WHERE node_id = ? ORDER BY ts DESC LIMIT 1 OFFSET 1
`);
const recentStmt = db.prepare(`
  SELECT ts, t, rh FROM readings
  WHERE node_id = ? ORDER BY ts DESC LIMIT 13
`);

const FRESH_WINDOW_MS = 3600_000;
const ENRICH_TTL_MS = 60_000;

/** Брой 5-минутни слотове в полуотворения интервал [from, to). */
function expectedRawBuckets(from, to) {
  return Math.max(1, Math.ceil(to / 300_000) - Math.ceil(from / 300_000));
}
let enrichedCache = { at: 0, median: null, rows: [] };

// Дневни температури за последните 14 дни — кешират се по 1 час (daily се обновява веднъж дневно).
const TEMP_BIAS_TTL_MS = 3600_000;
let dailyTempCache = { at: 0, byDate: new Map() };
function recentDailyTemps() {
  if (dailyTempCache.at && Date.now() - dailyTempCache.at < TEMP_BIAS_TTL_MS) {
    return dailyTempCache.byDate;
  }
  const startDate = localDateStr(new Date(Date.now() - 13 * 86_400_000));
  const rows = db
    .prepare('SELECT node_id, date, t FROM daily WHERE date >= ? AND t IS NOT NULL')
    .all(startDate);
  const byDate = new Map();
  for (const r of rows) {
    let m = byDate.get(r.date);
    if (!m) byDate.set(r.date, (m = new Map()));
    m.set(r.node_id, r.t);
  }
  dailyTempCache = { at: Date.now(), byDate };
  return byDate;
}

/**
 * Систематично топли станции: медианна дневна разлика ≥ +4 °C спрямо поне 2
 * съседни станции на сходна височина (±250 m, 8–150 km) за последните 14 дни.
 */
// Заседнали/невалидни PM2.5 сензори: 90-дневни дневни стойности само 0–5 µg/m³
// с ≤5 различни стойности (над 20 дни) и текуща стойност ≤5 µg/m³.
let pmStuckCache = { at: 0, byId: new Map() };
function computePmStuck(rows) {
  if (!pmStuckCache.at || Date.now() - pmStuckCache.at >= TEMP_BIAS_TTL_MS) {
    const startDate = localDateStr(new Date(Date.now() - 89 * 86_400_000));
    const stats = db
      .prepare(
        `SELECT node_id, COUNT(*) AS n, MAX(pm25) AS mx, COUNT(DISTINCT pm25) AS uniq
         FROM daily WHERE date >= ? AND pm25 IS NOT NULL GROUP BY node_id`
      )
      .all(startDate);
    pmStuckCache = { at: Date.now(), byId: new Map(stats.map((s) => [s.node_id, s])) };
  }
  const byId = new Map();
  for (const r of rows) {
    if (r.active !== 1 || r.pm25 == null || r.pm25 > 5) continue;
    const s = pmStuckCache.byId.get(r.id);
    if (s && s.n >= 20 && s.mx <= 5 && s.uniq <= 5) byId.set(r.id, { n: s.n, mx: s.mx, uniq: s.uniq });
  }
  return byId;
}

// Заседнали влажностни сензори: 30-дневни дневни RH почти постоянно ~100%
// (средно ≥98%, ≤3 различни стойности, поне 15 дни) и текущо RH ≥90%.
let rhStuckCache = { at: 0, byId: new Map() };
function computeRhStuck(rows) {
  if (!rhStuckCache.at || Date.now() - rhStuckCache.at >= TEMP_BIAS_TTL_MS) {
    const startDate = localDateStr(new Date(Date.now() - 29 * 86_400_000));
    const stats = db
      .prepare(
        `SELECT node_id, COUNT(*) AS n, AVG(rh) AS avg, COUNT(DISTINCT rh) AS uniq
         FROM daily WHERE date >= ? AND rh IS NOT NULL GROUP BY node_id`
      )
      .all(startDate);
    rhStuckCache = { at: Date.now(), byId: new Map(stats.map((s) => [s.node_id, s])) };
  }
  const byId = new Map();
  for (const r of rows) {
    if (r.active !== 1 || r.rh == null || r.rh < 90) continue;
    const s = rhStuckCache.byId.get(r.id);
    if (s && s.n >= 15 && s.avg >= 98 && s.uniq <= 3) {
      byId.set(r.id, { n: s.n, avg: +s.avg.toFixed(1), uniq: s.uniq });
    }
  }
  return byId;
}

function computeTempBias(rows) {
  const byDate = recentDailyTemps();
  const clean = rows.filter(
    (r) =>
      r.active === 1 &&
      r.suspect === 0 &&
      r.lat != null &&
      r.lon != null &&
      r.altitude != null
  );
  const byId = new Map();
  for (const n of clean) {
    const neighbors = clean
      .filter((o) => o.id !== n.id && Math.abs(o.altitude - n.altitude) <= 250)
      .map((o) => ({ o, d: haversineKm(n.lat, n.lon, o.lat, o.lon) }))
      .filter((x) => x.d >= 8 && x.d <= 150)
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
    if (neighbors.length < 2) continue;
    const diffs = [];
    for (const m of byDate.values()) {
      const t = m.get(n.id);
      if (t == null) continue;
      let wSum = 0;
      let vSum = 0;
      for (const { o, d } of neighbors) {
        const v = m.get(o.id);
        if (v == null) continue;
        const w = 1 / ((d / 10) ** 2 + 0.01);
        wSum += w;
        vSum += w * v;
      }
      if (wSum > 0) diffs.push(t - vSum / wSum);
    }
    if (diffs.length < 7) continue;
    diffs.sort((a, b) => a - b);
    const med = diffs[Math.floor(diffs.length / 2)];
    if (med >= 4) byId.set(n.id, +med.toFixed(1));
  }
  return byId;
}

const withFreshness = (row) => ({
  ...row,
  active: row.last_ts != null && Date.now() - row.last_ts <= FRESH_WINDOW_MS ? 1 : 0,
  suspect: isPlausibleReading({
    t: row.t,
    dew: row.dew,
    rh: row.rh,
    pRaw: row.p_raw,
    pSea: row.p_sea,
    pm25: row.pm25,
    cpm: row.cpm
  })
    ? 0
    : 1
});

// Тежки (аномални) флагове → станцията се изключва от всички карти, таймлапс и медиана.
const HARD_FLAGS = new Set(['range', 'spatial', 'temp_outlier', 'bias', 'cpm', 'pmHigh']);
// Меки флагове → изключват само данните за засегнатата метрика (не цялата станция).
// Същите правила са и в `isMetricExcluded` във фронтенда.
const SOFT_METRIC_FLAGS = {
  pressure: ['p'],
  dew: ['dew'],
  stuck: ['t', 'rh', 'dew'],
  pmStuck: ['pm25'],
  rhStuck: ['rh', 'dew'],
  jump: ['t', 'p']
};
// Изключена ли е станцията за дадена метрика (за карти, таймлапс, медиани).
// Без metric → проверява само дали е тежко съмнителна (крие се навсякъде).
function rowExcludedForMetric(r, metric) {
  const flags = Array.isArray(r.quality_flags) ? r.quality_flags : [];
  if (flags.some((f) => HARD_FLAGS.has(f))) return true;
  if (r.suspect === 1 && flags.length === 0) return true;
  return metric != null && flags.some((f) => (SOFT_METRIC_FLAGS[f] ?? []).includes(metric));
}
function suspectNodeIds(metric) {
  return new Set(
    enrichedNodes()
      .rows.filter((r) => rowExcludedForMetric(r, metric))
      .map((r) => r.id)
  );
}

// ------------------------------------------------------------ admin: history & statements
const stateGetStmt = db.prepare('SELECT value FROM admin_state WHERE key = ?');
const stateSetStmt = db.prepare(`
  INSERT INTO admin_state (key, value, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
`);
const insertSuspectEventStmt = db.prepare(`
  INSERT INTO suspect_events (ts, node_id, event, flags, severity) VALUES (?, ?, ?, ?, ?)
`);
const insertSuspectCountStmt = db.prepare(`
  INSERT OR REPLACE INTO suspect_counts (ts, total, hard, soft) VALUES (?, ?, ?, ?)
`);
const suspectCountsStmt = db.prepare(
  'SELECT ts, total, hard, soft FROM suspect_counts WHERE ts >= ? ORDER BY ts'
);
const suspectEventsRecentStmt = db.prepare(`
  SELECT e.ts, e.node_id, COALESCE(n.name, e.node_id) AS name, e.event, e.flags, e.severity
  FROM suspect_events e LEFT JOIN nodes n ON n.id = e.node_id
  WHERE e.ts >= ? ORDER BY e.ts DESC LIMIT 120
`);
const suspectEventsAllStmt = db.prepare(
  'SELECT ts, node_id, event FROM suspect_events WHERE ts >= ? ORDER BY ts'
);
const suspectNewCountStmt = db.prepare(
  `SELECT COUNT(*) AS n FROM suspect_events WHERE ts >= ? AND event = 'new'`
);
const suspectEventsNodeStmt = db.prepare(`
  SELECT ts, event, flags, severity FROM suspect_events
  WHERE node_id = ? ORDER BY ts DESC LIMIT 20
`);
const nodeSeriesStmt = db.prepare(`
  SELECT ts, t, dew, p_raw, p_sea, rh, pm25, cpm, source
  FROM readings WHERE node_id = ? AND ts BETWEEN ? AND ? ORDER BY ts
`);
const nodeRecentStmt = db.prepare(`
  SELECT ts, t, dew, p_raw, p_sea, rh, pm25, cpm, source
  FROM readings WHERE node_id = ? ORDER BY ts DESC LIMIT 12
`);
const qualityRangeCountStmt = db.prepare(`
  SELECT COUNT(*) AS n, MIN(ts) AS first, MAX(ts) AS last
  FROM readings WHERE node_id = ? AND ts BETWEEN ? AND ?
`);
const qualityRangeGapsStmt = db.prepare(`
  WITH x AS (
    SELECT ts, LAG(ts) OVER (ORDER BY ts) AS prev
    FROM readings WHERE node_id = ? AND ts BETWEEN ? AND ?
  ),
  g AS (SELECT prev AS start, ts - prev AS gap FROM x WHERE prev IS NOT NULL AND ts - prev > 1200000)
  SELECT COUNT(*) AS n, MAX(gap) AS longest FROM g
`);
const dailyCountsRangeStmt = db.prepare(
  'SELECT node_id, COUNT(*) AS n FROM daily WHERE date >= ? GROUP BY node_id'
);
const backfillAllStmt = db.prepare('SELECT * FROM backfill');
const pushSubsAdminStmt = db.prepare(
  'SELECT lang, stations, updated_at FROM push_subscriptions'
);

let lastSuspectSnapshotAt = 0;
function recordSuspectSnapshot(force = false) {
  const now = Date.now();
  if (!force && now - lastSuspectSnapshotAt < 60_000) return;
  lastSuspectSnapshotAt = now;
  enrichedCache.at = 0;
  const rows = enrichedNodes().rows;
  const cur = {};
  let hard = 0;
  let soft = 0;
  for (const r of rows) {
    if (r.suspect !== 1) continue;
    const flags = (Array.isArray(r.quality_flags) ? r.quality_flags : []).slice().sort();
    const sev = flags.some((f) => HARD_FLAGS.has(f)) || flags.length === 0 ? 'hard' : 'soft';
    if (sev === 'hard') hard++;
    else soft++;
    cur[r.id] = { key: flags.join(','), flags, severity: sev };
  }
  let prev = {};
  try {
    prev = JSON.parse(stateGetStmt.get('suspects')?.value ?? '{}');
  } catch {
    prev = {};
  }
  const events = [];
  for (const [id, info] of Object.entries(cur)) {
    const p = prev[id];
    if (!p) events.push({ id, event: 'new', flags: info.key, severity: info.severity });
    else if (p.key !== info.key) events.push({ id, event: 'changed', flags: info.key, severity: info.severity });
  }
  for (const [id, p] of Object.entries(prev)) {
    if (!cur[id]) events.push({ id, event: 'recovered', flags: null, severity: p.severity ?? null });
  }
  const ts = Date.now();
  db.transaction(() => {
    for (const e of events) insertSuspectEventStmt.run(ts, e.id, e.event, e.flags, e.severity);
    insertSuspectCountStmt.run(ts, Object.keys(cur).length, hard, soft);
    stateSetStmt.run('suspects', JSON.stringify(cur), ts);
  })();
}

function haversineKm(aLat, aLon, bLat, bLon) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLon = (bLon - aLon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
}

const ALL_METRIC_KEYS = ['t', 'dew', 'rh', 'p', 'p_raw', 'pm25', 'cpm'];
// Кои метрики са засегнати от флаговете (за админ аналитиката).
function affectedMetrics(flags) {
  if (!Array.isArray(flags) || flags.length === 0) return ALL_METRIC_KEYS;
  if (flags.some((f) => HARD_FLAGS.has(f))) return ALL_METRIC_KEYS;
  const affected = new Set();
  for (const f of flags) for (const m of SOFT_METRIC_FLAGS[f] ?? []) affected.add(m);
  return [...affected];
}

const qualityCountStmt = db.prepare(`
  SELECT COUNT(*) AS n, MIN(ts) AS first, MAX(ts) AS last
  FROM readings WHERE node_id = ? AND ts BETWEEN ? AND ?
`);
const qualityGapsStmt = db.prepare(`
  WITH x AS (
    SELECT ts, LAG(ts) OVER (ORDER BY ts) AS prev
    FROM readings WHERE node_id = ? AND ts BETWEEN ? AND ?
  ),
  g AS (
    SELECT prev AS start, ts - prev AS gap
    FROM x WHERE prev IS NOT NULL AND ts - prev > 1200000
  )
  SELECT COUNT(*) AS n, MAX(gap) AS longest,
         (SELECT start FROM g ORDER BY gap DESC LIMIT 1) AS gapStart
  FROM g
`);
const dailyQualityStmt = db.prepare(`
  SELECT COUNT(*) AS n, MIN(date) AS first, MAX(date) AS last
  FROM daily WHERE node_id = ? AND date BETWEEN ? AND ?
`);
const nodeExistsStmt = db.prepare('SELECT id FROM nodes WHERE id = ?');
const nodeNameListStmt = db.prepare('SELECT id, name FROM nodes');
const nodeIdsStmt = db.prepare('SELECT id FROM nodes ORDER BY id');
const nodeMetaStmt = db.prepare('SELECT id, name, location FROM nodes WHERE id = ?');
const climateDailyStmt = db.prepare(
  'SELECT date, t, rh, pm25 FROM daily WHERE node_id = ? ORDER BY date'
);
const aqiDailyStmt = db.prepare(
  'SELECT date, pm25 FROM daily WHERE node_id = ? AND date BETWEEN ? AND ? ORDER BY date'
);
const dailyRangeStmt = db.prepare(
  'SELECT MIN(date) AS first, MAX(date) AS last FROM daily WHERE node_id = ?'
);
const MIN_VALID_TS = Date.UTC(2015, 0, 1);
const rawExtremesStmt = db.prepare(`
  SELECT MAX(t) AS mx, MIN(t) AS mn, MIN(ts) AS firstTs
  FROM readings WHERE node_id = ? AND ts >= ? AND t BETWEEN -45 AND 60
`);
const extremeTsStmt = db.prepare(`
  SELECT ts FROM readings WHERE node_id = ? AND ts >= ? AND t = ? ORDER BY ts LIMIT 1
`);
const networkIdsStmt = db.prepare('SELECT id FROM nodes ORDER BY id');

const READINGS_COLS = {
  t: 't',
  dew: 'dew',
  p: 'p_sea',
  p_raw: 'p_raw',
  rh: 'rh',
  pm25: 'pm25',
  cpm: 'cpm'
};
const DAILY_COLS = {
  t: 't',
  dew: 'dew',
  p: 'p_sea',
  p_raw: 'p',
  rh: 'rh',
  pm25: 'pm25',
  cpm: 'cpm'
};

// Допустими физични граници за филтриране на невалидни стойности в графиките.
const METRIC_RANGES = {
  t: [-45, 60],
  dew: [-60, 60],
  p: [900, 1100],
  p_raw: [450, 1100],
  rh: [1, 100],
  pm25: [0, 2000],
  cpm: [0, 5000]
};

function downsample(points, maxPoints = 1600) {
  if (points.length <= maxPoints) return points;
  const size = Math.ceil(points.length / maxPoints);
  const out = [];
  for (let i = 0; i < points.length; i += size) {
    let sumT = 0;
    let sumV = 0;
    let n = 0;
    for (let j = i; j < Math.min(i + size, points.length); j++) {
      sumT += points[j][0];
      sumV += points[j][1];
      n++;
    }
    if (n) out.push([Math.round(sumT / n), Math.round((sumV / n) * 10) / 10]);
  }
  return out;
}

const withShortCache = (reply, sec = 30) =>
  reply.header('Cache-Control', `public, max-age=${sec}, stale-while-revalidate=60`);

const lastCurrentRunStmt = db.prepare(
  `SELECT kind, status, started_at, finished_at, message FROM ingest_runs
   WHERE kind = 'current' ORDER BY id DESC LIMIT 1`
);
const HEALTH_MAX_INGEST_AGE_MS = 15 * 60_000;
const HEALTH_MIN_FREE_BYTES = 1024 ** 3; // 1 GB

function computeHealth(now = Date.now()) {
  const checks = {};
  let ok = true;

  try {
    db.prepare('SELECT 1').get();
    checks.database = { ok: true };
  } catch (e) {
    checks.database = { ok: false, error: String(e?.message ?? e) };
    ok = false;
  }

  try {
    const run = lastCurrentRunStmt.get() ?? null;
    const ageMs = run?.finished_at != null ? now - run.finished_at : null;
    const ingestOk =
      !!run && run.status === 'ok' && ageMs != null && ageMs <= HEALTH_MAX_INGEST_AGE_MS;
    checks.ingest = {
      ok: ingestOk,
      ageSec: ageMs != null ? Math.round(ageMs / 1000) : null,
      status: run?.status ?? null,
      finishedAt: run?.finished_at ?? null
    };
    if (!ingestOk) ok = false;
  } catch (e) {
    checks.ingest = { ok: false, error: String(e?.message ?? e) };
    ok = false;
  }

  try {
    const st = fs.statfsSync(path.dirname(dbPath));
    const freeBytes = st.bavail * st.bsize;
    const dbBytes = fs.statSync(dbPath).size;
    const diskOk = freeBytes >= HEALTH_MIN_FREE_BYTES;
    checks.disk = {
      ok: diskOk,
      freeGb: +(freeBytes / 1024 ** 3).toFixed(1),
      dbGb: +(dbBytes / 1024 ** 3).toFixed(2)
    };
    if (!diskOk) ok = false;
  } catch (e) {
    checks.disk = { ok: false, error: String(e?.message ?? e) };
    ok = false;
  }

  return { ok, time: now, checks };
}

app.get('/api/health', { config: { rateLimit: false } }, async (_req, reply) => {
  const res = computeHealth();
  reply.code(res.ok ? 200 : 503).header('Cache-Control', 'no-store');
  return res;
});

// Брой записи и начало на архива: кешират се, за да не се сканира цялата таблица.
let archiveStatsCache = { at: 0, records: 0, since: null, daily: null };
function archiveStats() {
  if (Date.now() - archiveStatsCache.at > 3_600_000) {
    const raw = backfillSumStmt.get().n;
    const current = currentCountStmt.get().n;
    const daily = dailyArchiveStmt.get();
    archiveStatsCache = {
      at: Date.now(),
      records: raw + current,
      since: dailyMinStmt.get()?.d ?? null,
      daily: { count: daily.n, first: daily.first ?? null, last: daily.last ?? null }
    };
  }
  return archiveStatsCache;
}

app.get('/api/summary', async (_req, reply) => {
  const nodes = summaryStmt.get();
  const active = activeCountStmt.get(Date.now() - FRESH_WINDOW_MS);
  const stats = archiveStats();
  withShortCache(reply, 30);
  return {
    nodes: nodes.n,
    online: nodes.online ?? 0,
    active: active.n,
    tempMedian: enrichedNodes().median,
    lastRun: lastRunStmt.get() ?? null,
    records: stats.records,
    since: stats.since
  };
});

function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Записи в alerts.state.json за дадено правило: `<id>` (стар формат, една станция)
 * или `<id>:<station>` (по един запис за всяка станция от обхвата на правилото).
 */
function alertRuleStateEntries(state, rule) {
  const out = [];
  const legacy = state[rule.id];
  if (legacy && typeof legacy === 'object') {
    out.push({ ...legacy, station: legacy.station ?? rule.station ?? null });
  }
  const prefix = `${rule.id}:`;
  for (const [key, value] of Object.entries(state)) {
    if (!key.startsWith(prefix) || !value || typeof value !== 'object') continue;
    out.push({ ...value, station: key.slice(prefix.length) });
  }
  return out;
}

/** Обхват на правило: всички станции (по подразбиране), списък или една станция. */
function alertRuleScope(rule) {
  if (rule.station != null && String(rule.station) !== '*') return 'station';
  if (Array.isArray(rule.stations) && rule.stations.length) return 'list';
  return 'all';
}

/** Състояние на правилата за известия (data/alerts.json + data/alerts.state.json). */
function alertsStatus() {
  const dir = path.dirname(dbPath);
  const config = readJsonFile(path.join(dir, 'alerts.json'));
  if (!config || !Array.isArray(config.rules)) return { configured: false, rules: 0, active: [] };
  const state = readJsonFile(path.join(dir, 'alerts.state.json')) ?? {};
  const active = [];
  for (const rule of config.rules) {
    for (const st of alertRuleStateEntries(state, rule)) {
      if (!st.firing) continue;
      active.push({
        id: rule.id,
        type: rule.type ?? null,
        station: st.station ?? rule.station ?? null,
        lastNotifiedAt: st.lastNotifiedAt || null,
        lastDay: st.lastDay ?? null
      });
    }
  }
  return { configured: true, rules: config.rules.length, active };
}

/** Последни редове от дневния бекъп (data/backup.log). */
function backupStatus() {
  try {
    const txt = fs.readFileSync(path.join(path.dirname(dbPath), 'backup.log'), 'utf8');
    const parsed = txt
      .trimEnd()
      .split('\n')
      .slice(-80)
      .map((line) => {
        const m = /^\[([^\]]+)\]\s*(.*)$/.exec(line);
        return m ? { at: m[1], message: m[2] } : { at: null, message: line };
      });
    const pick = (re) => {
      const line = [...parsed].reverse().find((l) => re.test(l.message));
      return line ? { ...line, message: maskHome(line.message) } : null;
    };
    return {
      lastOk: pick(/^готово/),
      lastStart: pick(/^старт:/),
      lastError: pick(/^ГРЕШКА/)
    };
  } catch {
    return null;
  }
}

// Растеж на базата: записи по дни, кумулативна оценка на размера и дневни snapshot-и.
const GROWTH_TTL_MS = 5 * 60_000;
const GROWTH_CACHE_MAX = 4;
const growthCache = new Map();

function growthData(days) {
  const hit = growthCache.get(days);
  if (hit && Date.now() - hit.at < GROWTH_TTL_MS) return hit.data;

  const nowD = new Date();
  const dayStarts = [];
  const dayStrs = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() - i);
    dayStarts.push(d.getTime());
    dayStrs.push(localDateStr(d));
  }
  dayStarts.push(new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() + 1).getTime());

  // Броят записи на ден се смята с бърз index range COUNT по станция (общо ~0.2 s за 30 дни).
  const counts = new Array(days).fill(0);
  const ids = networkIdsStmt.all().map((r) => r.id);
  for (const id of ids) {
    for (let d = 0; d < days; d++) {
      counts[d] += perDayCountStmt.get(id, dayStarts[d], dayStarts[d + 1]).n;
    }
  }
  const coverage = new Map(
    dailyCoverageStmt.all(dayStrs[0], dayStrs[days - 1]).map((r) => [r.date, r.n])
  );

  const stats = archiveStats();
  const totalRecords = stats.records;
  let dbBytes = 0;
  let walBytes = 0;
  try {
    dbBytes = fs.statSync(dbPath).size;
  } catch {}
  try {
    walBytes = fs.statSync(dbPath + '-wal').size;
  } catch {}
  try {
    upsertSnapshotStmt.run(dayStrs[days - 1], dbBytes, walBytes, totalRecords, Date.now());
  } catch {}

  let running = totalRecords;
  const cumulative = new Array(days);
  for (let d = days - 1; d >= 0; d--) {
    const rec = Math.max(0, running);
    cumulative[d] = {
      date: dayStrs[d],
      records: rec,
      bytesEstimate: totalRecords > 0 ? Math.round((rec / totalRecords) * dbBytes) : 0
    };
    running -= counts[d];
  }

  const data = {
    days,
    generatedAt: Date.now(),
    totalRecords,
    dbBytes,
    walBytes,
    bytesPerRecord: totalRecords > 0 ? +(dbBytes / totalRecords).toFixed(2) : null,
    rowsPerDay: dayStrs.map((date, i) => ({
      date,
      rows: counts[i],
      stations: coverage.get(date) ?? 0
    })),
    cumulative,
    snapshots: selectSnapshotsStmt.all(dayStrs[0]).map((r) => ({
      date: r.day,
      dbBytes: r.db_bytes,
      walBytes: r.wal_bytes,
      records: r.records
    }))
  };
  growthCache.set(days, { at: Date.now(), data });
  while (growthCache.size > GROWTH_CACHE_MAX) growthCache.delete(growthCache.keys().next().value);
  return data;
}

app.get('/api/status', async (req, reply) => {
  const now = Date.now();
  const health = computeHealth(now);
  const reqDays = Number(req.query.days);
  const days = Number.isFinite(reqDays) ? Math.min(90, Math.max(7, Math.round(reqDays))) : 30;
  const runs = recentRunsStmt.all();
  const lastByKind = {};
  for (const r of runs) if (!lastByKind[r.kind]) lastByKind[r.kind] = r;

  const backfill = { done: 0, error: 0, pending: 0, other: 0, last: null, errors: [] };
  for (const row of backfillStatsStmt.all()) {
    if (row.status in backfill) backfill[row.status] = row.n;
    else backfill.other += row.n;
    if (row.last && (!backfill.last || row.last > backfill.last)) backfill.last = row.last;
  }
  backfill.total = backfill.done + backfill.error + backfill.pending + backfill.other;
  backfill.errors = backfillErrorsStmt.all();

  const cams = camerasStatsStmt.get();
  const stats = archiveStats();
  const nodes = summaryStmt.get();
  withShortCache(reply, 15);
  return {
    time: now,
    health,
    ingest: { lastByKind, recent: runs.slice(0, 12) },
    backfill,
    cameras: { total: cams.total, active: cams.active, lastCheckedAt: cams.last ?? null },
    archive: {
      nodes: nodes.n,
      online: nodes.online ?? 0,
      active: activeCountStmt.get(now - FRESH_WINDOW_MS).n,
      records: stats.records,
      since: stats.since,
      daily: stats.daily
    },
    alerts: { ...alertsStatus(), pushSubscriptions: countPushStmt.get().n },
    backup: backupStatus(),
    uptimeSec: Math.round(process.uptime()),
    growth: growthData(days)
  };
});

// ------------------------------------------------------------------ Web Push

app.get('/api/push/key', async (_req, reply) => {
  withShortCache(reply, 300);
  return { publicKey: vapid.publicKey };
});

app.post(
  '/api/push/subscribe',
  { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
  async (req, reply) => {
    const body = req.body ?? {};
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    const p256dh = typeof body.keys?.p256dh === 'string' ? body.keys.p256dh : '';
    const auth = typeof body.keys?.auth === 'string' ? body.keys.auth : '';
    const lang = body.lang === 'en' ? 'en' : 'bg';
    const stations = Array.isArray(body.stations)
      ? [...new Set(body.stations.filter((s) => typeof s === 'string' && /^N\d+$/.test(s)))].slice(0, 50)
      : [];
    if (!/^https:\/\/\S+$/.test(endpoint) || p256dh.length < 20 || auth.length < 8) {
      return reply.code(400).send({ error: 'invalid subscription' });
    }
    upsertPushStmt.run({
      endpoint,
      p256dh,
      auth,
      lang,
      stations: JSON.stringify(stations),
      now: Date.now()
    });
    return { ok: true };
  }
);

app.post(
  '/api/push/unsubscribe',
  { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
  async (req, reply) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    if (!endpoint) return reply.code(400).send({ error: 'missing endpoint' });
    deletePushStmt.run(endpoint);
    return { ok: true };
  }
);

// Демо администрация (само за преглед, без парола и без редакция).
app.get('/api/admin/suspects', async (_req, reply) => {
  const rows = enrichedNodes().rows.filter((r) => r.suspect === 1);
  const summary = { total: rows.length, hard: 0, soft: 0, byFlag: {} };
  const suspects = rows.map((r) => {
    const flags = Array.isArray(r.quality_flags) ? r.quality_flags : [];
    const hard = flags.some((f) => HARD_FLAGS.has(f)) || flags.length === 0;
    if (hard) summary.hard++;
    else summary.soft++;
    for (const f of flags) summary.byFlag[f] = (summary.byFlag[f] ?? 0) + 1;
    return {
      id: r.id,
      name: r.name,
      location: r.location,
      lat: r.lat,
      lon: r.lon,
      altitude: r.altitude,
      online: r.online,
      active: r.active,
      last_ts: r.last_ts,
      t: r.t,
      dew: r.dew,
      p_raw: r.p_raw,
      p_sea: r.p_sea,
      rh: r.rh,
      pm25: r.pm25,
      cpm: r.cpm,
      quality_flags: flags,
      severity: hard ? 'hard' : 'soft',
      affected_metrics: affectedMetrics(flags)
    };
  });
  suspects.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'hard' ? -1 : 1;
    return String(a.name ?? a.id).localeCompare(String(b.name ?? b.id));
  });
  withShortCache(reply, 15);
  return { generatedAt: Date.now(), total: suspects.length, summary, suspects };
});

// ---- admin: история, детайли, качество, логове, известия, бекъпи, cron, метрики ----

app.get('/api/admin/suspects/history', async (req, reply) => {
  const hours = Math.min(24 * 30, Math.max(1, Number(req.query.hours) || 24));
  const now = Date.now();
  const from = now - hours * 3600_000;
  const counts = suspectCountsStmt.all(from);
  let sampled = counts;
  if (counts.length > 240) {
    const step = Math.ceil(counts.length / 240);
    sampled = counts.filter((_, i) => i % step === 0 || i === counts.length - 1);
  }
  const events = suspectEventsRecentStmt.all(from).map((e) => ({
    ts: e.ts,
    nodeId: e.node_id,
    name: e.name,
    event: e.event,
    flags: e.flags ? e.flags.split(',') : [],
    severity: e.severity
  }));
  const activeSince = new Map();
  const durations = [];
  for (const e of suspectEventsAllStmt.all(from)) {
    if (e.event === 'recovered') {
      const s = activeSince.get(e.node_id);
      if (s != null) {
        durations.push(e.ts - s);
        activeSince.delete(e.node_id);
      }
    } else if (!activeSince.has(e.node_id)) {
      activeSince.set(e.node_id, e.ts);
    }
  }
  reply.header('Cache-Control', 'no-store');
  return {
    hours,
    counts: sampled,
    events: events.slice(0, 40),
    new24h: suspectNewCountStmt.get(now - 24 * 3600_000).n,
    avgRecoveryMs: durations.length
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : null,
    recoveries: durations.length
  };
});

app.get('/api/admin/suspects/:id', async (req, reply) => {
  const id = req.params.id;
  const rows = enrichedNodes().rows;
  const r = rows.find((n) => n.id === id);
  if (!r) return reply.code(404).send({ error: 'not found' });
  const flags = Array.isArray(r.quality_flags) ? r.quality_flags : [];
  const hard = flags.some((f) => HARD_FLAGS.has(f)) || flags.length === 0;
  let neighbors = [];
  if (r.lat != null && r.lon != null) {
    neighbors = rows
      .filter(
        (n) => n.id !== id && n.lat != null && n.lon != null && n.active === 1 && n.suspect !== 1
      )
      .map((n) => ({ n, d: haversineKm(r.lat, r.lon, n.lat, n.lon) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
  }
  const now = Date.now();
  reply.header('Cache-Control', 'no-store');
  return {
    generatedAt: now,
    station: {
      id: r.id,
      name: r.name,
      location: r.location,
      lat: r.lat,
      lon: r.lon,
      altitude: r.altitude,
      online: r.online,
      active: r.active,
      last_ts: r.last_ts,
      t: r.t,
      dew: r.dew,
      p_raw: r.p_raw,
      p_sea: r.p_sea,
      rh: r.rh,
      pm25: r.pm25,
      cpm: r.cpm
    },
    quality_flags: flags,
    severity: hard ? 'hard' : 'soft',
    affected_metrics: affectedMetrics(flags),
    neighbors: neighbors.map(({ n, d }) => ({
      id: n.id,
      name: n.name,
      distanceKm: +d.toFixed(1),
      altitude: n.altitude,
      t: n.t,
      dew: n.dew,
      p_raw: n.p_raw,
      p_sea: n.p_sea,
      rh: n.rh,
      pm25: n.pm25,
      cpm: n.cpm
    })),
    series: nodeSeriesStmt.all(id, now - 24 * 3600_000, now),
    recent: nodeRecentStmt.all(id),
    events: suspectEventsNodeStmt.all(id).map((e) => ({
      ts: e.ts,
      event: e.event,
      flags: e.flags ? e.flags.split(',') : [],
      severity: e.severity
    }))
  };
});

const QUALITY_CACHE_TTL_MS = 5 * 60_000;
const qualityCache = new Map();
app.get('/api/admin/quality', async (req, reply) => {
  const days = Math.min(90, Math.max(7, Math.round(Number(req.query.days) || 30)));
  const hit = qualityCache.get(days);
  if (hit && Date.now() - hit.at < QUALITY_CACHE_TTL_MS) {
    reply.header('Cache-Control', 'no-store');
    return hit.data;
  }
  const now = Date.now();
  const from = now - days * 86_400_000;
  const expected = expectedRawBuckets(from, now);
  const rows = enrichedNodes().rows;
  const dailyStart = localDateStr(new Date(from));
  const dailyCounts = new Map(dailyCountsRangeStmt.all(dailyStart).map((r) => [r.node_id, r.n]));
  const backfills = new Map(backfillAllStmt.all().map((b) => [b.node_id, b]));
  const stations = rows.map((r) => {
    const cnt = qualityRangeCountStmt.get(r.id, from, now);
    const gaps = qualityRangeGapsStmt.get(r.id, from, now);
    const flags = Array.isArray(r.quality_flags) ? r.quality_flags : [];
    const bf = backfills.get(r.id);
    return {
      id: r.id,
      name: r.name,
      location: r.location,
      lat: r.lat,
      lon: r.lon,
      altitude: r.altitude,
      online: r.online,
      active: r.active,
      status_text: r.status_text,
      uptime30: r.uptime30,
      sensors: r.sensors,
      updated_at: r.updated_at,
      last_ts: r.last_ts,
      suspect: r.suspect,
      quality_flags: flags,
      severity:
        r.suspect === 1
          ? flags.some((f) => HARD_FLAGS.has(f)) || flags.length === 0
            ? 'hard'
            : 'soft'
          : null,
      records: cnt.n,
      coverage: +Math.min(1, cnt.n / expected).toFixed(4),
      first: cnt.first,
      last: cnt.last,
      gaps: gaps.n,
      longestGapMs: gaps.longest ?? 0,
      dailyRecords: dailyCounts.get(r.id) ?? 0,
      backfill: bf
        ? {
            status: bf.status,
            rows: bf.rows,
            bytes: bf.bytes,
            downloaded_at: bf.downloaded_at,
            error: bf.error
          }
        : null
    };
  });
  stations.sort((a, b) => String(a.name ?? a.id).localeCompare(String(b.name ?? b.id)));
  const data = { generatedAt: now, days, from, to: now, expected, stations };
  qualityCache.set(days, { at: now, data });
  while (qualityCache.size > 4) qualityCache.delete(qualityCache.keys().next().value);
  reply.header('Cache-Control', 'no-store');
  return data;
});

// ---- admin: логове, известия, бекъпи, cron, API метрики ----

// Скрива потребителя и междинните папки под /home: /home/u/a/b/file → ~/…/file.
const maskHome = (s) =>
  String(s).replace(/\/home\/[^/\s]+(?:\/[^\s]*)?/g, (m) => {
    const parts = m.split('/').filter(Boolean);
    return parts.length <= 2 ? '~' : `~/…/${parts[parts.length - 1]}`;
  });
function readTail(file, maxLines = 250, maxBytes = 256 * 1024) {
  try {
    const st = fs.statSync(file);
    const len = Math.min(st.size, maxBytes);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    fs.closeSync(fd);
    let text = buf.toString('utf8');
    if (st.size > len) text = text.slice(text.indexOf('\n') + 1);
    const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
    return { lines: lines.slice(-maxLines), size: st.size, mtime: st.mtimeMs };
  } catch {
    return null;
  }
}

const LOG_KINDS = {
  ingest: 'ingest.log',
  health: 'health.log',
  alerts: 'alerts.log',
  push: 'push.log',
  backup: 'backup.log',
  snapshot: 'snapshot.log'
};

app.get('/api/admin/logs', async (req, reply) => {
  const kind = String(req.query.kind ?? 'ingest');
  const file = LOG_KINDS[kind];
  if (!file) return reply.code(400).send({ error: `unknown log: ${kind}` });
  const tail = readTail(path.join(dataDir, file), 250);
  reply.header('Cache-Control', 'no-store');
  return {
    kind,
    available: Object.keys(LOG_KINDS),
    lines: (tail?.lines ?? []).map(maskHome),
    size: tail?.size ?? 0,
    mtime: tail?.mtime ?? null
  };
});

function ruleSummary(r) {
  switch (r.type) {
    case 'offline':
      return `offline > ${r.afterMin ?? 15} min`;
    case 'threshold':
      return `${r.metric} ${r.op} ${r.value}`;
    case 'record':
      return `record ${r.metric} ${r.dir}`;
    case 'stuck':
      return `stuck ${r.metric} ${r.windowMin ?? 60} min`;
    default:
      return String(r.type ?? '');
  }
}

app.get('/api/admin/alerts', async (_req, reply) => {
  const cfg = readJsonFile(path.join(dataDir, 'alerts.json'));
  const st = readJsonFile(path.join(dataDir, 'alerts.state.json')) ?? {};
  const nodeNames = new Map(nodeNameListStmt.all().map((n) => [n.id, n.name]));
  const rules = (Array.isArray(cfg?.rules) ? cfg.rules : []).map((r) => {
    const entries = alertRuleStateEntries(st, r);
    const firingEntries = entries.filter((e) => e.firing);
    const pendingEntries = firingEntries.filter((e) => e.pending);
    let lastNotifiedAt = null;
    let lastDay = null;
    for (const e of entries) {
      if (e.lastNotifiedAt && (!lastNotifiedAt || e.lastNotifiedAt > lastNotifiedAt)) {
        lastNotifiedAt = e.lastNotifiedAt;
      }
      if (e.lastDay) lastDay = e.lastDay;
    }
    return {
      id: r.id,
      type: r.type,
      station: r.station ?? null,
      scope: alertRuleScope(r),
      stations: Array.isArray(r.stations) ? r.stations : null,
      summary: ruleSummary(r),
      config: {
        metric: r.metric ?? null,
        op: r.op ?? null,
        value: r.value ?? null,
        afterMin: r.afterMin ?? null,
        windowMin: r.windowMin ?? null,
        minSamples: r.minSamples ?? null,
        dir: r.dir ?? null,
        cooldownMin: r.cooldownMin ?? null,
        repeatMin: r.repeatMin ?? null,
        notifyRecovery: r.notifyRecovery ?? null
      },
      firing: firingEntries.length > 0,
      pending: pendingEntries.length > 0,
      firingCount: firingEntries.length,
      pendingCount: pendingEntries.length,
      status: firingEntries.length ? (pendingEntries.length ? 'pending' : 'firing') : 'ok',
      lastNotifiedAt,
      lastDay,
      firingStations: firingEntries.map((e) => ({
        id: e.station,
        name: nodeNames.get(e.station) ?? e.station
      }))
    };
  });
  const log = readTail(path.join(dataDir, 'alerts.log'), 150);
  const recent = (log?.lines ?? [])
    .map((l) => {
      const m = /^\[([^\]]+)\]\s*(.*)$/.exec(l);
      return { at: m ? m[1] : null, text: maskHome(m ? m[2] : l) };
    })
    .filter((l) => /(trigger|recovery|repeat|ГРЕШКА|неуспешна)/i.test(l.text))
    .slice(-30)
    .reverse();
  const subs = pushSubsAdminStmt.all();
  let watchedTotal = 0;
  const langs = { bg: 0, en: 0 };
  let lastUpdatedAt = null;
  for (const s of subs) {
    try {
      const arr = JSON.parse(s.stations);
      if (Array.isArray(arr)) watchedTotal += arr.length;
    } catch {
      /* ignore */
    }
    langs[s.lang === 'en' ? 'en' : 'bg']++;
    if (s.updated_at && (!lastUpdatedAt || s.updated_at > lastUpdatedAt)) {
      lastUpdatedAt = s.updated_at;
    }
  }
  reply.header('Cache-Control', 'no-store');
  return {
    configured: !!cfg,
    rules,
    recent,
    push: { subscriptions: subs.length, watchedTotal, langs, lastUpdatedAt }
  };
});

function readEnvFile(file) {
  try {
    const out = {};
    const lookup = (name) => (name in out ? out[name] : process.env[name]);
    const expand = (raw, depth = 0) => {
      if (depth > 5) return raw;
      return raw.replace(
        /\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:?-)([^}]*))?\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
        (_, braced, op, def, bare) => {
          if (bare) return lookup(bare) ?? '';
          const cur = lookup(braced);
          if (op === ':-') return cur ? cur : expand(def ?? '', depth + 1);
          if (op === '-') return cur !== undefined ? cur : expand(def ?? '', depth + 1);
          return cur ?? '';
        }
      );
    };
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)\s*$/.exec(line);
      if (!m) continue;
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      v = expand(v);
      if (v === '~' || v.startsWith('~/')) v = os.homedir() + v.slice(1);
      out[m[1]] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function diskInfo(dir) {
  try {
    const st = fs.statfsSync(dir);
    return { freeBytes: st.bavail * st.bsize, totalBytes: st.blocks * st.bsize };
  } catch {
    return null;
  }
}

app.get('/api/admin/backups', async (_req, reply) => {
  const env = readEnvFile(path.join(dataDir, 'backup.env'));
  const backupDir = env.METERAC_BACKUP_DIR || path.join(dataDir, 'backups');
  let archives = [];
  try {
    archives = fs
      .readdirSync(backupDir)
      .filter((f) => /^meterac-\d{4}-\d{2}-\d{2}\.db\.zst$/.test(f))
      .sort()
      .reverse()
      .map((f) => {
        const st = fs.statSync(path.join(backupDir, f));
        let sha = null;
        try {
          const line = fs.readFileSync(path.join(backupDir, f + '.sha256'), 'utf8').trim();
          sha = line.split(/\s+/)[0] || null;
        } catch {
          /* няма sha файл */
        }
        return { file: f, size: st.size, mtime: st.mtimeMs, sha };
      });
  } catch {
    /* директорията липсва */
  }
  const backupLog = backupStatus();
  const dbDisk = diskInfo(path.dirname(dbPath));
  const backupDisk = diskInfo(backupDir);
  const dbBytes = (() => {
    try {
      return fs.statSync(dbPath).size;
    } catch {
      return 0;
    }
  })();
  const growth = growthData(30);
  const recent = growth.rowsPerDay.slice(-7);
  const avgRows = recent.length ? recent.reduce((s, d) => s + d.rows, 0) / recent.length : 0;
  const bytesPerDay = avgRows * (growth.bytesPerRecord ?? 0);
  const free = dbDisk?.freeBytes ?? 0;
  reply.header('Cache-Control', 'no-store');
  return {
    backupDir: maskHome(backupDir),
    archives,
    lastOk: backupLog?.lastOk ?? null,
    lastStart: backupLog?.lastStart ?? null,
    lastError: backupLog?.lastError ?? null,
    disk: { db: dbDisk, backup: backupDisk, dbBytes },
    forecast: {
      avgRowsPerDay: Math.round(avgRows),
      bytesPerDay: Math.round(bytesPerDay),
      daysUntilFull: bytesPerDay > 0 ? Math.round(free / bytesPerDay) : null
    }
  };
});

app.get('/api/admin/cron', async (_req, reply) => {
  let lines = [];
  try {
    lines = execFileSync('crontab', ['-l'], { encoding: 'utf8' })
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
  } catch {
    lines = [];
  }
  const lastIngest = {};
  for (const r of recentRunsStmt.all()) if (!lastIngest[r.kind]) lastIngest[r.kind] = r;
  const lastBackup = backupStatus();
  const lastSnap = db
    .prepare('SELECT day, records, created_at FROM db_snapshots ORDER BY day DESC LIMIT 1')
    .get();
  const firstLogLine = (file) => {
    const tail = readTail(path.join(dataDir, file), 1);
    const line = tail?.lines?.[0];
    if (!line) return null;
    const m = /^\[([^\]]+)\]\s*(.*)$/.exec(line);
    return m ? { at: Date.parse(m[1]) || null, text: maskHome(m[2]) } : { at: null, text: maskHome(line) };
  };
  const tasks = lines
    .map((line) => {
      const m = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line);
      if (!m) return null;
      const schedule = m.slice(1, 6).join(' ');
      const cmdRaw = m[6];
      let label = cmdRaw;
      let last = null;
      let known = false;
      if (cmdRaw.includes('cron-ingest.sh')) {
        known = true;
        const kind = (cmdRaw.match(/cron-ingest\.sh\s+(\S+)/) || [])[1] || 'current';
        const names = {
          current: 'Текущи данни',
          daily: 'Дневни агрегати',
          cameras: 'Камери',
          'backfill-retry': 'Backfill retry'
        };
        label = `Ingest: ${names[kind] ?? kind}`;
        const r = lastIngest[kind === 'backfill-retry' ? 'backfill' : kind];
        if (r) last = { at: r.finished_at ?? r.started_at, ok: r.status === 'ok', text: r.message ?? '' };
      } else if (cmdRaw.includes('backup-db.sh')) {
        known = true;
        label = 'Бекъп на базата';
        const l = lastBackup?.lastError
          ? { ...lastBackup.lastError, ok: false }
          : lastBackup?.lastOk
            ? { ...lastBackup.lastOk, ok: true }
            : null;
        if (l) last = { at: l.at ? Date.parse(l.at) : null, ok: l.ok, text: maskHome(l.message) };
      } else if (cmdRaw.includes('health-check.sh')) {
        known = true;
        label = 'Health check';
        const l = firstLogLine('health.log');
        if (l) last = { at: l.at, ok: !/FAIL/.test(l.text), text: l.text };
      } else if (cmdRaw.includes('check-alerts.sh')) {
        known = true;
        label = 'Известия (правила)';
        const l = firstLogLine('alerts.log');
        if (l) last = { at: l.at, ok: !/ГРЕШКА/.test(l.text), text: l.text };
      } else if (cmdRaw.includes('check-push.sh')) {
        known = true;
        label = 'Web Push';
        const l = firstLogLine('push.log');
        if (l) last = { at: l.at, ok: !/ГРЕШКА/.test(l.text), text: l.text };
      } else if (cmdRaw.includes('snapshot-db.sh')) {
        known = true;
        label = 'Snapshot на растежа';
        if (lastSnap) {
          last = {
            at: lastSnap.created_at,
            ok: true,
            text: `snapshot ${lastSnap.day} · ${lastSnap.records.toLocaleString('bg-BG')} записа`
          };
        }
      }
      // Показваме само задачите на проекта; чуждите/лични cron записи не се връщат.
      if (!known) return null;
      return { schedule, label, command: maskHome(cmdRaw), last };
    })
    .filter(Boolean);
  reply.header('Cache-Control', 'no-store');
  return { tasks };
});

app.get('/api/admin/metrics', async (_req, reply) => {
  const mem = process.memoryUsage();
  reply.header('Cache-Control', 'no-store');
  return {
    startedAt: metricsState.startedAt,
    uptimeSec: Math.round(process.uptime()),
    totals: {
      requests: metricsState.requests,
      errors4xx: metricsState.errors4xx,
      errors5xx: metricsState.errors5xx,
      rateLimited: metricsState.rateLimited
    },
    routes: [...metricsState.routes.entries()]
      .map(([route, m]) => ({
        route,
        count: m.count,
        avgMs: +(m.totalMs / m.count).toFixed(1),
        maxMs: +m.maxMs.toFixed(1),
        errors: m.errors
      }))
      .sort((a, b) => b.count - a.count),
    memory: {
      rssMB: +(mem.rss / 1048576).toFixed(1),
      heapUsedMB: +(mem.heapUsed / 1048576).toFixed(1)
    }
  };
});

app.get('/api/nodes', async (_req, reply) => {
  withShortCache(reply, 30);
  return enrichedNodes().rows;
});

/**
 * Станции + изчислени флагове: свежест, физически невалидни стойности
 * и температурни отклонения спрямо медианата на активната мрежа.
 */
function enrichedNodes() {
  if (enrichedCache.at && Date.now() - enrichedCache.at < ENRICH_TTL_MS) return enrichedCache;
  const base = nodesStmt.all().map(withFreshness);
  const temps = base
    .filter((r) => r.active === 1 && r.suspect === 0 && r.t != null)
    .map((r) => r.t)
    .sort((a, b) => a - b);
  const median = temps.length ? temps[Math.floor(temps.length / 2)] : null;
  const month = new Date().getMonth() + 1;
  const limit = SEASON_TEMP_DEVIATION[month] ?? 25;

  // Пространствена проверка: оценка от съседните станции без самата нея.
  const pts = base.filter(
    (n) =>
      n.active === 1 &&
      n.suspect !== 1 &&
      n.t != null &&
      n.lat != null &&
      n.lon != null &&
      n.t > -45 &&
      n.t < 60
  );
  const residuals = new Map();
  for (const n of pts) {
    let wSum = 0;
    let vSum = 0;
    const cosLat = Math.cos((n.lat * Math.PI) / 180);
    for (const p of pts) {
      if (p.id === n.id) continue;
      const dx = (p.lon - n.lon) * cosLat;
      const dy = p.lat - n.lat;
      const d2 = dx * dx + dy * dy + 1e-4;
      const w = 1 / d2;
      wSum += w;
      vSum += w * p.t;
    }
    if (wSum > 0) residuals.set(n.id, n.t - vSum / wSum);
  }
  const absRes = [...residuals.values()].map(Math.abs).sort((a, b) => a - b);
  const medRes = absRes.length ? absRes[Math.floor(absRes.length / 2)] : 0;
  const spatialLimit = Math.max(10, medRes * 3);

  // Пространствена проверка за налягане: налягането е гладко поле — отклонение
  // от съседните станции (IDW) над 8 hPa е признак за разкалибриран датчик
  // (напр. N234 Ямбол беше с ~17 hPa под околните).
  const pPts = base.filter(
    (n) =>
      n.active === 1 &&
      n.suspect !== 1 &&
      n.p_sea != null &&
      n.p_sea >= 900 &&
      n.p_sea <= 1100 &&
      n.lat != null &&
      n.lon != null
  );
  const pResiduals = new Map();
  for (const n of pPts) {
    let wSum = 0;
    let vSum = 0;
    const cosLat = Math.cos((n.lat * Math.PI) / 180);
    for (const p of pPts) {
      if (p.id === n.id) continue;
      const dx = (p.lon - n.lon) * cosLat;
      const dy = p.lat - n.lat;
      const d2 = dx * dx + dy * dy + 1e-4;
      const w = 1 / d2;
      wSum += w;
      vSum += w * p.p_sea;
    }
    if (wSum > 0) pResiduals.set(n.id, n.p_sea - vSum / wSum);
  }
  const absPRes = [...pResiduals.values()].map(Math.abs).sort((a, b) => a - b);
  const medPRes = absPRes.length ? absPRes[Math.floor(absPRes.length / 2)] : 0;
  const pSpatialLimit = Math.max(8, medPRes * 4);

  // Радиационна проверка: стойности далеч над нормалния фон за мрежата.
  const cpmVals = base
    .filter((n) => n.active === 1 && n.cpm != null && n.cpm >= 0 && n.cpm <= 400)
    .map((n) => n.cpm)
    .sort((a, b) => a - b);
  const cpmMedian = cpmVals.length ? cpmVals[Math.floor(cpmVals.length / 2)] : null;
  const cpmLimit = cpmMedian != null ? Math.max(150, cpmMedian * 5) : 300;

  // PM2.5: стойности далеч над нормалното за мрежата (заседнал/наситен сензор).
  const pmVals = base
    .filter((n) => n.active === 1 && n.pm25 != null && n.pm25 >= 0 && n.pm25 <= 400)
    .map((n) => n.pm25)
    .sort((a, b) => a - b);
  const pmMedian = pmVals.length ? pmVals[Math.floor(pmVals.length / 2)] : null;
  const pmLimit = pmMedian != null ? Math.max(300, pmMedian * 8) : 300;

  const rows = base.map((r) => {
    // Проверките за качество на „текущите“ данни (outlier/spatial/soft) важат
    // само за активни станции — иначе стар запис от офлайн станция може да я
    // маркира като съмнителна. Физически невалидната последна стойност (range)
    // обаче важи и за офлайн станции, за да не се показват счупени данни по картите.
    const active = r.active === 1;
    const outlier =
      active && median != null && r.t != null && Math.abs(r.t - median) > limit ? 1 : 0;
    const flags = active ? extraFlags(r) : [];
    if (r.suspect === 1) flags.unshift('range');
    if (active) {
      const res = residuals.get(r.id);
      if (res != null && Math.abs(res) > spatialLimit) flags.unshift('spatial');
      const pRes = pResiduals.get(r.id);
      if (pRes != null && Math.abs(pRes) > pSpatialLimit) flags.push('pressure');
      if (r.cpm != null && r.cpm > cpmLimit) flags.push('cpm');
      if (r.pm25 != null && r.pm25 > pmLimit) flags.push('pmHigh');
      if (outlier) flags.push('temp_outlier');
    }
    const uniq = [...new Set(flags)];
    return {
      ...r,
      temp_outlier: outlier,
      quality_flags: uniq,
      suspect: r.suspect === 1 || (active && (outlier === 1 || uniq.length)) ? 1 : 0
    };
  });
  // Систематично топли станции (постоянен bias спрямо съседите по височина) —
  // твърд флаг, защото изкривяват температурната карта и статистиките.
  const biasById = computeTempBias(rows);
  for (const r of rows) {
    const b = biasById.get(r.id);
    if (b == null) continue;
    r.quality_flags = [...new Set([...r.quality_flags, 'bias'])];
    r.suspect = 1;
    r.temp_bias = b;
  }
  const pmStuck = computePmStuck(rows);
  for (const r of rows) {
    if (!pmStuck.has(r.id)) continue;
    r.quality_flags = [...new Set([...r.quality_flags, 'pmStuck'])];
    r.suspect = 1;
  }
  const rhStuck = computeRhStuck(rows);
  for (const r of rows) {
    if (!rhStuck.has(r.id)) continue;
    r.quality_flags = [...new Set([...r.quality_flags, 'rhStuck'])];
    r.suspect = 1;
  }
  // Статистиките (медианата на мрежата) не ползват данни от съмнителни станции:
  // изключваме тежките флагове и меките, които засягат температурата (stuck/jump).
  const statsTemps = rows
    .filter((r) => r.active === 1 && !rowExcludedForMetric(r, 't') && r.t != null)
    .map((r) => r.t)
    .sort((a, b) => a - b);
  const statsMedian = statsTemps.length
    ? statsTemps[Math.floor(statsTemps.length / 2)]
    : null;
  enrichedCache = { at: Date.now(), median: statsMedian, rows };
  return enrichedCache;
}

/**
 * Допълнителни проверки за качество:
 * 1. Tdew <= T; 2. Psea спрямо Praw+височина; 3. скок спрямо предишен запис;
 * 4. заседнал сензор (~1 час еднакви T и RH).
 */
function extraFlags(row) {
  const flags = [];

  if (row.dew != null && row.t != null && row.dew > row.t + 0.5) flags.push('dew');

  if (row.p_sea != null && row.p_raw != null && row.altitude != null && row.t != null) {
    const expected = seaPressure(row.p_raw, row.altitude, row.t);
    if (expected != null && Math.abs(row.p_sea - expected) > 10) flags.push('pressure');
  }


  // Скок/заседнал сензор проверяваме само за активни станции.
  if (row.active !== 1) return [...new Set(flags)];

  const prev = prevReadingStmt.get(row.id);
  if (prev && row.last_ts != null && row.last_ts - prev.ts <= 10 * 60_000) {
    if (row.t != null && prev.t != null && Math.abs(row.t - prev.t) > 8) flags.push('jump');
    if (row.p_sea != null && prev.p_sea != null && Math.abs(row.p_sea - prev.p_sea) > 5)
      flags.push('jump');
  }

  const recent = recentStmt.all(row.id);
  if (recent.length >= 12) {
    const sameT = recent.every((x) => x.t === recent[0].t);
    const sameRH = recent.every((x) => x.rh === recent[0].rh);
    const span = recent[0].ts - recent[recent.length - 1].ts;
    const hasValues = recent[0].t != null && recent[0].rh != null;
    if (hasValues && sameT && sameRH && span >= 45 * 60_000) flags.push('stuck');
  }

  return [...new Set(flags)];
}

app.get('/api/cameras', async (_req, reply) => {
  withShortCache(reply, 300);
  return camerasStmt.all().map((c) => ({
    ...c,
    video_url: `https://meter.ac/gs/nodes/${c.node_id}/snap-video-last-1d.mp4`,
    snap_url: `https://meter.ac/gs/nodes/${c.node_id}/snap.jpg`
  }));
});

app.get('/api/nodes/:id', async (req, reply) => {
  const id = req.params.id;
  const node = enrichedNodes().rows.find((r) => r.id === id);
  if (!node) return reply.code(404).send({ error: 'not found' });
  withShortCache(reply, 30);
  return {
    ...node,
    backfill: backfillStmt.get(id) ?? null,
    daily: dailyStatsStmt.get(id),
    raw: rawRangeStmt.get(id) ?? { first: null, last: null }
  };
});

app.get('/api/openapi.json', async (req, reply) => {
  withShortCache(reply, 300);
  return { ...openapi, servers: [{ url: publicOrigin(req) }] };
});

app.get('/api/docs', async (req, reply) => {
  withShortCache(reply, 300);
  return reply
    .type('text/html; charset=utf-8')
    .send(renderDocs({ ...openapi, servers: [{ url: publicOrigin(req) }] }));
});

app.get('/robots.txt', async (req, reply) => {
  reply.header('Cache-Control', 'public, max-age=3600').type('text/plain; charset=utf-8');
  return `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${publicOrigin(req)}/sitemap.xml\n`;
});

app.get('/sitemap.xml', async (req, reply) => {
  const origin = publicOrigin(req);
  const lastmod = new Date().toISOString().slice(0, 10);
  const esc = (s) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  const entries = [
    { loc: `${origin}/`, changefreq: 'hourly', priority: '1.0' },
    { loc: `${origin}/map`, changefreq: 'hourly', priority: '0.9' },
    { loc: `${origin}/compare`, changefreq: 'daily', priority: '0.8' },
    { loc: `${origin}/cameras`, changefreq: 'daily', priority: '0.7' },
    { loc: `${origin}/about`, changefreq: 'monthly', priority: '0.5' },
    ...nodeIdsStmt
      .all()
      .map((n) => ({
        loc: `${origin}/node/${encodeURIComponent(n.id)}`,
        changefreq: 'hourly',
        priority: '0.8'
      }))
  ];
  const body = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${esc(e.loc)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`
    )
    .join('\n');
  reply.header('Cache-Control', 'public, max-age=3600').type('application/xml; charset=utf-8');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
});

// In-memory кеш за таймлапс: ограничен по брой записи и общ размер (JSON байтове).
// Map пази реда на въвеждане → изхвърляме най-старите (LRU-подобно).
const timelapseCache = new Map(); // key `${metric}:${hours}` -> { at, size, data }
const TIMELAPSE_TTL_MS = 60_000;
const TIMELAPSE_MAX_ENTRIES = 24;
const TIMELAPSE_MAX_BYTES = 32 * 1024 * 1024;
let timelapseCacheBytes = 0;

function timelapseCacheGet(key) {
  const entry = timelapseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at >= TIMELAPSE_TTL_MS) {
    timelapseCache.delete(key);
    timelapseCacheBytes -= entry.size;
    return null;
  }
  // Преместваме в края (скоро използван).
  timelapseCache.delete(key);
  timelapseCache.set(key, entry);
  return entry.data;
}

function timelapseCacheSet(key, data) {
  const size = JSON.stringify(data).length;
  if (size > TIMELAPSE_MAX_BYTES) return; // твърде голям за кеша
  const prev = timelapseCache.get(key);
  if (prev) {
    timelapseCache.delete(key);
    timelapseCacheBytes -= prev.size;
  }
  while (
    timelapseCache.size &&
    (timelapseCache.size >= TIMELAPSE_MAX_ENTRIES ||
      timelapseCacheBytes + size > TIMELAPSE_MAX_BYTES)
  ) {
    const oldestKey = timelapseCache.keys().next().value;
    const oldest = timelapseCache.get(oldestKey);
    timelapseCache.delete(oldestKey);
    timelapseCacheBytes -= oldest.size;
  }
  timelapseCache.set(key, { at: Date.now(), size, data });
  timelapseCacheBytes += size;
}

app.get('/api/timelapse', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
  const metric = String(req.query.metric ?? 't');
  const col = READINGS_COLS[metric];
  if (!col) return reply.code(400).send({ error: `unknown metric: ${metric}` });
  const [vMin, vMax] = METRIC_RANGES[metric];
  const hours = Math.min(24 * 30, Math.max(1, Number(req.query.hours) || 24));
  const bust = req.query._ != null;
  const step = 300_000;
  const tol = 15 * 60_000;
  const now = Date.now();
  const reqTo = Number(req.query.to);
  const hasTo = Number.isFinite(reqTo) && reqTo > 0;
  // to = край на периода (Unix ms); по подразбиране „сега“.
  const to = hasTo ? Math.min(reqTo, now) : now;
  const key = hasTo ? `${metric}:${hours}:${Math.floor(to / 60_000)}` : `${metric}:${hours}`;
  const cached = bust ? null : timelapseCacheGet(key);
  if (cached) {
    withShortCache(reply, 60);
    return cached;
  }
  const from = to - hours * 3600_000;
  const start = Math.ceil(from / step) * step;

  // Тежко съмнителните станции се изключват напълно; меките флагове изключват
  // станцията само от таймлапса за засегнатата метрика. Стойностите пак се
  // филтрират по физичните граници на метриката в SQL.
  const excludedIds = suspectNodeIds(metric);
  const stations = db
    .prepare(
      'SELECT id, name, lat, lon FROM nodes WHERE lat IS NOT NULL AND lon IS NOT NULL ORDER BY id'
    )
    .all()
    .filter((s) => !excludedIds.has(s.id));
  const stationIds = stations.map((s) => s.id);

  // Важно: филтърът по node_id пази достъпа до индекса (node_id, ts).
  // Без него SQLite сканира целия индекс от ~94 млн. реда (~25 сек).
  const byNode = new Map();
  const CHUNK = 400;
  for (let i = 0; i < stationIds.length; i += CHUNK) {
    const ids = stationIds.slice(i, i + CHUNK);
    const ph = ids.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT node_id, ts, ${col} AS v FROM readings
         WHERE node_id IN (${ph}) AND ts BETWEEN ? AND ? AND ${col} IS NOT NULL
           AND ${col} BETWEEN ${vMin} AND ${vMax}
         ORDER BY node_id, ts`
      )
      .all(...ids, from - tol, to);
    for (const r of rows) {
      let arr = byNode.get(r.node_id);
      if (!arr) {
        arr = [];
        byNode.set(r.node_id, arr);
      }
      arr.push(r);
    }
  }

  const series = stations.map((s) => ({
    rows: byNode.get(s.id) ?? [],
    i: 0,
    last: null,
    lastTs: null
  }));

  const frames = [];
  for (let ts = start; ts <= to; ts += step) {
    const values = series.map((sr) => {
      while (sr.i < sr.rows.length && sr.rows[sr.i].ts <= ts) {
        sr.last = sr.rows[sr.i].v;
        sr.lastTs = sr.rows[sr.i].ts;
        sr.i++;
      }
      return sr.lastTs != null && ts - sr.lastTs <= tol ? sr.last : null;
    });
    frames.push({ ts, values });
  }

  const data = { from: start, to, step, stations, frames };
  timelapseCacheSet(key, data);
  withShortCache(reply, 60);
  return data;
});

app.get('/api/nodes/:id/quality', async (req, reply) => {
  const id = req.params.id;
  const to = Number(req.query.to) || Date.now();
  const from = Number(req.query.from) || to - 30 * 24 * 3600_000;

  const raw = qualityCountStmt.get(id, from, to);
  const gaps = qualityGapsStmt.get(id, from, to);
  // Дневните агрегати в daily са по локална дата (Europe/Sofia), не UTC.
  const fromDate = localDateStr(new Date(from));
  const toDate = localDateStr(new Date(to));
  const daily = dailyQualityStmt.get(id, fromDate, toDate);

  const expectedRaw = expectedRawBuckets(from, to);
  const expectedDaily = Math.max(1, Math.round((to - from) / 86_400_000));

  withShortCache(reply, 60);
  return {
    nodeId: id,
    from,
    to,
    raw: {
      points: raw.n,
      expected: expectedRaw,
      coverage: Math.min(1, raw.n / expectedRaw),
      first: raw.first,
      last: raw.last
    },
    daily: {
      points: daily.n,
      expected: expectedDaily,
      coverage: Math.min(1, daily.n / expectedDaily),
      first: daily.first,
      last: daily.last
    },
    gaps: {
      count: gaps.n,
      longestMs: gaps.longest ?? 0,
      gapStart: gaps.gapStart ?? null
    }
  };
});

const pad2 = (n) => String(n).padStart(2, '0');
const localDateStr = (d = new Date()) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const localDateFromTs = (ts) => localDateStr(new Date(ts));

// Климатична история на станция: месечни норми, норма за днешната дата и рекорди.
// Тежките заявки (all-time екстремуми от readings) се кешират за 10 минути.
const CLIMATE_TTL_MS = 10 * 60_000;
const CLIMATE_CACHE_MAX = 200;
const climateCache = new Map();

function climateForNode(nodeId, todayStr) {
  const key = `${nodeId}:${todayStr}`;
  const hit = climateCache.get(key);
  if (hit && Date.now() - hit.at < CLIMATE_TTL_MS) return hit;
  const dailyRows = climateDailyStmt.all(nodeId);
  const history = buildClimateHistory(dailyRows, todayStr);

  const ex = rawExtremesStmt.get(nodeId, MIN_VALID_TS);
  let allTime = null;
  if (ex && ex.mx != null && ex.mn != null) {
    const maxTs = extremeTsStmt.get(nodeId, MIN_VALID_TS, ex.mx)?.ts ?? null;
    const minTs = extremeTsStmt.get(nodeId, MIN_VALID_TS, ex.mn)?.ts ?? null;
    allTime = {
      max: maxTs != null ? { t: round1(ex.mx), date: localDateFromTs(maxTs) } : null,
      min: minTs != null ? { t: round1(ex.mn), date: localDateFromTs(minTs) } : null,
      from: ex.firstTs != null ? localDateFromTs(ex.firstTs) : null
    };
  }

  const entry = { at: Date.now(), history, allTime };
  climateCache.set(key, entry);
  while (climateCache.size > CLIMATE_CACHE_MAX) {
    climateCache.delete(climateCache.keys().next().value);
  }
  return entry;
}

app.get('/api/nodes/:id/climate', async (req, reply) => {
  const id = req.params.id;
  const node = enrichedNodes().rows.find((r) => r.id === id);
  if (!node) return reply.code(404).send({ error: 'not found' });

  const todayStr = localDateStr();
  const { history, allTime } = climateForNode(id, todayStr);
  const currentT = node.t ?? null;
  const fresh = node.active === 1 && currentT != null;
  const normalT = history.today.normalT;
  const anomalyT = fresh && normalT != null ? round1(currentT - normalT) : null;
  const newHigh =
    fresh && history.today.recordHigh != null && currentT > history.today.recordHigh.t;
  const newLow = fresh && history.today.recordLow != null && currentT < history.today.recordLow.t;

  withShortCache(reply, 60);
  return {
    nodeId: id,
    today: { ...history.today, currentT, anomalyT, newHigh, newLow },
    allTime,
    monthly: history.monthly,
    years: history.years
  };
});

app.get('/api/nodes/:id/aqi', async (req, reply) => {
  const id = req.params.id;
  if (!nodeExistsStmt.get(id)) return reply.code(404).send({ error: 'not found' });
  const range = dailyRangeStmt.get(id);
  if (!range?.first || !range?.last) {
    const year = new Date().getFullYear();
    return { nodeId: id, ...buildAqiYear(year, []), availableYears: [] };
  }
  const minYear = Number(range.first.slice(0, 4));
  const maxYear = Number(range.last.slice(0, 4));
  const requested = Number.parseInt(req.query.year, 10);
  const year = Number.isFinite(requested)
    ? Math.min(maxYear, Math.max(minYear, requested))
    : maxYear;
  const rows = aqiDailyStmt.all(id, `${year}-01-01`, `${year}-12-31`);
  const availableYears = [];
  for (let y = maxYear; y >= minYear; y--) availableYears.push(y);

  withShortCache(reply, 300);
  return { nodeId: id, ...buildAqiYear(year, rows), availableYears };
});

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Медиана на мрежата по 5-минутни интервали (raw) или по дни (daily).
const NETWORK_CACHE_TTL_MS = 60_000;
const NETWORK_CACHE_MAX = 32;
const networkCache = new Map();

app.get(
  '/api/network/series',
  { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
  async (req, reply) => {
    const metric = String(req.query.metric ?? 't');
    const resolution = req.query.res === 'daily' ? 'daily' : 'raw';
    const cols = resolution === 'daily' ? DAILY_COLS : READINGS_COLS;
    const col = cols[metric];
    if (!col) return reply.code(400).send({ error: `unknown metric: ${metric}` });
    const to = Number(req.query.to) || Date.now();
    const from =
      Number(req.query.from) ||
      to - (resolution === 'daily' ? 365 : 7) * 86_400_000;
    if (resolution === 'raw' && to - from > 62 * 86_400_000) {
      return reply.code(400).send({ error: 'raw range too long (max 62 days); use res=daily' });
    }
    const [vMin, vMax] = METRIC_RANGES[metric];
    // Ключът е закръглен до 5-минутен bucket, за да се хваща кешът и при леки
    // разлики в from/to (frontend-ът също закръгля to до bucket).
    const BUCKET_MS = 300_000;
    const key = `${metric}:${resolution}:${
      Math.floor(from / BUCKET_MS) * BUCKET_MS
    }:${Math.ceil(to / BUCKET_MS) * BUCKET_MS}`;
    const hit = networkCache.get(key);
    if (hit && Date.now() - hit.at < NETWORK_CACHE_TTL_MS) {
      withShortCache(reply, 60);
      return hit.data;
    }

    const excludedIds = suspectNodeIds(metric);
    const ids = networkIdsStmt
      .all()
      .map((r) => r.id)
      .filter((id) => !excludedIds.has(id));

    const points = [];
    const networkBuckets = new Map();
    const CHUNK = 100;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      const ph = chunk.map(() => '?').join(',');
      if (resolution === 'daily') {
        const fromDate = localDateStr(new Date(from));
        const toDate = localDateStr(new Date(to));
        const rows = db
          .prepare(
            `SELECT node_id, date, ${col} AS v FROM daily
             WHERE node_id IN (${ph}) AND date >= ? AND date <= ?
               AND ${col} IS NOT NULL AND ${col} BETWEEN ${vMin} AND ${vMax}`
          )
          .all(...chunk, fromDate, toDate);
        for (const r of rows) {
          let a = networkBuckets.get(r.date);
          if (!a) networkBuckets.set(r.date, (a = []));
          a.push(r.v);
        }
      } else {
        const rows = db
          .prepare(
            `SELECT node_id, ts, ${col} AS v FROM readings
             WHERE node_id IN (${ph}) AND ts BETWEEN ? AND ?
               AND ${col} IS NOT NULL AND ${col} BETWEEN ${vMin} AND ${vMax}`
          )
          .all(...chunk, from, to);
        for (const r of rows) {
          const bucket = Math.round(r.ts / 300_000) * 300_000;
          let a = networkBuckets.get(bucket);
          if (!a) networkBuckets.set(bucket, (a = []));
          a.push(r.v);
        }
      }
    }

    const keys = [...networkBuckets.keys()].sort((a, b) =>
      resolution === 'daily' ? String(a).localeCompare(String(b)) : a - b
    );
    for (const k of keys) {
      const vals = networkBuckets.get(k);
      if (vals.length < 3) continue; // поне 3 станции за смислена медиана
      const m = median(vals);
      if (m == null) continue;
      points.push([resolution === 'daily' ? Date.parse(k) : k, round1(m)]);
    }

    const data = { nodeId: 'network', metric, resolution, points: downsample(points) };
    networkCache.set(key, { at: Date.now(), data });
    while (networkCache.size > NETWORK_CACHE_MAX) {
      networkCache.delete(networkCache.keys().next().value);
    }
    withShortCache(reply, 60);
    return data;
  }
);

app.get('/api/nodes/:id/series', { config: { rateLimit: { max: 180, timeWindow: '1 minute' } } }, async (req, reply) => {
  const id = req.params.id;
  const metric = String(req.query.metric ?? 't');
  const resolution = req.query.res === 'daily' ? 'daily' : 'raw';
  const cols = resolution === 'daily' ? DAILY_COLS : READINGS_COLS;
  const col = cols[metric];
  if (!col) return reply.code(400).send({ error: `unknown metric: ${metric}` });

  const to = Number(req.query.to) || Date.now();
  const from = Number(req.query.from) || 0;
  const [vMin, vMax] = METRIC_RANGES[metric];

  let rows;
  if (resolution === 'daily') {
    // Дневните агрегати са по локална дата (Europe/Sofia), не по UTC.
    const fromDate = localDateStr(new Date(from));
    const toDate = localDateStr(new Date(to));
    rows = db
      .prepare(
        `SELECT date, ${col} AS v FROM daily
         WHERE node_id = ? AND date >= ? AND date <= ? AND ${col} IS NOT NULL
           AND ${col} BETWEEN ${vMin} AND ${vMax}
         ORDER BY date`
      )
      .all(id, fromDate, toDate);
  } else {
    rows = db
      .prepare(
        `SELECT ts, ${col} AS v FROM readings
         WHERE node_id = ? AND ts BETWEEN ? AND ? AND ${col} IS NOT NULL
           AND ${col} BETWEEN ${vMin} AND ${vMax}
         ORDER BY ts`
      )
      .all(id, from, to);
  }

  const points = rows.map((r) => [resolution === 'daily' ? Date.parse(r.date) : r.ts, r.v]);
  withShortCache(reply, 60);
  return { nodeId: id, metric, resolution, points: downsample(points) };
});

const DEFAULT_META_TITLE =
  'MeterAC Platform — метеорологични станции, карта и качество на въздуха';
const DEFAULT_META_DESCRIPTION =
  'Локален архив и визуализация на данните от meter.ac за България — 230+ метеорологични станции, графики, карта, камери, климат, качество на въздуха, PM2.5 и AQI.';

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Мета данни за сървърно инжектиране в index.html (OG/Twitter/canonical/robots). */
function routeMeta(req, origin) {
  let pathname = '/';
  let search = '';
  try {
    const u = new URL(String(req.url || '/'), 'http://local');
    pathname = u.pathname || '/';
    search = u.search || '';
  } catch {
    /* използваме началните стойности */
  }
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    /* оставяме суровия path */
  }
  if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '');

  let title = DEFAULT_META_TITLE;
  let description = DEFAULT_META_DESCRIPTION;
  let robots = 'index,follow,max-image-preview:large';

  const nodeMatch = /^\/node\/([^/]+)$/i.exec(pathname);
  if (nodeMatch) {
    const id = nodeMatch[1];
    const node = nodeMetaStmt.get(id);
    if (node) {
      const place = node.location && node.location !== node.name ? `, ${node.location}` : '';
      title = `${node.name} (${node.id}) — MeterAC Platform`;
      description = `Актуални данни, графика, климат, рекорди и качество на въздуха за станция ${node.name} (${node.id})${place} от meter.ac.`;
    } else {
      title = `${id} — MeterAC Platform`;
      description = `Станция ${id} — актуални данни, графика и климат от meter.ac.`;
    }
  } else if (pathname === '/map') {
    title = 'Карта — MeterAC Platform';
    description =
      'Интерактивна карта на метеорологичните станции в България — стойности по метрика, температура, влажност, налягане, PM2.5, радиация и timelapse.';
  } else if (pathname === '/compare') {
    title = 'Сравнение на станции — MeterAC Platform';
    description =
      'Сравняване на до 4 станции или мрежовата медиана от meter.ac — температура, влажност, налягане, PM2.5, радиация и още.';
  } else if (pathname === '/cameras') {
    title = 'Камери — MeterAC Platform';
    description =
      'Актуални камери от метеорологичните станции на meter.ac — видео поток и последен кадър.';
  } else if (pathname === '/about') {
    title = 'За meter.ac — MeterAC Platform';
    description =
      'Информация за мрежата meter.ac, проекта MeterAC Platform, източниците на данни и технологиите.';
  } else if (pathname === '/admin' || pathname.startsWith('/admin/') || pathname === '/status') {
    title = 'Администрация — MeterAC Platform';
    description =
      'Демо администрация (само за преглед) на MeterAC Platform — състояние на системата, съмнителни станции, качество и експлоатация.';
    robots = 'noindex,nofollow';
  }

  const base = origin + (pathname === '/' ? '/' : pathname);
  return {
    title: title.slice(0, 140),
    description: description.slice(0, 320),
    robots,
    canonical: base,
    ogUrl: base + search
  };
}

function applyMetaTags(html, meta) {
  const e = escHtml;
  const set = (re, tag) => html.replace(re, tag);
  html = set(/<title>[\s\S]*?<\/title>/i, `<title>${e(meta.title)}</title>`);
  html = set(
    /<meta\s+name="description"[\s\S]*?\/>/i,
    `<meta name="description" content="${e(meta.description)}" />`
  );
  html = set(
    /<meta\s+name="robots"[\s\S]*?\/>/i,
    `<meta name="robots" content="${e(meta.robots)}" />`
  );
  html = set(
    /<link\s+rel="canonical"[\s\S]*?\/>/i,
    `<link rel="canonical" href="${e(meta.canonical)}" />`
  );
  html = set(
    /<meta\s+property="og:title"[\s\S]*?\/>/i,
    `<meta property="og:title" content="${e(meta.title)}" />`
  );
  html = set(
    /<meta\s+property="og:description"[\s\S]*?\/>/i,
    `<meta property="og:description" content="${e(meta.description)}" />`
  );
  html = set(
    /<meta\s+property="og:url"[\s\S]*?\/>/i,
    `<meta property="og:url" content="${e(meta.ogUrl)}" />`
  );
  html = set(
    /<meta\s+name="twitter:title"[\s\S]*?\/>/i,
    `<meta name="twitter:title" content="${e(meta.title)}" />`
  );
  html = set(
    /<meta\s+name="twitter:description"[\s\S]*?\/>/i,
    `<meta name="twitter:description" content="${e(meta.description)}" />`
  );
  return html;
}

const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));
if (fs.existsSync(webDist)) {
  const indexFile = path.join(webDist, 'index.html');
  const sendIndex = (req, reply) => {
    const origin = publicOrigin(req);
    let html = fs.readFileSync(indexFile, 'utf8').replaceAll('__METERAC_ORIGIN__', origin);
    html = applyMetaTags(html, routeMeta(req, origin));
    return reply
      .type('text/html; charset=utf-8')
      .header('Cache-Control', 'no-cache')
      .send(html);
  };

  // Всичко под /api, което не съществува, връща JSON 404 (преди SPA fallback-а).
  app.all('/api/*', async (_req, reply) => reply.code(404).send({ error: 'not found' }));
  app.get('/', sendIndex);
  app.get('/index.html', sendIndex);
  await app.register(fastifyStatic, { root: webDist });
  app.setNotFoundHandler((req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      const urlPath = String(req.url || '').split('?')[0];
      const missingAsset =
        urlPath.startsWith('/assets/') || path.extname(urlPath) !== '';
      if (!missingAsset && !urlPath.startsWith('/api/')) return sendIndex(req, reply);
      return reply.code(404).type('text/plain; charset=utf-8').send('Not found');
    }
    return reply.code(404).send({ error: 'not found' });
  });
}

const port = process.env.PORT ? Number(process.env.PORT) : 8787;

/**
 * Origine-ът, с който е достъпено API-то (за OG таговете и OpenAPI).
 * Деплоймент-специфичният адрес не се пази в репото; взима се от заявката.
 */
function publicOrigin(req) {
  const hostHeader = String(req.headers.host || '');
  const validHost = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::\d+)?$/.test(hostHeader);
  const host = validHost ? hostHeader : '127.0.0.1:8787';
  const protocol = req.protocol === 'https' ? 'https' : 'http';
  return `${protocol}://${host}`;
}

// Начален запис на съмнителните станции + периодична актуализация на историята.
try {
  recordSuspectSnapshot(true);
} catch (e) {
  console.error('suspect snapshot failed', e?.message ?? e);
}
setInterval(() => {
  try {
    recordSuspectSnapshot();
  } catch {
    /* не е критично */
  }
}, 5 * 60_000);

const address = await app.listen({ port, host: process.env.HOST || '0.0.0.0' });
console.log(`API listening on ${address}`);
