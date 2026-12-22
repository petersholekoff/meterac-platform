export interface MetricDef {
  key: string;
  unit: string;
  decimals: number;
  color: string;
}

export const METRICS: MetricDef[] = [
  { key: 't', unit: '°C', decimals: 1, color: '#FF8A65' },
  { key: 'dew', unit: '°C', decimals: 1, color: '#FACC15' },
  { key: 'p', unit: 'hPa', decimals: 1, color: '#C084FC' },
  { key: 'rh', unit: '%', decimals: 0, color: '#38BDF8' },
  { key: 'pm25', unit: 'µg/m³', decimals: 0, color: '#34D399' },
  { key: 'pm10', unit: 'µg/m³', decimals: 0, color: '#FB923C' },
  { key: 'cpm', unit: 'CPM', decimals: 0, color: '#A3E635' }
];

export type RangeKey = '6H' | '24H' | '7D' | '30D' | '6M' | '1Y' | '10Y';

export interface RangeDef {
  key: RangeKey;
  label: string;
  ms: number;
  preferRaw: boolean;
}

export const RANGES: RangeDef[] = [
  { key: '6H', label: '6H', ms: 6 * 3600_000, preferRaw: true },
  { key: '24H', label: '24H', ms: 24 * 3600_000, preferRaw: true },
  { key: '7D', label: '7D', ms: 7 * 24 * 3600_000, preferRaw: true },
  { key: '30D', label: '30D', ms: 30 * 24 * 3600_000, preferRaw: false },
  { key: '6M', label: '6M', ms: 180 * 24 * 3600_000, preferRaw: false },
  { key: '1Y', label: '1Y', ms: 365 * 24 * 3600_000, preferRaw: false },
  { key: '10Y', label: '10Y', ms: 3650 * 24 * 3600_000, preferRaw: false }
];
