const nodeId = { name: 'id', in: 'path', required: true, schema: { type: 'string', example: 'N25' } };
const from = {
  name: 'from',
  in: 'query',
  schema: { type: 'integer' },
  description: 'Start, Unix time in ms (default 0/start of period)'
};
const to = {
  name: 'to',
  in: 'query',
  schema: { type: 'integer' },
  description: 'End, Unix time in ms (default now)'
};

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'MeterAC Platform API',
    version: '1.5.0',
    description:
      'JSON access to the local meter.ac archive: stations, time series, data quality, climate records, air quality, network medians, cameras, timelapse, alerts, Web Push and the read-only admin analytics.'
  },
  servers: [{ url: '/' }],
  paths: {
    '/api/health': {
      get: {
        summary: 'System health',
        description:
          'Checks the database, freshness of the last current ingest (up to 15 min, status ok) and free disk space. 200 when ok, 503 on a problem.',
        responses: {
          200: { description: '{ ok: true, time, checks: { database, ingest, disk } }' },
          503: { description: '{ ok: false, time, checks }' }
        }
      }
    },
    '/api/status': {
      get: {
        summary: 'System status',
        description:
          'Health checks, recent ingest runs, backfill progress, cameras, archive stats, active alert rules, last backup status and database growth (rows per day, cumulative records/estimated size, daily size snapshots).',
        parameters: [
          {
            name: 'days',
            in: 'query',
            schema: { type: 'integer', minimum: 7, maximum: 90, default: 30 },
            description: 'Growth window in days (7–90)'
          }
        ],
        responses: {
          200: { description: '{ time, health, ingest, backfill, cameras, archive, alerts, backup, uptimeSec, growth }' }
        }
      }
    },
    '/api/admin/suspects': {
      get: {
        summary: 'Suspicious stations analytics (admin, read-only)',
        description:
          'All active stations with suspect values: severity (hard/soft), quality flags, affected metrics and current values; plus totals by severity and by flag.',
        responses: {
          200: {
            description:
              '{ generatedAt, total, summary: { total, hard, soft, byFlag }, suspects: [{ id, name, quality_flags, severity, affected_metrics, ... }] }'
          }
        }
      }
    },
    '/api/admin/suspects/history': {
      get: {
        summary: 'Suspect history (admin, read-only)',
        description:
          'Counts over time (total/hard/soft), recent suspect transitions (new/changed/recovered), new in last 24h and average recovery time.',
        parameters: [
          { name: 'hours', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 720, default: 24 } }
        ],
        responses: { 200: { description: '{ hours, counts, events, new24h, avgRecoveryMs, recoveries }' } }
      }
    },
    '/api/admin/suspects/{id}': {
      get: {
        summary: 'Suspect station drill-down (admin, read-only)',
        description:
          'Flags, severity, affected metrics, 24h series, last raw readings, suspect events and comparison with up to 6 nearest valid stations.',
        parameters: [nodeId],
        responses: { 200: { description: '{ station, quality_flags, severity, affected_metrics, neighbors, series, recent, events }' }, 404: { description: 'Station not found' } }
      }
    },
    '/api/admin/quality': {
      get: {
        summary: 'Network quality ranking (admin, read-only)',
        description:
          'All stations with uptime30, 30d records/coverage, gap count and longest gap, daily records, current flags and backfill status. Cached for 5 minutes.',
        parameters: [
          { name: 'days', in: 'query', schema: { type: 'integer', minimum: 7, maximum: 90, default: 30 } }
        ],
        responses: { 200: { description: '{ generatedAt, days, from, to, expected, stations }' } }
      }
    },
    '/api/admin/logs': {
      get: {
        summary: 'Log tail (admin, read-only)',
        description: 'Last lines of a service log (home directory paths masked).',
        parameters: [
          { name: 'kind', in: 'query', schema: { type: 'string', enum: ['ingest', 'health', 'alerts', 'push', 'backup', 'snapshot'], default: 'ingest' } }
        ],
        responses: { 200: { description: '{ kind, available, lines, size, mtime }' }, 400: { description: 'Unknown log' } }
      }
    },
    '/api/admin/alerts': {
      get: {
        summary: 'Alert rules and push summary (admin, read-only)',
        description: 'Rules from data/alerts.json with per-station aggregated state (firing counts and stations), recent alert log entries and push subscription stats.',
        responses: { 200: { description: '{ configured, rules, recent, push }' } }
      }
    },
    '/api/admin/backups': {
      get: {
        summary: 'Backups overview (admin, read-only)',
        description: 'Database backup archives with size/mtime/sha, last backup log status, disk space and growth forecast.',
        responses: { 200: { description: '{ backupDir, archives, lastOk, lastStart, lastError, disk, forecast }' } }
      }
    },
    '/api/admin/cron': {
      get: {
        summary: 'Cron tasks (admin, read-only)',
        description: 'User crontab entries with friendly labels and last known run status.',
        responses: { 200: { description: '{ tasks: [{ schedule, label, command, last }] }' } }
      }
    },
    '/api/admin/metrics': {
      get: {
        summary: 'API metrics (admin, read-only)',
        description: 'In-memory API request counters, latency by route, error counts and memory usage since server start.',
        responses: { 200: { description: '{ startedAt, uptimeSec, totals, routes, memory }' } }
      }
    },
    '/api/summary': {
      get: {
        summary: 'Summary',
        description: 'Station count, online, active (data within 1 hour), median temperature, last ingest, total archive records and archive start date.',
        responses: { 200: { description: '{ nodes, online, active, tempMedian, lastRun, records, since }' } }
      }
    },
    '/api/nodes': {
      get: {
        summary: 'All stations',
        description:
          'Metadata + latest values. Fields: active (data within 1 hour), suspect (anomalous current or physically invalid last readings), quality_flags (reasons: range, spatial, temp_outlier, bias — persistent warm temperature bias vs. nearby same-altitude stations, cpm, pmHigh, jump, stuck, pmStuck — stuck/near-zero PM2.5 sensor, rhStuck — stuck near 100% RH sensor, pressure — inconsistent with p_raw/altitude or >8 hPa off neighbouring stations, dew), temp_outlier.',
        responses: { 200: { description: 'Array of stations' } }
      }
    },
    '/api/nodes/{id}': {
      get: {
        summary: 'Station details',
        parameters: [nodeId],
        responses: { 200: { description: 'Station + backfill + daily stats' }, 404: { description: 'Station not found' } }
      }
    },
    '/api/nodes/{id}/series': {
      get: {
        summary: 'Time series for a chart',
        parameters: [
          nodeId,
          {
            name: 'metric',
            in: 'query',
            schema: { type: 'string', enum: ['t', 'dew', 'p', 'p_raw', 'rh', 'pm25', 'cpm'], default: 't' },
            description: 'Metric (p = sea-level pressure)'
          },
          {
            name: 'res',
            in: 'query',
            schema: { type: 'string', enum: ['raw', 'daily'], default: 'raw' },
            description: 'Resolution: raw 5-min or daily aggregates'
          },
          from,
          to
        ],
        responses: { 200: { description: 'points: [[unix_ms, value], ...] (downsampled to ~1600 points)' }, 400: { description: 'Unknown metric' } }
      }
    },
    '/api/nodes/{id}/quality': {
      get: {
        summary: 'Data quality',
        description: 'Coverage versus expected points, number of gaps (> 20 min) and longest gap.',
        parameters: [nodeId, from, to],
        responses: { 200: { description: 'JSON object with raw, daily and gaps' } }
      }
    },
    '/api/nodes/{id}/climate': {
      get: {
        summary: 'Climate normals and records',
        description:
          'Monthly normals (temperature, humidity, PM2.5), today vs. the normal for the date (±5 days, previous years), records for the calendar date and all-time temperature extremes from raw readings.',
        parameters: [nodeId],
        responses: {
          200: { description: '{ nodeId, today, allTime, monthly, years }' },
          404: { description: 'Station not found' }
        }
      }
    },
    '/api/nodes/{id}/aqi': {
      get: {
        summary: 'PM2.5 air quality calendar for a year',
        description:
          'Daily mean PM2.5 with European AQI level per day, yearly mean, maximum and days above the WHO 24-hour guideline (15 µg/m³).',
        parameters: [
          nodeId,
          {
            name: 'year',
            in: 'query',
            schema: { type: 'integer', minimum: 2018, maximum: 2100 },
            description: 'Calendar year (default: latest with data; clamped to available years)'
          }
        ],
        responses: {
          200: { description: '{ nodeId, year, days, stats, availableYears }' },
          404: { description: 'Station not found' }
        }
      }
    },
    '/api/network/series': {
      get: {
        summary: 'Network median time series',
        description:
          'Median across stations, excluding stations with hard anomaly flags (range, spatial, temp_outlier, bias, cpm, pmHigh) and stations whose soft flags affect the selected metric (pressure→p, dew→dew, stuck→t/rh/dew, pmStuck→pm25, rhStuck→rh/dew, jump→t/p), per 5-minute bucket (raw) or per day (daily). Raw requests are limited to 62 days; use res=daily for longer periods.',
        parameters: [
          {
            name: 'metric',
            in: 'query',
            schema: { type: 'string', enum: ['t', 'dew', 'p', 'p_raw', 'rh', 'pm25', 'cpm'], default: 't' },
            description: 'Metric (p = sea-level pressure)'
          },
          {
            name: 'res',
            in: 'query',
            schema: { type: 'string', enum: ['raw', 'daily'], default: 'raw' },
            description: 'Resolution: raw 5-minute or daily aggregates'
          },
          { ...from, description: 'Start, Unix time in ms (default: 7 days back raw / 365 days back daily)' },
          to
        ],
        responses: {
          200: { description: '{ nodeId: "network", metric, resolution, points: [[unix_ms, value], ...] }' },
          400: { description: 'Unknown metric or raw range too long' }
        }
      }
    },
    '/api/cameras': {
      get: { summary: 'Active cameras', description: 'Only cameras active in the last 14 days, sorted by station name.', responses: { 200: { description: 'Array of cameras with video_url and snap_url' } } }
    },
    '/api/push/key': {
      get: {
        summary: 'Web Push VAPID public key',
        description: 'Public VAPID key for PushManager.subscribe (applicationServerKey).',
        responses: { 200: { description: '{ publicKey }' } }
      }
    },
    '/api/push/subscribe': {
      post: {
        summary: 'Register or update a Web Push subscription',
        description:
          'Body: { endpoint, keys: { p256dh, auth }, lang: "bg"|"en", stations: ["N25", ...] }. The server returns the same fixed alerts as the in-app bell (offline, suspicious data, PM2.5 ≥ 50) for the watched stations while the app is closed.',
        responses: {
          200: { description: '{ ok: true }' },
          400: { description: 'Invalid subscription' }
        }
      }
    },
    '/api/push/unsubscribe': {
      post: {
        summary: 'Remove a Web Push subscription',
        description: 'Body: { endpoint }.',
        responses: { 200: { description: '{ ok: true }' }, 400: { description: 'Missing endpoint' } }
      }
    },
    '/api/timelapse': {
      get: {
        summary: 'Timelapse (5-minute frames)',
        description:
          'Compact 5-minute frames for the selected metric over a window ending at `to` (default: now). Includes stations with coordinates except those with hard anomaly flags (range, spatial, temp_outlier, bias, cpm, pmHigh) and those whose soft flags affect the selected metric (pressure→p, dew→dew, stuck→t/rh/dew, pmStuck→pm25, rhStuck→rh/dew, jump→t/p); values are also filtered by physical limits per metric. The UI uses 24h/48h/168h windows and an optional end date.',
        parameters: [
          {
            name: 'metric',
            in: 'query',
            schema: { type: 'string', enum: ['t', 'dew', 'p', 'p_raw', 'rh', 'pm25', 'cpm'], default: 't' },
            description: 'Metric'
          },
          {
            name: 'hours',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 720, default: 24 },
            description: 'Window length in hours (1–720; the UI uses 24, 48 or 168)'
          },
          {
            name: 'to',
            in: 'query',
            schema: { type: 'integer' },
            description: 'End of the window, Unix time in ms (default: now; future values are clamped to now)'
          }
        ],
        responses: { 200: { description: '{ from, to, step, stations, frames }' }, 400: { description: 'Unknown metric' } }
      }
    }
  }
};

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export function renderDocs(spec) {
  const sections = Object.entries(spec.paths)
    .map(([path, ops]) =>
      Object.entries(ops)
        .map(([method, op]) => {
          const params = (op.parameters ?? [])
            .map(
              (p) =>
                `<li><code>${esc(p.name)}</code> <span class="dim">(${esc(p.in)})</span>${p.description ? ' — ' + esc(p.description) : ''}${p.schema?.enum ? `<br/><span class="dim">values: ${p.schema.enum.map(esc).join(', ')}</span>` : ''}</li>`
            )
            .join('');
          return `
        <section class="ep">
          <div class="head"><span class="method">${method.toUpperCase()}</span><code class="path">${esc(path)}</code></div>
          <p>${esc(op.summary ?? '')}${op.description ? ' — ' + esc(op.description) : ''}</p>
          ${params ? `<ul>${params}</ul>` : ''}
        </section>`;
        })
        .join('')
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>MeterAC API</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0B0D12; color: #fff; font-family: Inter, system-ui, "Segoe UI", sans-serif; }
  header { border-bottom: 1px solid #252B38; padding: 16px 20px; display: flex; align-items: center; gap: 12px; }
  .logo { width: 32px; height: 32px; border-radius: 8px; display: grid; place-items: center; font-weight: 900;
          background: linear-gradient(135deg, #D946EF, #8B5CF6); }
  h1 { font-size: 16px; margin: 0; }
  main { max-width: 860px; margin: 0 auto; padding: 20px; }
  a { color: #D946EF; }
  .ep { background: #141821; border: 1px solid #252B38; border-radius: 14px; padding: 14px 16px; margin: 12px 0; }
  .head { display: flex; align-items: center; gap: 10px; }
  .method { background: rgba(217,70,239,.15); color: #D946EF; font-weight: 700; font-size: 11px; padding: 3px 8px; border-radius: 999px; }
  .path { font-size: 14px; color: #fff; }
  p { color: #8A93A3; font-size: 13px; margin: 8px 0 0; }
  ul { margin: 8px 0 0; padding-left: 18px; color: #8A93A3; font-size: 12px; }
  li { margin: 3px 0; }
  code { font-family: ui-monospace, monospace; color: #C084FC; }
  .dim { color: #6B7280; }
</style>
</head>
<body>
<header>
  <div class="logo">M</div>
  <h1>MeterAC <span style="color:#D946EF">API</span> <span class="dim" style="font-weight:400;font-size:12px">v${esc(spec.info.version)}</span></h1>
</header>
<main>
  <p>${esc(spec.info.description)}</p>
  <p>Full specification: <a href="/api/openapi.json">/api/openapi.json</a></p>
  ${sections}
</main>
</body>
</html>`;
}
