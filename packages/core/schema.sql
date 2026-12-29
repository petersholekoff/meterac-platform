PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  location TEXT,
  lat REAL,
  lon REAL,
  altitude REAL,
  online INTEGER NOT NULL DEFAULT 0,
  status_text TEXT,
  uptime30 REAL,
  sensors TEXT,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS readings (
  node_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  t REAL,
  dew REAL,
  p_raw REAL,
  p_sea REAL,
  rh REAL,
  pm25 REAL,
  pm10 REAL,
  cpm REAL,
  source TEXT NOT NULL,
  PRIMARY KEY (node_id, ts)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_readings_node_ts ON readings(node_id, ts);
-- Частичен индекс за бързо броене на текущите записи (COUNT(*) на 94+ млн. реда е ~60 s).
CREATE INDEX IF NOT EXISTS idx_readings_current ON readings(ts) WHERE source = 'current';

CREATE TABLE IF NOT EXISTS daily (
  node_id TEXT NOT NULL,
  date TEXT NOT NULL,
  t REAL,
  p REAL,
  p_sea REAL,
  dew REAL,
  rh REAL,
  pm25 REAL,
  pm10 REAL,
  cpm REAL,
  PRIMARY KEY (node_id, date)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_daily_node_date ON daily(node_id, date);

CREATE TABLE IF NOT EXISTS backfill (
  node_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending',
  bytes INTEGER,
  rows INTEGER,
  downloaded_at INTEGER,
  error TEXT
);

CREATE TABLE IF NOT EXISTS cameras (
  node_id TEXT PRIMARY KEY,
  video_bytes INTEGER,
  video_updated_at INTEGER,
  snap_updated_at INTEGER,
  active INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER
);

CREATE TABLE IF NOT EXISTS ingest_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  status TEXT NOT NULL,
  message TEXT
);

-- История на съмнителните станции (за админ аналитиката): събития при промяна и
-- периодични броячи за графика „съмнителни станции във времето“.
CREATE TABLE IF NOT EXISTS suspect_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  node_id TEXT NOT NULL,
  event TEXT NOT NULL,
  flags TEXT,
  severity TEXT
);
CREATE INDEX IF NOT EXISTS idx_suspect_events_ts ON suspect_events(ts);
CREATE INDEX IF NOT EXISTS idx_suspect_events_node ON suspect_events(node_id, ts);

CREATE TABLE IF NOT EXISTS suspect_counts (
  ts INTEGER PRIMARY KEY,
  total INTEGER NOT NULL,
  hard INTEGER NOT NULL,
  soft INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_state (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS db_snapshots (
  day TEXT PRIMARY KEY,
  db_bytes INTEGER NOT NULL,
  wal_bytes INTEGER NOT NULL DEFAULT 0,
  records INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'bg',
  stations TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
