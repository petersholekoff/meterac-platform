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
  min: TempPoint;
  max: TempPoint;
  grid: TempPoint[];
}

// Обхват около България.
export const FIELD_BOUNDS: [[number, number], [number, number]] = [
  [41.0, 22.1],
  [44.4, 28.9]
];

export const TEMP_MIN = -15;
export const TEMP_MAX = 40;

const W = 400;
const H = 300;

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
 * върху равномерна мрежа в координатите на България.
 */
export function renderTemperatureField(nodes: ApiNode[]): TempField | null {
  const pts = nodes.filter(usableForField);
  if (pts.length < 3) return null;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(W, H);
  const [[minLat, minLon], [maxLat, maxLon]] = FIELD_BOUNDS;
  const cosLat = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const GRID = 70;
  const OFFSET = 35;
  const grid: TempPoint[] = [];

  for (let y = 0; y < H; y++) {
    const lat = maxLat - (y / (H - 1)) * (maxLat - minLat);
    for (let x = 0; x < W; x++) {
      const lon = minLon + (x / (W - 1)) * (maxLon - minLon);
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
      const v = vSum / wSum;
      if ((x - OFFSET) % GRID === 0 && (y - OFFSET) % GRID === 0) {
        grid.push({ lat, lon, t: Math.round(v * 10) / 10 });
      }
      const [r, g, b] = tempRgb(v);
      const i = (y * W + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }

  if (!grid.length) return null;
  let min = grid[0];
  let max = grid[0];
  for (const p of grid) {
    if (p.t < min.t) min = p;
    if (p.t > max.t) max = p;
  }

  ctx.putImageData(img, 0, 0);
  return { url: canvas.toDataURL('image/png'), bounds: FIELD_BOUNDS, count: pts.length, min, max, grid };
}
