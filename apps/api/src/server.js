import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, defaultDbPath, isPlausibleReading, seaPressure, SEASON_TEMP_DEVIATION } from '@meterac/core';
import { openapi, renderDocs } from './openapi.js';

const dbPath = process.env.METERAC_DB || defaultDbPath;
const db = openDb(dbPath);
const app = Fastify({
  logger: { level: 'warn' },
  // Доверяваме X-Forwarded-For само на локалния прокси (Tailscale Funnel),
  // за да не може клиент от LAN да подправи IP-то и да заобиколи rate limit-а.
  trustProxy: (address) =>
    address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
});

await app.register(fastifyHelmet, {
  crossOriginEmbedderPolicy: false,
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

const NODE_SELECT = `
  SELECT n.id, n.name, n.location, n.lat, n.lon, n.altitude, n.online, n.uptime30,
         n.status_text, n.sensors, n.updated_at,
         r.ts AS last_ts, r.t, r.dew, r.p_raw, r.p_sea, r.rh, r.pm25, r.pm10, r.cpm
  FROM nodes n
  LEFT JOIN readings r ON r.node_id = n.id
    AND r.ts = (SELECT MAX(ts) FROM readings r2 WHERE r2.node_id = n.id)
`;

const nodesStmt = db.prepare(`${NODE_SELECT} ORDER BY n.name COLLATE NOCASE`);
const backfillStmt = db.prepare(`SELECT * FROM backfill WHERE node_id = ?`);
const dailyStatsStmt = db.prepare(
  `SELECT COUNT(*) AS n, MIN(date) AS first, MAX(date) AS last FROM daily WHERE node_id = ?`
);
const summaryStmt = db.prepare(`SELECT COUNT(*) AS n, SUM(online) AS online FROM nodes`);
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
let enrichedCache = { at: 0, median: null, rows: [] };

const withFreshness = (row) => ({
  ...row,
  active: row.last_ts != null && Date.now() - row.last_ts <= FRESH_WINDOW_MS ? 1 : 0,
  suspect: isPlausibleReading({
    t: row.t,
    rh: row.rh,
    pRaw: row.p_raw,
    pSea: row.p_sea,
    pm25: row.pm25,
    pm10: row.pm10,
    cpm: row.cpm
  })
    ? 0
    : 1
});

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

const READINGS_COLS = {
  t: 't',
  dew: 'dew',
  p: 'p_sea',
  p_raw: 'p_raw',
  rh: 'rh',
  pm25: 'pm25',
  pm10: 'pm10',
  cpm: 'cpm'
};
const DAILY_COLS = {
  t: 't',
  dew: 'dew',
  p: 'p_sea',
  p_raw: 'p',
  rh: 'rh',
  pm25: 'pm25',
  pm10: 'pm10',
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
  pm10: [0, 2000],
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

app.get('/api/health', { config: { rateLimit: false } }, async (_req, reply) => {
  const now = Date.now();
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

  reply.code(ok ? 200 : 503).header('Cache-Control', 'no-store');
  return { ok, time: now, checks };
});

app.get('/api/summary', async (_req, reply) => {
  const nodes = summaryStmt.get();
  const active = activeCountStmt.get(Date.now() - FRESH_WINDOW_MS);
  withShortCache(reply, 30);
  return {
    nodes: nodes.n,
    online: nodes.online ?? 0,
    active: active.n,
    tempMedian: enrichedNodes().median,
    lastRun: lastRunStmt.get() ?? null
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
    const outlier =
      median != null && r.t != null && Math.abs(r.t - median) > limit ? 1 : 0;
    const flags = extraFlags(r);
    const res = residuals.get(r.id);
    if (res != null && Math.abs(res) > spatialLimit) flags.unshift('spatial');
    if (r.cpm != null && r.cpm > cpmLimit) flags.push('cpm');
    if (r.pm25 != null && r.pm25 > pmLimit) flags.push('pmHigh');
    if (outlier) flags.push('temp_outlier');
    if (r.suspect === 1) flags.unshift('range');
    const uniq = [...new Set(flags)];
    return {
      ...r,
      temp_outlier: outlier,
      quality_flags: uniq,
      suspect: r.suspect === 1 || outlier === 1 || uniq.length ? 1 : 0
    };
  });
  enrichedCache = { at: Date.now(), median, rows };
  return enrichedCache;
}

/**
 * Допълнителни проверки за качество:
 * 1. Tdew <= T; 2. Psea спрямо Praw+височина; 3. скок спрямо предишен запис;
 * 4. заседнал сензор (~1 час еднакви T и RH); 5. PM10 >= PM2.5.
 */
function extraFlags(row) {
  const flags = [];

  if (row.dew != null && row.t != null && row.dew > row.t + 0.5) flags.push('dew');

  if (row.p_sea != null && row.p_raw != null && row.altitude != null && row.t != null) {
    const expected = seaPressure(row.p_raw, row.altitude, row.t);
    if (expected != null && Math.abs(row.p_sea - expected) > 10) flags.push('pressure');
  }

  // Скок/заседнал сензор проверяваме само за активни станции.
  if (row.active !== 1) return flags;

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

  if (row.pm10 != null && row.pm25 != null && row.pm10 < row.pm25) flags.push('pm');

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
    daily: dailyStatsStmt.get(id)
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
  const key = `${metric}:${hours}`;
  const cached = bust ? null : timelapseCacheGet(key);
  if (cached) {
    withShortCache(reply, 60);
    return cached;
  }
  const step = 300_000;
  const tol = 15 * 60_000;
  const to = Date.now();
  const from = to - hours * 3600_000;
  const start = Math.ceil(from / step) * step;

  const suspectIds = new Set(
    enrichedNodes()
      .rows.filter((r) => r.suspect === 1)
      .map((r) => r.id)
  );

  const stations = db
    .prepare(
      'SELECT id, name, lat, lon FROM nodes WHERE lat IS NOT NULL AND lon IS NOT NULL ORDER BY id'
    )
    .all()
    .filter((s) => !suspectIds.has(s.id));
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
  const fromDate = new Date(from).toISOString().slice(0, 10);
  const toDate = new Date(to).toISOString().slice(0, 10);
  const daily = dailyQualityStmt.get(id, fromDate, toDate);

  const expectedRaw = Math.max(1, Math.floor((to - from) / 300_000) + 1);
  const expectedDaily = Math.max(1, Math.round((to - from) / 86_400_000));

  withShortCache(reply, 60);
  return {
    nodeId: id,
    from,
    to,
    raw: {
      points: raw.n,
      expected: expectedRaw,
      coverage: raw.n / expectedRaw,
      first: raw.first,
      last: raw.last
    },
    daily: {
      points: daily.n,
      expected: expectedDaily,
      coverage: daily.n / expectedDaily,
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
    const fromDate = new Date(from).toISOString().slice(0, 10);
    const toDate = new Date(to).toISOString().slice(0, 10);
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

const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));
if (fs.existsSync(webDist)) {
  const indexFile = path.join(webDist, 'index.html');
  const sendIndex = (req, reply) => {
    const html = fs
      .readFileSync(indexFile, 'utf8')
      .replaceAll('__METERAC_ORIGIN__', publicOrigin(req));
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
    if (req.method === 'GET' || req.method === 'HEAD') return sendIndex(req, reply);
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

const address = await app.listen({ port, host: process.env.HOST || '0.0.0.0' });
console.log(`API listening on ${address}`);
