import type { ApiNode } from './types';

export interface TempPoint {
  lat: number;
  lon: number;
  t: number;
}

export interface TempField {
  url: string;
  bounds: [[number, number], [number, number]];
  count: number;
  cities: (TempPoint & { name: string })[];
}

// Точни граници на България (от bg-oblasti.geojson).
export const BULGARIA_BOUNDS: [[number, number], [number, number]] = [
  [41.23, 22.35],
  [44.21, 28.61]
];

export const TEMP_MIN = -15;
export const TEMP_MAX = 40;

// Фиксирана скала (важна за таймлапс - цветовете да не скачат между кадрите).
const STOPS: { t: number; c: [number, number, number] }[] = [
  { t: -15, c: [37, 99, 235] },
  { t: -5, c: [34, 211, 238] },
  { t: 5, c: [52, 211, 153] },
  { t: 15, c: [250, 204, 21] },
  { t: 25, c: [251, 146, 60] },
  { t: 35, c: [239, 68, 68] }
];

export function tempRgb(t: number): [number, number, number] {
  const v = Math.max(TEMP_MIN, Math.min(TEMP_MAX, t));
  let i = 0;
  while (i < STOPS.length - 2 && v > STOPS[i + 1].t) i++;
  const a = STOPS[i];
  const b = STOPS[i + 1];
  const k = Math.max(0, Math.min(1, (v - a.t) / (b.t - a.t)));
  return [
    Math.round(a.c[0] + (b.c[0] - a.c[0]) * k),
    Math.round(a.c[1] + (b.c[1] - a.c[1]) * k),
    Math.round(a.c[2] + (b.c[2] - a.c[2]) * k)
  ];
}

export function tempColor(t: number): string {
  const [r, g, b] = tempRgb(t);
  return `rgb(${r},${g},${b})`;
}

export function tempGradientCss(): string {
  const steps = Array.from({ length: 11 }, (_, i) =>
    tempColor(TEMP_MIN + ((TEMP_MAX - TEMP_MIN) * i) / 10)
  );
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

/**
 * Станция, която може да участва в температурното поле:
 * активна (до 1 час), без съмнителни стойности и с валидна температура.
 */
export function usableForField(
  n: ApiNode
): n is ApiNode & { lat: number; lon: number; t: number } {
  return (
    n.active === 1 &&
    n.suspect !== 1 &&
    n.lat != null &&
    n.lon != null &&
    n.t != null &&
    n.t > -45 &&
    n.t < 60
  );
}

/**
 * Температурно поле чрез inverse distance weighting (IDW, power 2)
 * за подадения географски обхват (обикновено видимата част на картата).
 */
export function renderTemperatureField(
  nodes: ApiNode[],
  bounds: [[number, number], [number, number]],
  outline?: GeoJSON.Polygon | GeoJSON.MultiPolygon | null
): TempField | null {
  const pts: TempPoint[] = nodes
    .filter(usableForField)
    .map((n) => ({ lat: n.lat, lon: n.lon, t: n.t }));
  return renderFieldFromPoints(pts, bounds, outline);
}

/**
 * Температурно поле от готови точки (ползва се и за таймлапс кадри).
 */
export function renderFieldFromPoints(
  pts: TempPoint[],
  bounds: [[number, number], [number, number]],
  outline?: GeoJSON.Polygon | GeoJSON.MultiPolygon | null,
  maxWidth = 480
): TempField | null {
  if (pts.length < 3) return null;

  const [[minLat, minLon], [maxLat, maxLon]] = bounds;
  const latSpan = maxLat - minLat;
  const lonSpan = maxLon - minLon;
  if (latSpan <= 0 || lonSpan <= 0) return null;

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

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const idwAt = (lat: number, lon: number): number => {
    let wSum = 0;
    let vSum = 0;
    for (const p of pts) {
      const dx = (p.lon - lon) * cosLat;
      const dy = p.lat - lat;
      const d2 = dx * dx + dy * dy + 1e-4;
      const w = 1 / d2;
      wSum += w;
      vSum += w * p.t;
    }
    return vSum / wSum;
  };

  const img = ctx.createImageData(W, H);
  const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const invMercY = (y: number) =>
    (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * (180 / Math.PI);
  const yTop = mercY(maxLat);
  const yBottom = mercY(minLat);

  for (let y = 0; y < H; y++) {
    // Редовете на изображението следват Mercator, както ги показва Leaflet.
    const lat = invMercY(yTop - (y / (H - 1)) * (yTop - yBottom));
    for (let x = 0; x < W; x++) {
      const lon = minLon + (x / (W - 1)) * lonSpan;
      const [r, g, b] = tempRgb(idwAt(lat, lon));
      const i = (y * W + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Изрязване по границата на България (ако имаме контура).
  if (outline) {
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    off.getContext('2d')?.putImageData(img, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(off, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.beginPath();
    const polygons =
      outline.type === 'Polygon' ? [outline.coordinates] : outline.coordinates;
    for (const poly of polygons) {
      for (const ring of poly) {
        ring.forEach(([lon, lat], i) => {
          const x = ((lon - minLon) / lonSpan) * (W - 1);
          const y = ((maxLat - lat) / latSpan) * (H - 1);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
      }
    }
    ctx.fill('evenodd');
    ctx.globalCompositeOperation = 'source-over';
  }

  const cities = CITIES.filter(
    (c) => c.lat >= minLat && c.lat <= maxLat && c.lon >= minLon && c.lon <= maxLon
  ).map((c) => ({ ...c, t: Math.round(idwAt(c.lat, c.lon) * 10) / 10 }));

  return { url: canvas.toDataURL('image/png'), bounds, count: pts.length, cities };
}
