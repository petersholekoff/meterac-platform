export interface AqiLevel {
  key: string;
  color: string;
}

// Европейски индекс за качество на въздуха (EEA/EAQI).
export const AQI_LEVELS: AqiLevel[] = [
  { key: 'good', color: '#34D399' },
  { key: 'fair', color: '#FACC15' },
  { key: 'moderate', color: '#FB923C' },
  { key: 'poor', color: '#F87171' },
  { key: 'veryPoor', color: '#C084FC' },
  { key: 'extreme', color: '#DC2626' }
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
