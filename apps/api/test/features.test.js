import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, seaPressure } from '@meterac/core';

const root = fileURLToPath(new URL('../../../', import.meta.url));

function fmtLocalDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function seedDb(dbPath) {
  const db = openDb(dbPath);
  const now = Date.now();
  const bucket = Math.floor(now / 300_000) * 300_000;

  const node = db.prepare(`
    INSERT INTO nodes (id, name, location, lat, lon, altitude, online, status_text, uptime30, sensors, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, '✔ 60 s', 95, '{}', ?)
  `);
  node.run('N25', 'Troyan', 'Troyan', 42.8876, 24.7121, 0, 1, now);
  node.run('N06', 'Sofia', 'Sofia', 42.6977, 23.3219, 0, 1, now);
  node.run('N23', 'Plovdiv', 'Plovdiv', 42.1354, 24.7453, 0, 1, now);
  node.run('N43', 'Varna', 'Varna', 43.2141, 27.9147, 0, 1, now);
  node.run('N99', 'Offline', 'Offline', 43.0, 25.0, 0, 0, now);
  // N77: мек флаг 'pressure' → suspect, но участва в поле/медиана/timelapse
  node.run('N77', 'SoftFlag', 'SoftFlag', 43.0, 26.5, 0, 1, now);
  // N78: твърд флаг 'range' (t=65°C) → изключена от поле/медиана/timelapse
  node.run('N78', 'HardFlag', 'HardFlag', 43.3, 24.0, 0, 1, now);
  // N79: налягането е вътрешно консистентно, но ~15+ hPa под съседните станции
  // → пространствен флаг 'pressure' (мек, засяга само p)
  node.run('N79', 'PressureOff', 'PressureOff', 42.5, 26.5, 150, 1, now);

  const reading = db.prepare(`
    INSERT INTO readings (node_id, ts, t, dew, p_raw, p_sea, rh, pm25, pm10, cpm, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const latest = [
    ['N25', 10, 1013],
    ['N06', 12, 1013],
    ['N23', 12, 1013],
    ['N43', 20, 1013],
    ['N77', 12, 1035], // p_sea ≠ изчисленото от p_raw → 'pressure'
    ['N78', 65, 1013] // t извън физичните граници → 'range'
  ];
  for (const [id, t, pSea] of latest) {
    reading.run(id, bucket, t, t - 5, 1013, pSea, 55, 12, 18, 25, 'current');
  }
  // N79: p_sea съвпада с изчисленото от p_raw+височина+t, но е далеч от мрежата
  reading.run('N79', bucket, 10, 5, 980, seaPressure(980, 150, 10), 55, 12, 18, 25, 'current');
  // история и екстремуми за N25 (raw); по-стари от 10 мин, за да няма „скок“ флаг
  reading.run('N25', bucket - 1_200_000, 35, 10, 1013, 1013, 40, 10, 15, 25, 'raw');
  reading.run('N25', bucket - 2_400_000, -12, -20, 1013, 1013, 70, 5, 8, 25, 'raw');
  reading.run('N25', bucket - 3_600_000, 4, 0, 1013, 1013, 60, 11, 16, 25, 'raw');
  // стар запис на офлайн станция с екстремна стойност — не бива да я маркира като suspect
  reading.run('N99', bucket - 4 * 3_600_000, 50, 10, 1013, 1013, 30, 12, 18, 25, 'raw');

  // дневни данни за климатични норми/рекорди (динамично спрямо днешната дата)
  const today = new Date();
  const y = today.getFullYear();
  const lastSame = fmtLocalDate(new Date(y - 1, today.getMonth(), today.getDate()));
  const twoSame = fmtLocalDate(new Date(y - 2, today.getMonth(), today.getDate()));
  const lastNear = fmtLocalDate(new Date(y - 1, today.getMonth(), today.getDate() - 3));
  const daily = db.prepare(
    'INSERT INTO daily (node_id, date, t, p, p_sea, dew, rh, pm25, pm10, cpm) VALUES (?, ?, ?, 960, 1013, 0, 70, ?, 20, 25)'
  );
  daily.run('N25', lastSame, 8, 30);
  daily.run('N25', twoSame, -2, 20);
  daily.run('N25', lastNear, 4, 25);
  // AQI година y-3
  const aqiYear = y - 3;
  daily.run('N25', `${aqiYear}-01-10`, 2, 5);
  daily.run('N25', `${aqiYear}-01-11`, 3, 20);
  daily.run('N25', `${aqiYear}-06-01`, 20, 80);

  const bf = db.prepare(
    "INSERT INTO backfill (node_id, status, bytes, rows, downloaded_at) VALUES (?, 'done', 1000, 100, ?)"
  );
  for (const id of ['N25', 'N06', 'N23', 'N43', 'N99']) bf.run(id, now);
  // N99 е офлайн и без backfill ред? нека е с грешка, за да проверим статистиката
  db.prepare("UPDATE backfill SET status = 'error', error = 'test error' WHERE node_id = 'N99'").run();

  const cam = db.prepare(
    'INSERT INTO cameras (node_id, video_bytes, video_updated_at, snap_updated_at, active, checked_at) VALUES (?, 1000, ?, ?, ?, ?)'
  );
  cam.run('N25', now, now, 1, now);
  cam.run('N06', now, now, 0, now);

  db.prepare(
    "INSERT INTO ingest_runs (kind, started_at, finished_at, status, message) VALUES ('current', ?, ?, 'ok', '5 станции')"
  ).run(now - 5000, now - 2000);

  db.close();
  return { bucket, aqiYear, lastSame, twoSame };
}

test('API с реални данни: климат, AQI, мрежова медиана, timelapse, статус и ETag', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meterac-features-'));
  const dbPath = path.join(dir, 'test.db');
  const { bucket, aqiYear, lastSame, twoSame } = seedDb(dbPath);
  // backup.env с shell-подобен default и лог с домашен път — за проверка на
  // разгъването на env стойностите и маскирането на /home/<user> в API отговорите.
  const backupDir = path.join(dir, 'backups');
  fs.mkdirSync(backupDir);
  fs.writeFileSync(path.join(backupDir, 'meterac-2026-01-01.db.zst'), 'archive');
  fs.writeFileSync(
    path.join(backupDir, 'meterac-2026-01-01.db.zst.sha256'),
    'abc123  meterac-2026-01-01.db.zst\n'
  );
  fs.writeFileSync(
    path.join(dir, 'backup.env'),
    `METERAC_BACKUP_DIR="\${METERAC_BACKUP_DIR:-${backupDir}}"\n`
  );
  fs.writeFileSync(
    path.join(dir, 'backup.log'),
    [
      '[2026-01-01T00:00:00.000Z] старт: /home/leakuser/meterac-platform/data/meterac.db (1 GB) → /home/leakuser/Shared/backups',
      '[2026-01-01T00:10:00.000Z] готово · общо 10s · пазени 1 архива'
    ].join('\n') + '\n'
  );

  const child = spawn(process.execPath, ['apps/api/src/server.js'], {
    cwd: root,
    env: {
      ...process.env,
      METERAC_DB: dbPath,
      METERAC_BACKUP_DIR: '',
      PORT: '0',
      HOST: '127.0.0.1',
      // Фиксирана зона, за да тестваме локалните граници на дневните дати.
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

  const get = async (p, headers = {}) => {
    const res = await fetch(address + p, { headers });
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    return { status: res.status, body, headers: res.headers };
  };

  // --- станции + ETag/304
  const nodes = await get('/api/nodes');
  assert.equal(nodes.status, 200);
  assert.equal(nodes.body.length, 8);
  const n25 = nodes.body.find((n) => n.id === 'N25');
  assert.equal(n25.active, 1);
  assert.equal(n25.suspect, 0);
  assert.equal(n25.t, 10);
  const offline = nodes.body.find((n) => n.id === 'N99');
  assert.equal(offline.active, 0);
  assert.equal(offline.suspect, 0);
  assert.deepEqual(offline.quality_flags, []);
  const soft = nodes.body.find((n) => n.id === 'N77');
  assert.equal(soft.active, 1);
  assert.equal(soft.suspect, 1);
  assert.deepEqual(soft.quality_flags, ['pressure']);
  const hard = nodes.body.find((n) => n.id === 'N78');
  assert.equal(hard.active, 1);
  assert.equal(hard.suspect, 1);
  assert.ok(hard.quality_flags.includes('range'));
  const pOff = nodes.body.find((n) => n.id === 'N79');
  assert.equal(pOff.suspect, 1);
  assert.ok(pOff.quality_flags.includes('pressure'), 'очаква се пространствен pressure флаг');

  // Медианата на мрежата (статистика) не ползва съмнителни станции:
  // N78 (range) е изключена, N77 (pressure — не засяга t) участва → медиана 12.
  const summary = await get('/api/summary');
  assert.equal(summary.status, 200);
  assert.equal(summary.body.tempMedian, 12);
  const etag = nodes.headers.get('etag');
  assert.ok(etag && etag.length > 5, 'липсва ETag');
  const cached = await get('/api/nodes', { 'if-none-match': etag });
  assert.equal(cached.status, 304);

  // --- климат и рекорди
  const climate = await get('/api/nodes/N25/climate');
  assert.equal(climate.status, 200);
  assert.equal(climate.body.today.normalT, 3.3);
  assert.deepEqual(climate.body.today.recordHigh, { t: 8, date: lastSame });
  assert.deepEqual(climate.body.today.recordLow, { t: -2, date: twoSame });
  assert.equal(climate.body.today.anomalyT, 6.7);
  assert.equal(climate.body.allTime.max.t, 35);
  assert.equal(climate.body.allTime.min.t, -12);
  assert.equal(climate.body.monthly.length, 12);

  // --- AQI календар
  const aqi = await get(`/api/nodes/N25/aqi?year=${aqiYear}`);
  assert.equal(aqi.status, 200);
  assert.equal(aqi.body.year, aqiYear);
  assert.equal(aqi.body.days.length, 365);
  assert.equal(aqi.body.stats.days, 3);
  assert.equal(aqi.body.stats.mean, 35);
  assert.equal(aqi.body.stats.aboveWhoDaily, 2);
  assert.deepEqual(aqi.body.stats.max, { v: 80, date: `${aqiYear}-06-01` });
  assert.ok(aqi.body.availableYears.includes(aqiYear));

  // --- серия и качество
  const series = await get(
    `/api/nodes/N25/series?metric=t&res=raw&from=${bucket - 3_600_000}&to=${bucket + 300_000}`
  );
  assert.equal(series.status, 200);
  assert.ok(series.body.points.some(([ts, v]) => ts === bucket && v === 10));
  const quality = await get(
    `/api/nodes/N25/quality?from=${bucket - 86_400_000}&to=${bucket + 300_000}`
  );
  assert.equal(quality.status, 200);
  assert.ok(quality.body.raw.points >= 4);

  // Границите на дневните дати са в локално време (Europe/Sofia, UTC+2 през януари):
  // 10.01 22:00 UTC = 11.01 00:00 EET, 11.01 21:59 UTC = 11.01 23:59 EET → само 11.01.
  const dayFrom = Date.UTC(aqiYear, 0, 10, 22, 0, 0);
  const dayTo = Date.UTC(aqiYear, 0, 11, 21, 59, 0);
  const dailySeries = await get(
    `/api/nodes/N25/series?metric=t&res=daily&from=${dayFrom}&to=${dayTo}`
  );
  assert.equal(dailySeries.status, 200);
  assert.equal(dailySeries.body.resolution, 'daily');
  assert.equal(dailySeries.body.points.length, 1);
  const dailyQual = await get(`/api/nodes/N25/quality?from=${dayFrom}&to=${dayTo}`);
  assert.equal(dailyQual.status, 200);
  assert.equal(dailyQual.body.daily.points, 1);

  // --- медиана на мрежата (10, 12, 12, 20 → 12)
  const net = await get(
    `/api/network/series?metric=t&res=raw&from=${bucket - 2_400_000}&to=${bucket}`
  );
  assert.equal(net.status, 200);
  assert.ok(net.body.points.some(([ts, v]) => ts === bucket && v === 12));

  // --- timelapse: тежките флагове (N78 range) изключват станцията навсякъде;
  // мекият флаг pressure на N77 изключва само данните за p (не за t).
  const tl = await get('/api/timelapse?metric=t&hours=1');
  assert.equal(tl.status, 200);
  const tlIds = tl.body.stations.map((s) => s.id);
  assert.ok(tlIds.includes('N77'), 'pressure не бива да изключва станцията от t timelapse');
  assert.ok(tlIds.includes('N79'), 'pressure не бива да изключва станцията от t timelapse');
  assert.ok(!tlIds.includes('N78'), 'тежък флаг (range) изключва станцията от timelapse');
  assert.equal(tl.body.stations.length, 7);
  const lastFrame = tl.body.frames[tl.body.frames.length - 1];
  assert.equal(
    lastFrame.values.filter((v) => v != null).length,
    6,
    'офлайн станцията е null; N77 и N79 участват със стойности'
  );
  // За метрика p: pressure флагът на N77/N79 ги изключва; N78 (range) също.
  const tlp = await get('/api/timelapse?metric=p&hours=1');
  const tlpIds = tlp.body.stations.map((s) => s.id);
  assert.ok(!tlpIds.includes('N77'), 'pressure изключва станцията от p timelapse');
  assert.ok(!tlpIds.includes('N79'), 'pressure изключва станцията от p timelapse');
  assert.ok(!tlpIds.includes('N78'), 'range изключва станцията от p timelapse');
  assert.equal(tlp.body.stations.length, 5);

  // --- демо администрация: аналитика на съмнителните станции (без парола)
  const adm = await get('/api/admin/suspects');
  assert.equal(adm.status, 200);
  assert.equal(adm.body.total, 3); // N77 (pressure), N78 (range+temp_outlier), N79 (pressure)
  assert.equal(adm.body.summary.hard, 1);
  assert.equal(adm.body.summary.soft, 2);
  assert.equal(adm.body.summary.byFlag.pressure, 2);
  assert.equal(adm.body.summary.byFlag.range, 1);
  assert.equal(adm.body.summary.byFlag.temp_outlier, 1);
  const adm77 = adm.body.suspects.find((s) => s.id === 'N77');
  const adm78 = adm.body.suspects.find((s) => s.id === 'N78');
  const adm79 = adm.body.suspects.find((s) => s.id === 'N79');
  assert.equal(adm77.severity, 'soft');
  assert.deepEqual(adm77.affected_metrics, ['p']);
  assert.equal(adm79.severity, 'soft');
  assert.deepEqual(adm79.affected_metrics, ['p']);
  assert.equal(adm78.severity, 'hard');
  assert.equal(adm78.affected_metrics.length, 7);
  // тежките са първи в сортирането
  assert.equal(adm.body.suspects[0].severity, 'hard');

  // --- админ история/детайли/качество/метрики (демо, read-only)
  const hist = await get('/api/admin/suspects/history?hours=24');
  assert.equal(hist.status, 200);
  assert.ok(hist.body.counts.length >= 1);
  assert.equal(hist.body.counts[hist.body.counts.length - 1].total, 3);
  assert.ok(hist.body.events.some((e) => e.nodeId === 'N77' && e.event === 'new'));
  const det = await get('/api/admin/suspects/N79');
  assert.equal(det.status, 200);
  assert.equal(det.body.severity, 'soft');
  assert.deepEqual(det.body.affected_metrics, ['p']);
  assert.ok(det.body.series.length >= 1);
  assert.ok(Array.isArray(det.body.neighbors));
  assert.equal((await get('/api/admin/suspects/NXXX')).status, 404);
  const admQuality = await get('/api/admin/quality?days=30');
  assert.equal(admQuality.status, 200);
  assert.equal(admQuality.body.stations.length, 8);
  const q79 = admQuality.body.stations.find((s) => s.id === 'N79');
  assert.ok(q79.records >= 1);
  assert.ok(q79.backfill === null || typeof q79.backfill === 'object');
  const logs = await get('/api/admin/logs?kind=ingest');
  assert.equal(logs.status, 200);
  assert.ok(Array.isArray(logs.body.lines));
  assert.equal((await get('/api/admin/logs?kind=nope')).status, 400);
  const admAlerts = await get('/api/admin/alerts');
  assert.equal(admAlerts.status, 200);
  assert.ok(admAlerts.body.push.subscriptions >= 0);
  const backups = await get('/api/admin/backups');
  assert.equal(backups.status, 200);
  assert.ok(Array.isArray(backups.body.archives));
  assert.equal(backups.body.backupDir, backupDir);
  assert.equal(backups.body.archives.length, 1);
  assert.equal(backups.body.archives[0].file, 'meterac-2026-01-01.db.zst');
  assert.equal(backups.body.archives[0].sha, 'abc123');
  assert.ok(backups.body.disk.backup);
  assert.ok(backups.body.lastStart.message.startsWith('старт: ~/'));
  assert.ok(!JSON.stringify(backups.body).includes('leakuser'));
  const cron = await get('/api/admin/cron');
  assert.equal(cron.status, 200);
  assert.ok(Array.isArray(cron.body.tasks));
  const apiMetrics = await get('/api/admin/metrics');
  assert.equal(apiMetrics.status, 200);
  assert.ok(apiMetrics.body.totals.requests >= 1);
  assert.ok(Array.isArray(apiMetrics.body.routes));

  // --- статус
  const status = await get('/api/status');
  assert.equal(status.status, 200);
  assert.ok(status.body.backup.lastStart.message.startsWith('старт: ~/'));
  assert.ok(!JSON.stringify(status.body).includes('leakuser'));
  assert.equal(status.body.health.ok, true);
  assert.equal(status.body.backfill.done, 4);
  assert.equal(status.body.backfill.error, 1);
  assert.equal(status.body.backfill.errors[0].node_id, 'N99');
  assert.equal(status.body.cameras.total, 2);
  assert.equal(status.body.cameras.active, 1);
  assert.equal(status.body.archive.nodes, 8);
  assert.equal(status.body.archive.records, 507); // 5×100 backfill + 7 current

  // --- растеж на базата
  const g = status.body.growth;
  assert.equal(g.days, 30);
  assert.equal(g.rowsPerDay.length, 30);
  assert.equal(g.cumulative.length, 30);
  assert.equal(g.totalRecords, 507);
  assert.ok(g.rowsPerDay[g.rowsPerDay.length - 1].rows >= 7);
  assert.equal(g.cumulative[g.cumulative.length - 1].records, 507);
  assert.ok(g.snapshots.length >= 1);
  assert.ok(g.snapshots[g.snapshots.length - 1].dbBytes > 0);
  const status90 = await get('/api/status?days=90');
  assert.equal(status90.status, 200);
  assert.equal(status90.body.growth.days, 90);
  assert.equal(status90.body.growth.rowsPerDay.length, 90);

  // --- SEO/meta: robots, sitemap, favicon, OG placeholder и 404 за asset-и
  const html = await fetch(address + '/').then((r) => r.text());
  assert.ok(html.includes('name="robots" content="index,follow,max-image-preview:large"'));
  assert.ok(html.includes('application/ld+json'));
  assert.ok(html.includes('property="og:image:alt"'));
  assert.ok(html.includes('rel="canonical"'));
  assert.ok(!html.includes('__METERAC_ORIGIN__'));
  const robots = await get('/robots.txt');
  assert.equal(robots.status, 200);
  assert.match(String(robots.body), /Disallow: \/api\//);
  assert.match(String(robots.body), /Sitemap: http:\/\/127\.0\.0\.1:\d+\/sitemap\.xml/);
  const sitemap = await get('/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.match(String(sitemap.body), /<urlset/);
  assert.match(String(sitemap.body), /<loc>http:\/\/127\.0\.0\.1:\d+\/<\/loc>/);
  assert.match(String(sitemap.body), /\/node\/N25<\/loc>/);
  assert.match(String(sitemap.body), /\/map<\/loc>/);
  assert.equal((await get('/assets/does-not-exist.js')).status, 404);
  assert.equal((await get('/favicon.ico')).status, 200);
  const health = await get('/api/health');
  assert.equal(health.headers.get('x-robots-tag'), 'noindex, nofollow');

  // --- path-based routing: сървърно инжектиране на meta за crawler-и
  const raw = async (p) => (await fetch(address + p)).text();
  const nodeHtml = await raw('/node/N25');
  assert.ok(nodeHtml.includes('<title>Troyan (N25) — MeterAC Platform</title>'));
  assert.ok(nodeHtml.includes('property="og:title" content="Troyan (N25) — MeterAC Platform"'));
  assert.ok(nodeHtml.includes('property="og:url" content="http://127.0.0.1:'));
  assert.ok(nodeHtml.includes('/node/N25"'));
  assert.ok(nodeHtml.includes('rel="canonical" href="http://127.0.0.1:'));
  assert.ok(nodeHtml.includes('name="robots" content="index,follow,max-image-preview:large"'));
  assert.ok(!nodeHtml.includes('__METERAC_ORIGIN__'));
  const missingHtml = await raw('/node/N999');
  assert.ok(missingHtml.includes('<title>N999 — MeterAC Platform</title>'));
  const mapHtml = await raw('/map?mode=temp&metric=t');
  assert.ok(mapHtml.includes('<title>Карта — MeterAC Platform</title>'));
  assert.ok(mapHtml.includes('property="og:url" content="http://127.0.0.1:'));
  assert.ok(mapHtml.includes('/map?mode=temp&amp;metric=t"'));
  const adminHtml = await raw('/admin/suspects');
  assert.ok(adminHtml.includes('<title>Администрация — MeterAC Platform</title>'));
  assert.ok(adminHtml.includes('name="robots" content="noindex,nofollow"'));
});
