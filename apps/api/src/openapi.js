const nodeId = { name: 'id', in: 'path', required: true, schema: { type: 'string', example: 'N25' } };
const from = {
  name: 'from',
  in: 'query',
  schema: { type: 'integer' },
  description: 'Начало, Unix време в ms (по подразбиране 0/началото на периода)'
};
const to = {
  name: 'to',
  in: 'query',
  schema: { type: 'integer' },
  description: 'Край, Unix време в ms (по подразбиране сега)'
};

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'MeterAC Platform API',
    version: '1.2.0',
    description:
      'JSON достъп до локалния архив на meter.ac: станции, времеви редове, качество на данните, камери и таймлапс.'
  },
  servers: [{ url: 'https://meterac.example' }, { url: 'http://127.0.0.1:8787' }],
  paths: {
    '/api/health': {
      get: {
        summary: 'Здраве на системата',
        description:
          'Проверява базата, свежестта на последния current ingest (до 15 мин, статус ok) и свободното място на диска. 200 при ok, 503 при проблем.',
        responses: {
          200: { description: '{ ok: true, time, checks: { database, ingest, disk } }' },
          503: { description: '{ ok: false, time, checks }' }
        }
      }
    },
    '/api/summary': {
      get: {
        summary: 'Обобщение',
        description: 'Брой станции, онлайн, активни (данни до 1 час), медиана на температурата и последен ingest.',
        responses: { 200: { description: '{ nodes, online, active, tempMedian, lastRun }' } }
      }
    },
    '/api/nodes': {
      get: {
        summary: 'Всички станции',
        description:
          'Метаданни + последни стойности. Полета: active (данни до 1 час), suspect (невалидни/аномални), quality_flags (причини), temp_outlier.',
        responses: { 200: { description: 'Масив от станции' } }
      }
    },
    '/api/nodes/{id}': {
      get: {
        summary: 'Детайл за станция',
        parameters: [nodeId],
        responses: { 200: { description: 'Станция + backfill + дневна статистика' }, 404: { description: 'Няма такава станция' } }
      }
    },
    '/api/nodes/{id}/series': {
      get: {
        summary: 'Времеви ред за графика',
        parameters: [
          nodeId,
          {
            name: 'metric',
            in: 'query',
            schema: { type: 'string', enum: ['t', 'dew', 'p', 'p_raw', 'rh', 'pm25', 'pm10', 'cpm'], default: 't' },
            description: 'Метрика (p = морско налягане)'
          },
          {
            name: 'res',
            in: 'query',
            schema: { type: 'string', enum: ['raw', 'daily'], default: 'raw' },
            description: 'Резолюция: сурови 5-мин. или дневни агрегати'
          },
          from,
          to
        ],
        responses: { 200: { description: 'points: [[unix_ms, стойност], ...] (downsample-нати до ~1600 точки)' }, 400: { description: 'Непозната метрика' } }
      }
    },
    '/api/nodes/{id}/quality': {
      get: {
        summary: 'Качество на данните',
        description: 'Покритие спрямо очаквани точки, брой дупки (> 20 мин) и най-дълга дупка.',
        parameters: [nodeId, from, to],
        responses: { 200: { description: 'JSON обект с raw, daily и gaps' } }
      }
    },
    '/api/cameras': {
      get: { summary: 'Активни камери', description: 'Само камери с активност в последните 14 дни, подредени по име на станцията.', responses: { 200: { description: 'Масив от камери с video_url и snap_url' } } }
    },
    '/api/timelapse': {
      get: {
        summary: 'Таймлапс (последни N часа)',
        description:
          'Компактни кадри на 5 мин за избрана метрика. Включва само станции с координати и без съмнителни стойности; стойностите се филтрират по физични граници.',
        parameters: [
          {
            name: 'metric',
            in: 'query',
            schema: { type: 'string', enum: ['t', 'dew', 'p', 'p_raw', 'rh', 'pm25', 'pm10', 'cpm'], default: 't' },
            description: 'Метрика'
          },
          {
            name: 'hours',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 720, default: 24 },
            description: 'Колко часа назад (1–720; интерфейсът използва 24)'
          }
        ],
        responses: { 200: { description: '{ from, to, step, stations, frames }' }, 400: { description: 'Непозната метрика' } }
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
                `<li><code>${esc(p.name)}</code> <span class="dim">(${esc(p.in)})</span>${p.description ? ' — ' + esc(p.description) : ''}${p.schema?.enum ? `<br/><span class="dim">стойности: ${p.schema.enum.map(esc).join(', ')}</span>` : ''}</li>`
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
<html lang="bg">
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
  <p>Пълна спецификация: <a href="/api/openapi.json">/api/openapi.json</a></p>
  ${sections}
</main>
</body>
</html>`;
}
