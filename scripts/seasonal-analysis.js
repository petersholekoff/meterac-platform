// Анализ на реалистичните отклонения на температурата между станциите по месеци.
// Ползва дневните агрегати от целия архив и записва праговете в packages/core/src/season-bounds.js
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const root = fileURLToPath(new URL('..', import.meta.url));
const db = new Database(`${root}/data/meterac.db`, { readonly: true });

const rows = db.prepare('SELECT date, t FROM daily WHERE t IS NOT NULL').all();

const byDate = new Map();
for (const { date, t } of rows) {
  if (!Number.isFinite(t) || t < -45 || t > 60) continue;
  if (!byDate.has(date)) byDate.set(date, []);
  byDate.get(date).push(t);
}

const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const percentile = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

const perMonth = new Map();
for (const [date, temps] of byDate) {
  if (temps.length < 10) continue;
  const med = median(temps);
  const maxDev = Math.max(...temps.map((t) => Math.abs(t - med)));
  const month = Number(date.slice(5, 7));
  if (!perMonth.has(month)) perMonth.set(month, []);
  perMonth.get(month).push(maxDev);
}

const bounds = {};
console.log('месец  дни   p50    p95    p99    max');
for (let m = 1; m <= 12; m++) {
  const devs = perMonth.get(m) ?? [];
  const p95 = percentile(devs, 0.95);
  // Ограничаваме: под 15° е твърде стриктно (планини/инверсии), над 30° губи смисъл.
  bounds[m] = Math.min(30, Math.max(15, Math.ceil(p95 * 2) / 2));
  console.log(
    String(m).padStart(4),
    String(devs.length).padStart(5),
    percentile(devs, 0.5).toFixed(1).padStart(6),
    percentile(devs, 0.95).toFixed(1).padStart(6),
    percentile(devs, 0.95).toFixed(1).padStart(6),
    Math.max(...devs).toFixed(1).padStart(6)
  );
}

const file = `${root}/packages/core/src/season-bounds.js`;
fs.writeFileSync(
  file,
  `// Генерирано от scripts/seasonal-analysis.js - не се редактира ръчно.\n` +
    `// Максимално реалистично отклонение на станция от медианата на мрежата [°C], по месец (p99).\n` +
    `export const SEASON_TEMP_DEVIATION = ${JSON.stringify(bounds, null, 2)};\n`
);
console.log('\nзаписано в', file);
