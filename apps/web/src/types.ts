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
  records: number | null;
  since: string | null;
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

export interface RecordValue {
  t: number;
  date: string;
}

export interface ClimateToday {
  date: string;
  normalT: number | null;
  normalSamples?: number;
  recordHigh: RecordValue | null;
  recordLow: RecordValue | null;
  currentT: number | null;
  anomalyT: number | null;
  newHigh: boolean;
  newLow: boolean;
}

export interface ClimateMonthly {
  month: number;
  t: number | null;
  rh: number | null;
  pm25: number | null;
  days: number;
}

export interface Climate {
  nodeId: string;
  today: ClimateToday;
  allTime: {
    max: RecordValue | null;
    min: RecordValue | null;
    from: string | null;
  } | null;
  monthly: ClimateMonthly[];
  years: { first: string | null; last: string | null; days: number };
}

export interface AqiDay {
  date: string;
  pm25: number | null;
  level: string | null;
}

export interface StatusRun {
  kind: string;
  status: string;
  started_at: number;
  finished_at: number | null;
  message: string | null;
}

export interface StatusCheck {
  ok: boolean;
  error?: string;
  ageSec?: number | null;
  status?: string | null;
  finishedAt?: number | null;
  freeGb?: number;
  dbGb?: number;
}

export interface StatusGrowth {
  days: number;
  generatedAt: number;
  totalRecords: number;
  dbBytes: number;
  walBytes: number;
  bytesPerRecord: number | null;
  rowsPerDay: { date: string; rows: number; stations: number }[];
  cumulative: { date: string; records: number; bytesEstimate: number }[];
  snapshots: { date: string; dbBytes: number; walBytes: number; records: number }[];
}

export interface AdminSuspect {
  id: string;
  name: string;
  location: string | null;
  lat: number | null;
  lon: number | null;
  altitude: number | null;
  online: number;
  active: number;
  last_ts: number | null;
  t: number | null;
  dew: number | null;
  p_raw: number | null;
  p_sea: number | null;
  rh: number | null;
  pm25: number | null;
  pm10: number | null;
  cpm: number | null;
  quality_flags: string[];
  severity: 'hard' | 'soft';
  affected_metrics: string[];
}

export interface AdminSuspectsResponse {
  generatedAt: number;
  total: number;
  summary: { total: number; hard: number; soft: number; byFlag: Record<string, number> };
  suspects: AdminSuspect[];
}

export interface AdminSuspectEvent {
  ts: number;
  nodeId?: string;
  name?: string;
  event: 'new' | 'changed' | 'recovered';
  flags: string[];
  severity: string | null;
}

export interface AdminSuspectHistory {
  hours: number;
  counts: { ts: number; total: number; hard: number; soft: number }[];
  events: AdminSuspectEvent[];
  new24h: number;
  avgRecoveryMs: number | null;
  recoveries: number;
}

export interface ReadingRow {
  ts: number;
  t: number | null;
  dew: number | null;
  p_raw: number | null;
  p_sea: number | null;
  rh: number | null;
  pm25: number | null;
  pm10: number | null;
  cpm: number | null;
  source: string;
}

export interface AdminNeighbor {
  id: string;
  name: string;
  distanceKm: number;
  altitude: number | null;
  t: number | null;
  dew: number | null;
  p_raw: number | null;
  p_sea: number | null;
  rh: number | null;
  pm25: number | null;
  cpm: number | null;
}

export interface AdminSuspectDetail {
  generatedAt: number;
  station: Omit<AdminSuspect, 'quality_flags' | 'severity' | 'affected_metrics'>;
  quality_flags: string[];
  severity: 'hard' | 'soft';
  affected_metrics: string[];
  neighbors: AdminNeighbor[];
  series: ReadingRow[];
  recent: ReadingRow[];
  events: { ts: number; event: string; flags: string[]; severity: string | null }[];
}

export interface AdminQualityStation {
  id: string;
  name: string;
  location: string | null;
  lat: number | null;
  lon: number | null;
  altitude: number | null;
  online: number;
  active: number;
  status_text: string | null;
  uptime30: number | null;
  sensors: string | null;
  updated_at: number | null;
  last_ts: number | null;
  suspect: number;
  quality_flags: string[];
  severity: 'hard' | 'soft' | null;
  records: number;
  coverage: number;
  first: number | null;
  last: number | null;
  gaps: number;
  longestGapMs: number;
  dailyRecords: number;
  backfill: {
    status: string;
    rows: number | null;
    bytes: number | null;
    downloaded_at: number | null;
    error: string | null;
  } | null;
}

export interface AdminQualityResponse {
  generatedAt: number;
  days: number;
  from: number;
  to: number;
  expected: number;
  stations: AdminQualityStation[];
}

export interface AdminLogsResponse {
  kind: string;
  available: string[];
  lines: string[];
  size: number;
  mtime: number | null;
}

export interface AdminAlertsResponse {
  configured: boolean;
  rules: {
    id: string;
    type: string;
    station: string | null;
    scope: 'all' | 'list' | 'station';
    stations: string[] | null;
    summary: string;
    config: {
      metric: string | null;
      op: string | null;
      value: number | null;
      afterMin: number | null;
      windowMin: number | null;
      minSamples: number | null;
      dir: string | null;
      cooldownMin: number | null;
      repeatMin: number | null;
      notifyRecovery: boolean | null;
    };
    firing: boolean;
    pending: boolean;
    firingCount: number;
    pendingCount: number;
    status: 'firing' | 'pending' | 'ok';
    lastNotifiedAt: number | null;
    lastDay: string | null;
    firingStations: { id: string; name: string }[];
  }[];
  recent: { at: string | null; text: string }[];
  push: {
    subscriptions: number;
    watchedTotal: number;
    langs: { bg: number; en: number };
    lastUpdatedAt: number | null;
  };
}

export interface AdminBackupsResponse {
  backupDir: string;
  archives: { file: string; size: number; mtime: number; sha: string | null }[];
  lastOk: { at: string | null; message: string } | null;
  lastStart: { at: string | null; message: string } | null;
  lastError: { at: string | null; message: string } | null;
  disk: {
    db: { freeBytes: number; totalBytes: number } | null;
    backup: { freeBytes: number; totalBytes: number } | null;
    dbBytes: number;
  };
  forecast: { avgRowsPerDay: number; bytesPerDay: number; daysUntilFull: number | null };
}

export interface AdminCronResponse {
  tasks: {
    schedule: string;
    label: string;
    command: string;
    last: { at: number | null; ok: boolean; text: string } | null;
  }[];
}

export interface AdminMetricsResponse {
  startedAt: number;
  uptimeSec: number;
  totals: { requests: number; errors4xx: number; errors5xx: number; rateLimited: number };
  routes: { route: string; count: number; avgMs: number; maxMs: number; errors: number }[];
  memory: { rssMB: number; heapUsedMB: number };
}

export interface SystemStatus {
  growth: StatusGrowth;
  time: number;
  health: {
    ok: boolean;
    time: number;
    checks: { database: StatusCheck; ingest: StatusCheck; disk: StatusCheck };
  };
  ingest: { lastByKind: Record<string, StatusRun>; recent: StatusRun[] };
  backfill: {
    done: number;
    error: number;
    pending: number;
    other: number;
    total: number;
    last: number | null;
    errors: { node_id: string; error: string | null; downloaded_at: number | null }[];
  };
  cameras: { total: number; active: number; lastCheckedAt: number | null };
  archive: {
    nodes: number;
    online: number;
    active: number;
    records: number;
    since: string | null;
    daily: { count: number; first: string | null; last: string | null };
  };
  alerts: {
    configured: boolean;
    rules: number;
    active: {
      id: string;
      type: string | null;
      station: string | null;
      lastNotifiedAt: number | null;
      lastDay: string | null;
    }[];
    pushSubscriptions: number;
  };
  backup: {
    lastOk: { at: string | null; message: string } | null;
    lastStart: { at: string | null; message: string } | null;
    lastError: { at: string | null; message: string } | null;
  } | null;
  uptimeSec: number;
}

export interface AqiYear {
  nodeId: string;
  year: number;
  days: AqiDay[];
  stats: {
    days: number;
    mean: number | null;
    max: { v: number; date: string } | null;
    aboveWhoDaily: number;
    byLevel: Record<string, number>;
    whoDailyLimit: number;
    whoAnnualLimit: number;
    euAnnualLimit: number;
  };
  availableYears: number[];
}
