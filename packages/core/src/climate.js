// Климатични изчисления върху дневните агрегати: норми, рекорди и AQI календар.

export const AQI_LEVELS = ['good', 'fair', 'moderate', 'poor', 'veryPoor', 'extreme'];
const PM25_THRESHOLDS = [10, 20, 25, 50, 75];

export const WHO_PM25_DAILY = 15; // µg/m³, 24-часова норма на СЗО
export const WHO_PM25_ANNUAL = 5; // µg/m³, годишна норма на СЗО
export const EU_PM25_ANNUAL = 25; // µg/m³, годишна гранична стойност на ЕС

const NORMAL_WINDOW_DAYS = 5;

const round1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

function parseYmd(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return { y, m, d };
}

function dayOfYear2001(m, d) {
  return Math.floor((Date.UTC(2001, m - 1, d) - Date.UTC(2001, 0, 1)) / 86_400_000);
}

/** Ниво на европейския AQI индекс по PM2.5 (същите прагове като във фронтенда). */
export function pm25LevelKey(v) {
  if (v == null || !Number.isFinite(v)) return null;
  let i = 0;
  while (i < PM25_THRESHOLDS.length && v > PM25_THRESHOLDS[i]) i++;
  return AQI_LEVELS[i];
}

/**
 * Изгражда AQI календар за една година по дневните средни стойности на PM2.5.
 * rows: [{ date: 'YYYY-MM-DD', pm25: number|null }, ...]
 */
export function buildAqiYear(year, rows) {
  const byDate = new Map();
  for (const r of rows ?? []) {
    if (!r?.date || r.pm25 == null || !Number.isFinite(r.pm25)) continue;
    byDate.set(r.date, r.pm25);
  }
  const byLevel = Object.fromEntries(AQI_LEVELS.map((k) => [k, 0]));
  const yearDays = Math.round((Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000);
  const days = [];
  let sum = 0;
  let n = 0;
  let aboveWho = 0;
  let max = null;

  for (let i = 0; i < yearDays; i++) {
    const date = new Date(Date.UTC(year, 0, 1 + i)).toISOString().slice(0, 10);
    const raw = byDate.get(date);
    const pm25 = raw == null ? null : round1(raw);
    const level = pm25 == null ? null : pm25LevelKey(raw);
    if (pm25 != null) {
      byLevel[level]++;
      sum += raw;
      n++;
      if (raw > WHO_PM25_DAILY) aboveWho++;
      if (!max || raw > max.v) max = { v: pm25, date };
    }
    days.push({ date, pm25, level });
  }

  return {
    year,
    days,
    stats: {
      days: n,
      mean: n ? round1(sum / n) : null,
      max,
      aboveWhoDaily: aboveWho,
      byLevel,
      whoDailyLimit: WHO_PM25_DAILY,
      whoAnnualLimit: WHO_PM25_ANNUAL,
      euAnnualLimit: EU_PM25_ANNUAL
    }
  };
}

/**
 * История за станция по дневни редове: месечни норми, норма за днешната дата
 * (средно за ±5 дни от предишни години) и рекорди за календарната дата.
 * todayStr е локалната дата 'YYYY-MM-DD'.
 */
export function buildClimateHistory(dailyRows, todayStr) {
  const { y: ty, m: tm, d: td } = parseYmd(todayStr);
  const targetDoy = dayOfYear2001(tm, td);

  const monthVals = Array.from({ length: 12 }, () => ({ t: [], rh: [], pm25: [], days: 0 }));
  const normalVals = [];
  let recHigh = null;
  let recLow = null;
  let first = null;
  let last = null;

  for (const r of dailyRows ?? []) {
    if (!r?.date) continue;
    const { y, m, d } = parseYmd(r.date);
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) continue;
    if (first == null || r.date < first) first = r.date;
    if (last == null || r.date > last) last = r.date;

    const slot = monthVals[m - 1];
    if (slot) {
      slot.days++;
      if (r.t != null && Number.isFinite(r.t)) slot.t.push(r.t);
      if (r.rh != null && Number.isFinite(r.rh)) slot.rh.push(r.rh);
      if (r.pm25 != null && Number.isFinite(r.pm25)) slot.pm25.push(r.pm25);
    }

    // Текущата година/дата не участват в нормата и рекордите за датата.
    if (y < ty && r.t != null && Number.isFinite(r.t)) {
      const doy = dayOfYear2001(m, d);
      let diff = Math.abs(doy - targetDoy);
      if (diff > 182.5) diff = 365 - diff;
      if (diff <= NORMAL_WINDOW_DAYS) normalVals.push(r.t);
      if (m === tm && d === td) {
        if (!recHigh || r.t > recHigh.t) recHigh = { t: r.t, date: r.date };
        if (!recLow || r.t < recLow.t) recLow = { t: r.t, date: r.date };
      }
    }
  }

  const monthly = monthVals.map((s, i) => ({
    month: i + 1,
    t: round1(mean(s.t)),
    rh: round1(mean(s.rh)),
    pm25: round1(mean(s.pm25)),
    days: s.days
  }));

  return {
    today: {
      date: todayStr,
      normalT: round1(mean(normalVals)),
      normalSamples: normalVals.length,
      recordHigh: recHigh ? { t: round1(recHigh.t), date: recHigh.date } : null,
      recordLow: recLow ? { t: round1(recLow.t), date: recLow.date } : null
    },
    monthly,
    years: { first, last, days: (dailyRows ?? []).length }
  };
}
