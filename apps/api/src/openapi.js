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
    version: '1.2.0',
    description:
      'JSON access to the local meter.ac archive: stations, time series, data quality, cameras and timelapse.'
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
    '/api/summary': {
      get: {
        summary: 'Summary',
        description: 'Station count, online, active (data within 1 hour), median temperature and last ingest.',
        responses: { 200: { description: '{ nodes, online, active, tempMedian, lastRun }' } }
      }
    },
    '/api/nodes': {
      get: {
        summary: 'All stations',
        description:
          'Metadata + latest values. Fields: active (data within 1 hour), suspect (invalid/anomalous), quality_flags (reasons), temp_outlier.',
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
            schema: { type: 'string', enum: ['t', 'dew', 'p', 'p_raw', 'rh', 'pm25', 'pm10', 'cpm'], default: 't' },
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
    '/api/cameras': {
      get: { summary: 'Active cameras', description: 'Only cameras active in the last 14 days, sorted by station name.', responses: { 200: { description: 'Array of cameras with video_url and snap_url' } } }
    },
    '/api/timelapse': {
      get: {
        summary: 'Timelapse (last N hours)',
        description:
          'Compact 5-minute frames for the selected metric. Includes only stations with coordinates and without suspect values; values are filtered by physical limits.',
        parameters: [
          {
            name: 'metric',
            in: 'query',
            schema: { type: 'string', enum: ['t', 'dew', 'p', 'p_raw', 'rh', 'pm25', 'pm10', 'cpm'], default: 't' },
            description: 'Metric'
          },
          {
            name: 'hours',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 720, default: 24 },
            description: 'How many hours back (1–720; the UI uses 24)'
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
