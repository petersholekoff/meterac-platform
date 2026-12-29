import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const BASE = 'https://meter.ac';
const UA = 'MeterACPlatform/0.1 (local data archive; +https://meter.ac)';

async function getText(url, timeoutMs = 60_000) {
  const res = await fetch(url, {
    headers: { 'user-agent': UA },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

function decodeHtml(html) {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\u00a0/g, ' ')
    .trim();
}

export function parseNum(s) {
  if (s == null) return null;
  const m = /[-+]?\d+(?:[.,]\d+)?/.exec(String(s));
  if (!m) return null;
  const v = Number(m[0].replace(',', '.'));
  return Number.isFinite(v) ? v : null;
}

const NODE_LINK = /\/gs\/nodes\/(N\d+)\/gauge\.html">([^<]+)</;
const TD = /<td[^>]*>([\s\S]*?)<\/td>/g;
const TR = /<tr[^>]*>/i;

export function parseCurrent(html) {
  const body = html.slice(Math.max(0, html.indexOf('<tbody>')));
  const nodes = [];
  for (const row of body.split(TR)) {
    const m = NODE_LINK.exec(row);
    if (!m) continue;
    const cells = [...row.matchAll(TD)].map((x) => decodeHtml(x[1]));
    const text = (i) => cells[i] ?? '';
    const num = (i) => parseNum(text(i));
    const status = text(1);
    nodes.push({
      id: m[1],
      name: m[2],
      online: status.startsWith('✔'),
      statusText: status,
      altitude: num(4),
      t: num(5),
      dew: num(9),
      pRaw: num(11),
      pSea: num(13),
      rh: num(15),
      pm25: num(17),
      cpm: num(19),
      uptime30: num(21)
    });
  }
  return nodes;
}

export function parseMetadataCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const map = new Map();
  for (const line of lines.slice(1)) {
    const p = line.split(',');
    if (p.length < 5) continue;
    const location = p[1] || null;
    // Тестовите станции (напр. test_indoors) са в nodes.csv, но не са част от
    // текущата мрежа на meter.ac — не ги вкарваме в платформата.
    if (location && /^test[_-]/i.test(location)) continue;
    map.set(p[0], {
      location,
      altitude: parseNum(p[2]),
      lat: parseNum(p[3]),
      lon: parseNum(p[4]),
      sensors: {
        gaugeInfo: p[7] || null,
        temperature: p[8] || null,
        pressure: p[9] || null,
        humidity: p[10] || null,
        pm: p[11] || null,
        gamma: p[12] || null,
        reportingFrequency: parseNum(p[13])
      }
    });
  }
  return map;
}

export function parseDaily(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p.length < 3) continue;
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(p[0]);
    if (!m) continue;
    rows.push({
      date: `${m[3]}-${m[2]}-${m[1]}`,
      t: parseNum(p[1]),
      p: parseNum(p[2]),
      rh: parseNum(p[3]),
      pm25: parseNum(p[4]),
      pm10: parseNum(p[5]),
      cpm: parseNum(p[6])
    });
  }
  return rows;
}

export function parseGauge(text) {
  const p = text.trim().split(',');
  const ts = Number.parseInt(p[0], 10);
  if (!Number.isFinite(ts)) return null;
  return {
    ts: ts * 1000,
    t: parseNum(p[1]),
    dew: parseNum(p[2]),
    pRaw: parseNum(p[3]),
    pSea: parseNum(p[4]),
    rh: parseNum(p[5]),
    pm25: parseNum(p[6]),
    pm10: parseNum(p[7]),
    cpm: parseNum(p[8])
  };
}

export const fetchCurrent = () =>
  getText(`${BASE}/gs/nodes/html/current.html`).then(parseCurrent);
export const fetchMetadata = () =>
  getText(`${BASE}/gs/metadata/nodes.csv`).then(parseMetadataCsv);
export const fetchDaily = (id) =>
  getText(`${BASE}/gs/nodes/${id}/daily.txt`).then(parseDaily);
export const fetchGauge = (id) =>
  getText(`${BASE}/gs/nodes/${id}/gauge.txt`, 30_000).then(parseGauge);

async function headFile(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'HEAD',
        headers: { 'user-agent': UA },
        signal: AbortSignal.timeout(20_000)
      });
      if (res.status === 404) return { ok: false, bytes: 0, modified: null };
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return {
        ok: true,
        bytes: Number(res.headers.get('content-length')) || 0,
        modified: res.headers.get('last-modified')
          ? Date.parse(res.headers.get('last-modified'))
          : null
      };
    } catch (e) {
      if (attempt === 1) throw e;
    }
  }
}

export async function fetchCameraInfo(id) {
  const [video, snap] = await Promise.all([
    headFile(`${BASE}/gs/nodes/${id}/snap-video-last-1d.mp4`).catch(() => ({ ok: false, bytes: 0, modified: null })),
    headFile(`${BASE}/gs/nodes/${id}/snap.jpg`).catch(() => ({ ok: false, bytes: 0, modified: null }))
  ]);
  return { video, snap };
}

export async function downloadRaw(id, destFile, onProgress = () => {}) {
  const res = await fetch(`${BASE}/gs/nodes/${id}/data.raw.php`, {
    headers: { 'user-agent': UA }
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${id}`);

  fs.mkdirSync(path.dirname(destFile), { recursive: true });
  const tmp = `${destFile}.tmp`;
  let bytes = 0;
  let lastReport = 0;
  const input = Readable.fromWeb(res.body);
  input.on('data', (chunk) => {
    bytes += chunk.length;
    if (bytes - lastReport >= 10 * 1024 * 1024) {
      lastReport = bytes;
      onProgress(bytes);
    }
  });
  await pipeline(input, fs.createWriteStream(tmp));
  fs.renameSync(tmp, destFile);
  onProgress(bytes);
  return bytes;
}

// meter.ac събира данни от 2018 г.; по-старите/невалидни Unix времена (напр. 12 s) се пропускат.
export const MIN_RAW_TS_S = Date.UTC(2015, 0, 1) / 1000;

export async function parseRawFile(file, onRow) {
  const rl = readline.createInterface({
    input: fs.createReadStream(file),
    crlfDelay: Infinity
  });
  let count = 0;
  const maxTs = Math.floor(Date.now() / 1000) + 86400;
  for await (const line of rl) {
    if (!line || line.startsWith('Signal')) continue;
    const p = line.split(',');
    if (p.length < 8) continue;
    const ts = Number.parseInt(p[7], 10);
    if (!Number.isFinite(ts) || ts < MIN_RAW_TS_S || ts > maxTs) continue;
    const cpm = parseNum(p[6]);
    onRow({
      ts: ts * 1000,
      pm25: parseNum(p[1]),
      pm10: parseNum(p[2]),
      pRaw: parseNum(p[3]),
      t: parseNum(p[4]),
      rh: parseNum(p[5]),
      cpm: cpm == null ? null : round1(cpm / 5)
    });
    count++;
  }
  return count;
}

export function isPlausibleReading({ t, dew, rh, pRaw, pSea, pm25, pm10, cpm }) {
  const ok = (v, min, max) => v == null || (Number.isFinite(v) && v >= min && v <= max);
  return (
    ok(t, -45, 60) &&
    ok(dew, -60, 60) &&
    ok(rh, 1, 100) &&
    ok(pRaw, 450, 1100) &&
    ok(pSea, 900, 1100) &&
    ok(pm25, 0, 2000) &&
    ok(pm10, 0, 2000) &&
    ok(cpm, 0, 5000)
  );
}

export function round1(v) {
  return Math.round(v * 10) / 10;
}

export function dewPoint(t, rh) {
  if (t == null || rh == null || rh <= 0) return null;
  const d = 234.5;
  const b = t < 0 ? 17.966 : 17.368;
  const c = t < 0 ? 247.15 : 238.88;
  const gm = Math.log(rh * 0.01 * Math.exp((b - t / d) * (t / (c + t))));
  const v = (c * gm) / (b - gm);
  return Number.isFinite(v) ? round1(v) : null;
}

export function seaPressure(pRaw, altitude, t) {
  if (pRaw == null || altitude == null || t == null) return null;
  const v = pRaw * Math.pow(1 - (0.0065 * altitude) / (t + 0.0065 * altitude + 273.15), -5.257);
  return Number.isFinite(v) ? round1(v) : null;
}
