import type { ApiNode } from './types';

export interface FieldPoint {
  lat: number;
  lon: number;
  v: number;
}

export interface FieldDef {
  key: string;
  unit: string;
  min: number;
  max: number;
  stops: { v: number; c: [number, number, number] }[];
  /** Ако е зададено: дискретни цветови стъпки с тази ширина вместо плавен градиент. */
  step?: number;
  /** Подписи в легендата (по подразбиране се изчисляват от stops). */
  ticks?: number[];
}

type Rgb = [number, number, number];

function lerpRgb(a: Rgb, b: Rgb, k: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k)
  ];
}

// Плавна палитра през синьо → циан → зелено → жълто → оранжево → червено,
// нарязана на дискретни нюанси на стъпка step.
const NUANCE_ANCHORS: { t: number; c: Rgb }[] = [
  { t: 0, c: [37, 99, 235] },
  { t: 0.2, c: [34, 211, 238] },
  { t: 0.4, c: [52, 211, 153] },
  { t: 0.6, c: [250, 204, 21] },
  { t: 0.8, c: [251, 146, 60] },
  { t: 1, c: [220, 38, 38] }
];
function nuanceStops(
  min: number,
  max: number,
  step: number,
  anchors: { t: number; c: Rgb }[] = NUANCE_ANCHORS
) {
  const count = Math.round((max - min) / step);
  return Array.from({ length: count }, (_, i) => {
    const t = count > 1 ? i / (count - 1) : 0;
    let a = anchors[0];
    let b = anchors[anchors.length - 1];
    for (let j = 0; j < anchors.length - 1; j++) {
      if (t >= anchors[j].t && t <= anchors[j + 1].t) {
        a = anchors[j];
        b = anchors[j + 1];
        break;
      }
    }
    const k = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
    return { v: min + i * step, c: lerpRgb(a.c, b.c, k) };
  });
}
// 80 нюанса за налягане (990–1030 hPa, по 0.5 hPa / 0.5 mbar).
const PRESSURE_STOPS = nuanceStops(990, 1030, 0.5);
// 110 нюанса за температура (-15…40 °C, по 0.5 °C).
const TEMP_STOPS = nuanceStops(-15, 40, 0.5);
// 200 нюанса за влажност (0–100 %, по 0.5 %) — сухо (амбър) → влажно (синьо).
const RH_STOPS = nuanceStops(0, 100, 0.5, [
  { t: 0, c: [217, 119, 6] },
  { t: 0.3, c: [250, 204, 21] },
  { t: 0.5, c: [163, 230, 53] },
  { t: 0.7, c: [52, 211, 153] },
  { t: 0.85, c: [34, 211, 238] },
  { t: 1, c: [59, 130, 246] }
]);

// Точни граници на България (от bg-oblasti.geojson).
export const BULGARIA_BOUNDS: [[number, number], [number, number]] = [
  [41.23, 22.35],
  [44.21, 28.61]
];

export const FIELD_DEFS: FieldDef[] = [
  {
    key: 't',
    unit: '°C',
    min: -15,
    max: 40,
    step: 0.5,
    stops: TEMP_STOPS,
    ticks: [-15, -1.25, 12.5, 26.25, 40]
  },
  {
    key: 'rh',
    unit: '%',
    min: 0,
    max: 100,
    step: 0.5,
    stops: RH_STOPS,
    ticks: [0, 25, 50, 75, 100]
  },
  {
    key: 'p',
    unit: 'hPa',
    min: 990,
    max: 1030,
    step: 0.5,
    stops: PRESSURE_STOPS,
    ticks: [990, 1000, 1010, 1020, 1030]
  },
  {
    key: 'pm25',
    unit: 'µg/m³',
    min: 0,
    max: 150,
    stops: [
      { v: 0, c: [52, 211, 153] },
      { v: 10, c: [163, 230, 53] },
      { v: 20, c: [250, 204, 21] },
      { v: 25, c: [251, 146, 60] },
      { v: 50, c: [248, 113, 113] },
      { v: 75, c: [192, 132, 252] },
      { v: 150, c: [220, 38, 38] }
    ]
  },
  {
    key: 'cpm',
    unit: 'CPM',
    min: 0,
    max: 60,
    stops: [
      { v: 0, c: [52, 211, 153] },
      { v: 15, c: [163, 230, 53] },
      { v: 25, c: [250, 204, 21] },
      { v: 35, c: [251, 146, 60] },
      { v: 45, c: [248, 113, 113] },
      { v: 60, c: [220, 38, 38] }
    ]
  }
];

export const fieldDef = (key: string): FieldDef =>
  FIELD_DEFS.find((d) => d.key === key) ?? FIELD_DEFS[0];

export function fieldRgb(def: FieldDef, value: number): [number, number, number] {
  const v = Math.max(def.min, Math.min(def.max, value));
  if (def.step && def.step > 0) {
    const idx = Math.min(
      def.stops.length - 1,
      Math.max(0, Math.floor((v - def.min) / def.step))
    );
    return def.stops[idx].c;
  }
  const stops = def.stops;
  let i = 0;
  while (i < stops.length - 2 && v > stops[i + 1].v) i++;
  const a = stops[i];
  const b = stops[i + 1];
  const k = Math.max(0, Math.min(1, (v - a.v) / (b.v - a.v)));
  return [
    Math.round(a.c[0] + (b.c[0] - a.c[0]) * k),
    Math.round(a.c[1] + (b.c[1] - a.c[1]) * k),
    Math.round(a.c[2] + (b.c[2] - a.c[2]) * k)
  ];
}

export function fieldGradientCss(def: FieldDef): string {
  if (def.step && def.step > 0) {
    const n = def.stops.length;
    const parts = def.stops.map((s, i) => {
      const from = ((i / n) * 100).toFixed(2);
      const to = (((i + 1) / n) * 100).toFixed(2);
      return `rgb(${s.c.join(',')}) ${from}% ${to}%`;
    });
    return `linear-gradient(to right, ${parts.join(', ')})`;
  }
  const steps = Array.from({ length: 11 }, (_, i) => {
    const [r, g, b] = fieldRgb(def, def.min + ((def.max - def.min) * i) / 10);
    return `rgb(${r},${g},${b})`;
  });
  return `linear-gradient(to right, ${steps.join(', ')})`;
}

// Областни градове - там показваме стойност върху картата.
export const CITIES: { name: string; lat: number; lon: number }[] = [
  { name: 'София', lat: 42.6977, lon: 23.3219 },
  { name: 'Пловдив', lat: 42.1354, lon: 24.7453 },
  { name: 'Варна', lat: 43.2141, lon: 27.9147 },
  { name: 'Бургас', lat: 42.5048, lon: 27.4626 },
  { name: 'Русе', lat: 43.8487, lon: 25.9563 },
  { name: 'Стара Загора', lat: 42.4258, lon: 25.6345 },
  { name: 'Плевен', lat: 43.417, lon: 24.6067 },
  { name: 'Добрич', lat: 43.5726, lon: 27.8273 },
  { name: 'Сливен', lat: 42.6817, lon: 26.3229 },
  { name: 'Шумен', lat: 43.2712, lon: 26.9361 },
  { name: 'Перник', lat: 42.6053, lon: 23.0378 },
  { name: 'Хасково', lat: 41.9344, lon: 25.5554 },
  { name: 'Ямбол', lat: 42.4842, lon: 26.5035 },
  { name: 'Пазарджик', lat: 42.1925, lon: 24.3336 },
  { name: 'Благоевград', lat: 42.0209, lon: 23.0943 },
  { name: 'Велико Търново', lat: 43.0757, lon: 25.6172 },
  { name: 'Враца', lat: 43.2102, lon: 23.5529 },
  { name: 'Габрово', lat: 42.8742, lon: 25.3187 },
  { name: 'Видин', lat: 43.9961, lon: 22.8671 },
  { name: 'Монтана', lat: 43.4085, lon: 23.2257 },
  { name: 'Ловеч', lat: 43.1367, lon: 24.7142 },
  { name: 'Силистра', lat: 44.117, lon: 27.2606 },
  { name: 'Търговище', lat: 43.2467, lon: 26.5728 },
  { name: 'Разград', lat: 43.5333, lon: 26.5167 },
  { name: 'Смолян', lat: 41.5744, lon: 24.712 },
  { name: 'Кърджали', lat: 41.6333, lon: 25.3667 },
  { name: 'Кюстендил', lat: 42.2833, lon: 22.6833 }
];

export function metricValue(n: ApiNode, key: string): number | null {
  switch (key) {
    case 't':
      return n.t;
    case 'rh':
      return n.rh;
    case 'p':
      return n.p_sea;
    case 'pm25':
      return n.pm25;
    case 'cpm':
      return n.cpm;
    default:
      return null;
  }
}

// Тежки (аномални) флагове: станцията се крие от всички карти.
const HARD_FLAGS = new Set(['range', 'spatial', 'temp_outlier', 'bias', 'cpm', 'pmHigh']);
// Меки флагове: изключват само данните за съответната метрика, не цялата станция.
// (същите правила като в API-то за таймлапс и мрежова медиана)
const SOFT_METRIC_FLAGS: Record<string, string[]> = {
  pressure: ['p'],
  dew: ['dew'],
  stuck: ['t', 'rh', 'dew'],
  pmStuck: ['pm25'],
  rhStuck: ['rh', 'dew'],
  jump: ['t', 'p']
};

/** Има ли станцията тежък флаг → не се показва на никоя карта. */
export function hasHardSuspect(n: ApiNode): boolean {
  const flags = n.quality_flags ?? [];
  if (flags.some((f) => HARD_FLAGS.has(f))) return true;
  return n.suspect === 1 && flags.length === 0;
}

/** Изключени ли са данните на станцията за конкретна метрика. */
export function isMetricExcluded(n: ApiNode, key: string): boolean {
  if (hasHardSuspect(n)) return true;
  return (n.quality_flags ?? []).some((f) => (SOFT_METRIC_FLAGS[f] ?? []).includes(key));
}

/**
 * Станция, която може да участва в картата „Поле“ (и таймлапса):
 * активна (до 1 час), с координати и стойност за метриката, без тежки флагове
 * и без мек флаг, който засяга точно тази метрика.
 */
export function usableForField(n: ApiNode, key: string): boolean {
  return (
    n.active === 1 &&
    n.lat != null &&
    n.lon != null &&
    metricValue(n, key) != null &&
    !isMetricExcluded(n, key)
  );
}

export interface FieldImage {
  url: string;
  bounds: [[number, number], [number, number]];
  cities: (FieldPoint & { name: string })[];
}

export function formatFieldValue(def: FieldDef, v: number): string {
  switch (def.key) {
    case 't':
      return `${Math.round(v)}°`;
    case 'rh':
      return `${Math.round(v)}%`;
    default:
      return `${Math.round(v)}`;
  }
}

const GRID_MIN_WEIGHT_RATIO = 0.01; // пазим станции с тегло ≥ 1% от максималното
const GRID_MAX_K = 32;

export interface FieldGrid {
  W: number;
  H: number;
  bounds: [[number, number], [number, number]];
  stations: { lat: number; lon: number }[];
  offsets: Uint32Array;
  indices: Uint16Array;
  weights: Float32Array;
  mask: HTMLCanvasElement | null;
}

const mercYOf = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const invMercYOf = (y: number) =>
  (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * (180 / Math.PI);

/**
 * Предварително изчислява IDW теглата за всяка пикселна клетка на полето.
 * Теглата зависят само от позициите на станциите и обхвата, не от стойностите —
 * затова един grid се преизползва за всички кадри на таймлапса (много по-бързо).
 */
export function buildFieldGrid(
  stationsIn: { lat: number; lon: number }[],
  bounds: [[number, number], [number, number]],
  outline?: GeoJSON.Polygon | GeoJSON.MultiPolygon | null,
  maxWidth = 480
): FieldGrid | null {
  const stations = stationsIn.map((s) => ({ lat: s.lat, lon: s.lon }));
  if (stations.length < 3) return null;

  const [[minLat, minLon], [maxLat, maxLon]] = bounds;
  const latSpan = maxLat - minLat;
  const lonSpan = maxLon - minLon;
  if (!(latSpan > 0 && lonSpan > 0)) return null;

  const cosLat = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const aspect = (lonSpan * cosLat) / latSpan;
  let W = maxWidth;
  let H = Math.max(120, Math.round(W / aspect));
  const MAX_PIXELS = 260_000;
  if (W * H > MAX_PIXELS) {
    const k = Math.sqrt(MAX_PIXELS / (W * H));
    W = Math.round(W * k);
    H = Math.round(H * k);
  }

  const n = stations.length;
  const sLat = new Float64Array(n);
  const sLon = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    sLat[i] = stations[i].lat;
    sLon[i] = stations[i].lon;
  }

  const npix = W * H;
  const offsets = new Uint32Array(npix + 1);
  const idxList: number[] = [];
  const wList: number[] = [];
  const tmpW = new Float64Array(n);
  const selIdx = new Int32Array(n);
  const selW = new Float64Array(n);
  const yTop = mercYOf(maxLat);
  const yBottom = mercYOf(minLat);

  for (let y = 0; y < H; y++) {
    // Редовете на изображението следват Mercator, както ги показва Leaflet.
    const lat = invMercYOf(yTop - (y / (H - 1)) * (yTop - yBottom));
    for (let x = 0; x < W; x++) {
      const lon = minLon + (x / (W - 1)) * lonSpan;
      let maxW = 0;
      for (let i = 0; i < n; i++) {
        const dx = (sLon[i] - lon) * cosLat;
        const dy = sLat[i] - lat;
        const w = 1 / (dx * dx + dy * dy + 1e-4);
        tmpW[i] = w;
        if (w > maxW) maxW = w;
      }
      const cutoff = maxW * GRID_MIN_WEIGHT_RATIO;
      let cnt = 0;
      for (let i = 0; i < n; i++) {
        if (tmpW[i] >= cutoff) {
          selIdx[cnt] = i;
          selW[cnt] = tmpW[i];
          cnt++;
        }
      }
      // Ако са над K — оставяме K-те с най-голямо тегло.
      if (cnt > GRID_MAX_K) {
        for (let a = 0; a < GRID_MAX_K; a++) {
          let best = a;
          for (let b = a + 1; b < cnt; b++) if (selW[b] > selW[best]) best = b;
          if (best !== a) {
            const ti = selIdx[a];
            const tw = selW[a];
            selIdx[a] = selIdx[best];
            selW[a] = selW[best];
            selIdx[best] = ti;
            selW[best] = tw;
          }
        }
        cnt = GRID_MAX_K;
      }
      let total = 0;
      for (let k = 0; k < cnt; k++) total += selW[k];
      const p = y * W + x;
      offsets[p] = idxList.length;
      for (let k = 0; k < cnt; k++) {
        idxList.push(selIdx[k]);
        wList.push(selW[k] / total);
      }
    }
  }
  offsets[npix] = idxList.length;

  // Маска по границата на България — рисува се веднъж и се прилага към всеки кадър.
  let mask: HTMLCanvasElement | null = null;
  if (outline) {
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const octx = off.getContext('2d');
    if (octx) {
      octx.fillStyle = '#fff';
      octx.beginPath();
      const polygons = outline.type === 'Polygon' ? [outline.coordinates] : outline.coordinates;
      for (const poly of polygons) {
        for (const ring of poly) {
          ring.forEach(([lon, lat], i) => {
            const x = ((lon - minLon) / lonSpan) * (W - 1);
            const y = ((yTop - mercYOf(lat)) / (yTop - yBottom)) * (H - 1);
            if (i === 0) octx.moveTo(x, y);
            else octx.lineTo(x, y);
          });
          octx.closePath();
        }
      }
      octx.fill('evenodd');
      mask = off;
    }
  }

  return {
    W,
    H,
    bounds,
    stations,
    offsets,
    indices: Uint16Array.from(idxList),
    weights: Float32Array.from(wList),
    mask
  };
}

function prepareGridValues(grid: FieldGrid, values: (number | null | undefined)[]) {
  const n = grid.stations.length;
  const vals = new Float64Array(n);
  const ok = new Uint8Array(n);
  const validIdx: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (v != null && Number.isFinite(v)) {
      vals[i] = v;
      ok[i] = 1;
      validIdx.push(i);
    }
  }
  return { vals, ok, valid: validIdx.length, validIdx };
}

/**
 * Рисува полето директно върху подаден 2D контекст (grid.W × grid.H) с прозрачност
 * извън границата на България. Използва се и за видео експорта (без PNG encode/decode).
 */
export function drawFieldGrid(
  ctx: CanvasRenderingContext2D,
  grid: FieldGrid,
  values: (number | null | undefined)[],
  def: FieldDef
): boolean {
  const { W, H, bounds, stations, offsets, indices, weights, mask } = grid;
  const { vals, ok, valid, validIdx } = prepareGridValues(grid, values);
  if (valid < 3) return false;
  const img = ctx.createImageData(W, H);
  const data = img.data;
  const npix = W * H;
  let zeroPixels: number[] | null = null;
  for (let p = 0; p < npix; p++) {
    const a = offsets[p];
    const b = offsets[p + 1];
    let wSum = 0;
    let vSum = 0;
    for (let k = a; k < b; k++) {
      const s = indices[k];
      if (!ok[s]) continue;
      const w = weights[k];
      wSum += w;
      vSum += w * vals[s];
    }
    const o = p * 4;
    if (wSum > 0) {
      const [r, g, bl] = fieldRgb(def, vSum / wSum);
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = bl;
      data[o + 3] = 255;
    } else {
      data[o + 3] = 0;
      (zeroPixels ??= []).push(p);
    }
  }

  // Дупки от неактивни станции: ако всички станции с тегло за пиксела са без
  // стойност в кадъра, падаме към пълно IDW по всички станции със стойност.
  if (zeroPixels && validIdx.length) {
    const [[minLat, minLon], [maxLat, maxLon]] = bounds;
    const lonSpan = maxLon - minLon;
    const cosLat = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const yTop = mercYOf(maxLat);
    const yBottom = mercYOf(minLat);
    const rowLat = new Float64Array(H);
    for (let y = 0; y < H; y++) {
      rowLat[y] = invMercYOf(yTop - (y / (H - 1)) * (yTop - yBottom));
    }
    const vn = validIdx.length;
    const vLat = new Float64Array(vn);
    const vLon = new Float64Array(vn);
    const vVal = new Float64Array(vn);
    for (let j = 0; j < vn; j++) {
      const s = stations[validIdx[j]];
      vLat[j] = s.lat;
      vLon[j] = s.lon;
      vVal[j] = vals[validIdx[j]];
    }
    for (const p of zeroPixels) {
      const y = Math.floor(p / W);
      const x = p - y * W;
      const lat = rowLat[y];
      const lon = minLon + (x / (W - 1)) * lonSpan;
      let wSum = 0;
      let vSum = 0;
      for (let j = 0; j < vn; j++) {
        const dx = (vLon[j] - lon) * cosLat;
        const dy = vLat[j] - lat;
        const w = 1 / (dx * dx + dy * dy + 1e-4);
        wSum += w;
        vSum += w * vVal[j];
      }
      if (wSum > 0) {
        const [r, g, bl] = fieldRgb(def, vSum / wSum);
        const o = p * 4;
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = bl;
        data[o + 3] = 255;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  if (mask) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
  return true;
}

/** Рисува поле от предварително изчисления grid и стойности за всяка станция. */
export function renderFieldGrid(
  grid: FieldGrid,
  values: (number | null | undefined)[],
  def: FieldDef
): FieldImage | null {
  const { W, H, bounds, stations } = grid;
  const n = stations.length;
  const { vals, ok, valid } = prepareGridValues(grid, values);
  if (valid < 3) return null;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (!drawFieldGrid(ctx, grid, values, def)) return null;

  const [[minLat, minLon], [maxLat, maxLon]] = bounds;
  const cities: (FieldPoint & { name: string })[] = [];
  for (const c of CITIES) {
    if (c.lat < minLat || c.lat > maxLat || c.lon < minLon || c.lon > maxLon) continue;
    const cosLat = Math.cos((c.lat * Math.PI) / 180);
    let wSum = 0;
    let vSum = 0;
    for (let i = 0; i < n; i++) {
      if (!ok[i]) continue;
      const s = stations[i];
      const dx = (s.lon - c.lon) * cosLat;
      const dy = s.lat - c.lat;
      const w = 1 / (dx * dx + dy * dy + 1e-4);
      wSum += w;
      vSum += w * vals[i];
    }
    if (wSum > 0) cities.push({ ...c, v: Math.round((vSum / wSum) * 10) / 10 });
  }

  return { url: canvas.toDataURL('image/png'), bounds, cities };
}

/**
 * Интерполирано поле чрез inverse distance weighting (IDW, power 2)
 * за подадения географски обхват, изрязано по границата на България.
 */
export function renderField(
  points: FieldPoint[],
  bounds: [[number, number], [number, number]],
  def: FieldDef,
  outline?: GeoJSON.Polygon | GeoJSON.MultiPolygon | null,
  maxWidth = 480
): FieldImage | null {
  if (points.length < 3) return null;
  const grid = buildFieldGrid(points, bounds, outline, maxWidth);
  if (!grid) return null;
  return renderFieldGrid(
    grid,
    points.map((p) => p.v),
    def
  );
}
