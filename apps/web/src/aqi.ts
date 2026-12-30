export interface AqiLevel {
  key: string;
  color: string;
}

// Европейски индекс за качество на въздуха (EEA/EAQI).
export const AQI_LEVELS: AqiLevel[] = [
  { key: 'good', color: 'var(--c-aqi-good)' },
  { key: 'fair', color: 'var(--c-aqi-fair)' },
  { key: 'moderate', color: 'var(--c-aqi-moderate)' },
  { key: 'poor', color: 'var(--c-aqi-poor)' },
  { key: 'veryPoor', color: 'var(--c-aqi-veryPoor)' },
  { key: 'extreme', color: 'var(--c-aqi-extreme)' }
];

// Горни граници на първите пет категории [µg/m³].
const PM25_THRESHOLDS = [10, 20, 25, 50, 75];

function levelFor(value: number, thresholds: number[]): AqiLevel {
  let i = 0;
  while (i < thresholds.length && value > thresholds[i]) i++;
  return AQI_LEVELS[i];
}

export const pm25Level = (v: number | null | undefined): AqiLevel | null =>
  v == null ? null : levelFor(v, PM25_THRESHOLDS);
