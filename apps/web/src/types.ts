export interface ApiNode {
  id: string;
  name: string;
  location: string | null;
  lat: number | null;
  lon: number | null;
  altitude: number | null;
  online: number;
  uptime30: number | null;
  status_text: string | null;
  sensors: string | null;
  updated_at: number | null;
  last_ts: number | null;
  t: number | null;
  dew: number | null;
  p_raw: number | null;
  p_sea: number | null;
  rh: number | null;
  pm25: number | null;
  pm10: number | null;
  cpm: number | null;
  active: number;
  suspect: number;
  quality_flags?: string[];
}

export interface CameraInfo {
  node_id: string;
  name: string;
  location: string | null;
  video_bytes: number | null;
  video_updated_at: number | null;
  snap_updated_at: number | null;
  active: number;
  checked_at: number | null;
  video_url: string;
  snap_url: string;
}

export interface BackfillInfo {
  node_id: string;
  status: string;
  bytes: number | null;
  rows: number | null;
  downloaded_at: number | null;
  error: string | null;
}

export interface NodeDetail extends ApiNode {
  backfill: BackfillInfo | null;
  daily: { n: number; first: string | null; last: string | null };
}

export interface SeriesResponse {
  nodeId: string;
  metric: string;
  resolution: 'raw' | 'daily';
  points: [number, number][];
}

export interface TimelapseStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface TimelapseFrame {
  ts: number;
  values: (number | null)[];
}

export interface Timelapse {
  from: number;
  to: number;
  step: number;
  stations: TimelapseStation[];
  frames: TimelapseFrame[];
}

export interface Summary {
  nodes: number;
  online: number;
  active: number;
  tempMedian: number | null;
  lastRun: { kind: string; status: string; finished_at: number | null } | null;
}

export interface QualityStats {
  points: number;
  expected: number;
  coverage: number;
  first: number | string | null;
  last: number | string | null;
}

export interface Quality {
  nodeId: string;
  from: number;
  to: number;
  raw: QualityStats;
  daily: QualityStats;
  gaps: { count: number; longestMs: number; gapStart: number | null };
}
