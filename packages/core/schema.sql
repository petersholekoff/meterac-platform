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
