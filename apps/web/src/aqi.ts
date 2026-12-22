export interface AqiLevel {
  label: string;
  color: string;
}

// Европейски индекс за качество на въздуха (EEA/EAQI).
export const AQI_LEVELS: AqiLevel[] = [
  { label: 'Добро', color: '#34D399' },
  { label: 'Задоволително', color: '#FACC15' },
  { label: 'Умерено', color: '#FB923C' },
  { label: 'Лошо', color: '#F87171' },
  { label: 'Много лошо', color: '#C084FC' },
  { label: 'Изключително лошо', color: '#DC2626' }
];

// Горни граници на първите пет категории [µg/m³].
const PM25_THRESHOLDS = [10, 20, 25, 50, 75];
const PM10_THRESHOLDS = [20, 40, 50, 100, 150];

function levelFor(value: number, thresholds: number[]): AqiLevel {
  let i = 0;
  while (i < thresholds.length && value > thresholds[i]) i++;
  return AQI_LEVELS[i];
}

export const pm25Level = (v: number | null | undefined): AqiLevel | null =>
  v == null ? null : levelFor(v, PM25_THRESHOLDS);

export const pm10Level = (v: number | null | undefined): AqiLevel | null =>
  v == null ? null : levelFor(v, PM10_THRESHOLDS);
