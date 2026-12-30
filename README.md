# MeterAC Platform

**Live demo (test mode):** <https://hp-8200-elite.tail697dbe.ts.net/> · **Admin (demo, read-only):** <https://hp-8200-elite.tail697dbe.ts.net/admin>

[![Build](https://github.com/petersholekoff/meterac-platform/actions/workflows/build.yml/badge.svg)](https://github.com/petersholekoff/meterac-platform/actions/workflows/build.yml)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue.svg)](LICENSE)
![Node.js 22](https://img.shields.io/badge/node-22-339933?logo=nodejs&logoColor=white)

A self-hosted platform for **archiving, analyzing and visualizing** data from [meter.ac](https://meter.ac) — a network of meteorological and environmental sensor stations in Bulgaria.

It keeps a local SQLite archive of **94M+ 5-minute records from 231 stations** (plus daily aggregates since 2018), enriches the readings with derived values, climate normals, air quality, map layers and anomaly checks, and exposes everything through a Fastify REST API and an installable React PWA with Bulgarian/English interface.

The project also includes a **read-only demo administration panel** (`/admin`) for monitoring the system, analyzing suspicious stations, inspecting data quality and previewing future editing capabilities — no login and no write access.

![Stations](docs/screenshot-stations.png)

## Highlights

- **Full local archive** — current conditions every 5 minutes, daily aggregates, complete raw history backfill, cameras and metadata, all in SQLite (WAL).
- **Station analytics** — 6 metrics × 6H / 24H / 7D / 30D / 6M / 1Y / 10Y charts with automatic fallback to daily aggregates, overlay of yesterday / same period 7 days ago, CSV export, and a calendar to open any day since the station started (5-minute raw data for that day, daily fallback).
- **Comparison** — up to 4 stations or the network median on one chart.
- **Climate & records** — today vs. normal for the date (±5 days, previous years), records for the calendar date, all-time extremes and monthly normals.
- **Air quality** — European AQI with PM2.5 colors and a per-year PM2.5 calendar with WHO/EU limits.
- **Maps** — station map with clustering and mutually clear filters (**All** = **Active (1h) + Offline**; **Suspects** is a separate overlapping filter), IDW interpolated fields (temperature, humidity, pressure, PM2.5, radiation) clipped to Bulgaria's border, a dedicated **Cameras** layer with snapshot popups (click the image to play the camera video right in the popup), and a 24h/48h/7d timelapse with PNG/WebM export. On the station map suspects are warning markers (hard: amber/red dashed, soft: amber) and are never used in field/timelapse/statistics. Station pages show the station's camera card (snapshot → click ▶ to play) when an active camera is available.
- **Near me** — nearest stations sorted by distance using browser geolocation.
- **Data quality checks** — range, spatial, temperature outlier, radiation, PM high, stuck sensor, pressure and jump flags; suspect stations are excluded from statistics/maps as appropriate while the archive remains intact.
- **Alert rules** — server-side evaluation every 5 minutes for all stations: offline, thresholds, daily records, stuck sensors; webhook delivery and admin overview with links to the firing stations.
- **Administration (demo, read-only)** — system status, suspicious-station analytics and history, quality/metadata ranking, operations dashboard and a preview of the future edit UI.
- **Embed widget** — iframe or script badge with current values and a 24-hour sparkline for any station.
- **PWA** — installable on mobile with an offline shell and cached API responses (last viewed stations and series remain available offline).
- **REST API** with OpenAPI documentation at `/api/docs`, rate limits, compression, ETags and security headers.
- **Shareable clean URLs** — path-based links (`/node/N25`, `/map?mode=temp&metric=t`, `/compare?stations=N25,N092&metric=t`) with backward-compatible redirects from old `#/...` links.
- **SEO & social previews** — server-side per-page OG/Twitter/meta injection for crawlers (station names in titles/descriptions), JSON-LD, canonical URLs, `robots.txt`, dynamic `sitemap.xml` (including all stations), favicons and a 1200×630 OG image. Admin and API responses are `noindex`.

## Administration (demo, read-only)

Open `/admin` (old `#/admin` and `#/status` links redirect automatically). There is no password and **nothing can be edited or triggered** — all forms and buttons are view-only or disabled. The panel has five tabs:

1. **Status** — API health checks, recent ingest jobs, backfill progress/errors, archive stats, cameras, active alert rules grouped by rule with station links, Web Push subscription stats, last database backup and database growth charts (30/90 days via `GET /api/status?days=`).
2. **Suspicious stations** — summary cards (total/hard/soft), flag/severity/search filters, history chart with 24h/7d toggle, new/recovered counters and average recovery time, transition log, CSV/JSON export. Clicking a station opens a drill-down with 24h sparklines for six metrics (affected metrics highlighted), comparison against the nearest valid stations, latest raw archive readings and station status history.
3. **Quality & stations** — 7/30/90-day coverage, records vs. expected, gaps and longest gap, 30-day uptime, daily records, suspect flags, backfill status, all station metadata (coordinates, altitude, sensors, status) in a sortable/searchable table with filters (All / Active / Archive-offline / Suspects / Hard / Soft / Below 90% / Backfill problem), by default showing active stations. The summary splits stations into those with data and archived/offline; average coverage and "below 90%" are computed only over stations with data in the selected period (expected = 5-minute slots in `[from, to)`, capped at 100%); suspects are shown with active/offline breakdown. Each row links to the demo station editor.
4. **Operations** — API monitoring (requests, 4xx/5xx, rate limits, average/max latency per route, memory, uptime), log viewer for ingest/health/alerts/push/backup/snapshot with search and "errors only", alert rules with scope and per-station firing counts + active station chips linked to station pages, recent alert log entries, push subscription stats, backup archives with disk usage and growth forecast, cron dashboard (only project-related tasks), and disabled manual action buttons.
5. **Edit (demo)** — a disabled preview of future editing surfaces: station metadata/status/visibility/calibration, alert rule editor, data-quality thresholds, manual operations, and users/roles with an audit log. Nothing is saved — there are no write endpoints in demo mode.

![Admin — suspicious stations](docs/screenshot-admin-suspects.png)

## Data quality & suspect stations

All raw and derived data stays in the archive; quality flags only control what is shown in statistics, maps and rankings.

- **Hard flags** — `range`, `spatial`, `temp_outlier`, `bias`, `cpm`, `pmHigh`: the station is treated as a suspect and excluded from map field/timelapse layers, network statistics and rankings. On the station map suspect stations are shown as warning markers in **All** and in the status filters (Active (1h) / Offline), and isolated by the dedicated **Suspects** filter (hard: amber/red dashed, soft: amber; link to the admin suspects list). `bias` marks a persistent warm temperature bias (median daily difference ≥ +4 °C over 14 days vs. nearby same-altitude stations).
- **Soft flags** — exclude only the affected metric:
  - `pressure` → pressure (`p`)
  - `dew` → dew point
  - `stuck` → temperature, humidity, dew point
  - `pmStuck` → PM2.5 (stuck/near-zero sensor)
  - `rhStuck` → humidity and dew point (stuck near 100% RH sensor)
  - `jump` → temperature and pressure
- **Public UI** — the station list and station page still show the station with a warning; the archive and per-station charts remain available.
- **Checks** — plausible ranges, spatial deviation from neighboring stations (IDW; temperature and pressure), temperature outlier vs. monthly seasonal deviation, network-relative radiation/PM limits, stuck sensors, day-to-day jumps.
- **Automatic for every station** — there are no hard-coded station IDs: flags are computed from data and apply to new stations as soon as enough history is available. `range` works immediately from the latest reading (even offline); `bias` requires ≥7 daily values in the last 14 days vs. ≥2 clean active stations at ±250 m / 8–150 km with median difference ≥ +4 °C; `pmStuck` requires ≥20 daily PM2.5 values in 90 days with max ≤5 µg/m³, ≤5 distinct values and current ≤5; `rhStuck` requires ≥15 daily RH values in 30 days with average ≥98%, ≤3 distinct values and current ≥90%; `stuck` requires 12+ consecutive readings (~45 min) with unchanged T and RH.
- **History** — the admin panel snapshots suspect counts every 5 minutes and records transitions (`new`, `changed`, `recovered`) with average recovery time.
- **Coverage & counts** — coverage compares stored 5-minute samples against expected slots in the half-open interval `[from, to)` (capped at 100%), so a full 24h with no gaps is exactly 100% (288/288). Camera activity means the video file was modified within the last 14 days; the status card shows active / total checked stations, and the public camera list refreshes every 60 s (API cache 15 s).

## Alert rules

Rules live in gitignored `data/alerts.json` (example: [`docs/alerts.example.json`](docs/alerts.example.json)) and are evaluated by `scripts/check-alerts.sh` every 5 minutes.

- By default every rule applies to **all stations**. Restrict a rule with `"station": "N25"` or `"stations": ["N25", ...]`.
- Rule types: `offline` (no data for N minutes), `threshold` (metric `>`, `>=`, `<`, `<=`), `record` (new daily high/low for the calendar date vs. previous years) and `stuck` (sensor unchanged for a window).
- State is stored per rule and station (`<rule.id>:<station>`) in `data/alerts.state.json`; cooldown, repeat, recovery notifications, max offline days and once-per-day records are supported.
- When `METERAC_ALERTS_WEBHOOK` is set (e.g. in gitignored `data/alerts.env`), trigger/recovery messages are POSTed as `{ "text": "..." }`; events are logged to `data/alerts.log`.
- The admin **Operations** tab shows each rule's scope, firing/pending counts and all currently firing stations as links; **Status** shows a grouped summary.
- Web Push backend endpoints and `scripts/check-push.mjs` remain for existing subscriptions, but the public frontend no longer exposes notification/bell/push UI.

## Stack

| Layer | Technology |
|---|---|
| Database | SQLite (WAL), `better-sqlite3` |
| Ingest worker | Node.js 22 (ESM), streaming CSV parsing |
| API | Fastify, OpenAPI, Helmet, compression, rate limiting |
| Frontend | React 18 + Vite + Tailwind CSS + ECharts + Leaflet |
| Monorepo | npm workspaces |
| Tests / CI | `node --test` + GitHub Actions |
| PWA | Service worker with offline shell and API cache |

## Project layout

```
meterac-platform/
├── packages/core/   # SQLite schema, meter.ac client, parsers, alerts, formulas (Psea, Tdew), climate
├── apps/ingest/     # worker: current / daily / backfill / backfill-retry / cameras / metadata / serve
├── apps/api/        # REST API (Fastify), admin read-only endpoints, serves the web build
├── apps/web/        # React interface (i18n, PWA, map, charts, admin, embed widget)
├── scripts/         # cron wrappers: ingest, backup, health-check, alerts, push, snapshot
├── docs/            # screenshots and alert rules example
└── .github/         # CI workflow (syntax checks, frontend build, tests)
```

## Getting started

Requires **Node.js 22+**.

```bash
npm install

# initial population
npm run ingest -- metadata
npm run ingest -- current
npm run ingest -- daily               # daily aggregates for all stations
npm run ingest -- backfill            # full raw history for all stations (several GB)
npm run ingest -- backfill-retry      # only failed/unfinished backfills
npm run ingest -- cameras             # which cameras are active

# servers
npm run build:web
npm run dev:api                       # http://127.0.0.1:8787 (API + built interface)
npm run dev:web                       # http://127.0.0.1:5173 (dev mode with HMR)

# continuous updates (current every 5 min, daily every 24 h, cameras every 6 h)
npm run ingest -- serve
```

The database is stored in `data/meterac.db` (configurable via `METERAC_DB`).

### Configuration

| Variable | Used by | Default | Purpose |
|---|---|---|---|
| `METERAC_DB` | API, ingest, scripts | `data/meterac.db` | SQLite database path |
| `PORT` / `HOST` | API | `8787` / `0.0.0.0` | API listen address |
| `KEEP_RAW` | ingest | — | Set to `1` to keep downloaded raw files after backfill |
| `METERAC_ALERTS_CONFIG` | alert script | `data/alerts.json` | Alert rules file |
| `METERAC_ALERTS_STATE` | alert script | `data/alerts.state.json` | Per-rule/station state |
| `METERAC_ALERTS_WEBHOOK` | alert script | — | Webhook URL for trigger/recovery POSTs |
| `METERAC_HEALTH_URL` | health check | `http://127.0.0.1:8787/api/health` | API health endpoint to probe |
| `METERAC_ALERT_WEBHOOK` | health check | — | Webhook URL for health alerts |
| `METERAC_BACKUP_DIR` | backup | `data/backups` | Backup archive directory |
| `METERAC_BACKUP_KEEP` | backup | `2` | Number of archives to keep |
| `METERAC_API_URL` | push script | `http://127.0.0.1:$PORT` | API address for push checks |
| `METERAC_VAPID_SUBJECT` | API | — | VAPID subject for Web Push (keys auto-generated in `data/push.json`) |

## API

```
# System & documentation
GET /api/health
GET /api/status?days=30|90
GET /api/summary
GET /api/openapi.json
GET /api/docs

# Stations & data
GET /api/nodes
GET /api/nodes/:id
GET /api/nodes/:id/series?metric=t|dew|p|p_raw|rh|pm25|cpm&res=raw|daily&from=&to=
GET /api/nodes/:id/quality?from=&to=
GET /api/nodes/:id/climate
GET /api/nodes/:id/aqi?year=
GET /api/network/series?metric=&res=raw|daily&from=&to=
GET /api/timelapse?hours=24&metric=t|rh|p|pm25|cpm
GET /api/cameras

# Admin (read-only demo, public)
GET /api/admin/suspects
GET /api/admin/suspects/history?hours=
GET /api/admin/suspects/:id
GET /api/admin/quality?days=
GET /api/admin/logs?kind=ingest|health|alerts|push|backup|snapshot
GET /api/admin/alerts
GET /api/admin/backups
GET /api/admin/cron
GET /api/admin/metrics

# Web Push backend (no public UI)
GET /api/push/key
POST /api/push/subscribe
POST /api/push/unsubscribe
```

Human-readable documentation: `/api/docs` (OpenAPI JSON at `/api/openapi.json`).

The API has a global rate limit (600 requests/min per IP), stricter limits for `/api/timelapse` (60/min), `/api/nodes/:id/series` (180/min) and `/api/network/series` (120/min), as well as security headers via `@fastify/helmet` (CSP, HSTS, X-Content-Type-Options, etc.). JSON responses are compressed (gzip/br, `@fastify/compress`) and cached JSON responses carry an `ETag` (conditional `If-None-Match` returns `304 Not Modified`).

## Embed widget

Any station can be embedded on another site as a compact badge (current values + 24-hour sparkline):

![Embed widget](docs/screenshot-embed.png)

```html
<iframe src="https://YOUR_HOST/embed.html?station=N25&metric=t&lang=bg&theme=dark"
        width="320" height="180" style="border:0;border-radius:16px" loading="lazy"></iframe>
```

or with the auto-loader script:

```html
<div data-meterac-station="N25" data-metric="pm25" data-lang="bg"></div>
<script src="https://YOUR_HOST/embed.js" async></script>
```

Parameters: `station` (e.g. `N25`), `metric` (`t|dew|p|rh|pm25|cpm`), `lang` (`bg|en`), `theme` (`dark|light`); the script loader also accepts `data-width` / `data-height`.

## Deployment & automation

Deployment-specific settings (public URL, backup directory, webhook URLs) are kept outside the repository:

- the API runs as a systemd service (or any process manager) and starts automatically on boot
- Public HTTPS access is provided by a reverse proxy or tunnel on the deployment host; the origin used in OG tags and OpenAPI is derived at runtime from the incoming request, so no deployment hostname or provider is committed
- cron updates the data: current every 5 min, daily at 02:15, cameras every 6 h
- cron retries failed backfills at 04:15 (`backfill-retry`; does nothing when there are no failures) — wrapper `scripts/cron-ingest.sh`
- cron makes a daily database backup at 03:30 (`scripts/backup-db.sh`): online SQLite backup → local `quick_check` → zstd archive + sha256; the target directory and retention are configured with `METERAC_BACKUP_DIR` / `METERAC_BACKUP_KEEP` (may be placed in gitignored `data/backup.env`, loaded by the wrapper)
- cron checks API health every 15 min (`scripts/health-check.sh`): `/api/health` checks the DB, the freshness of the last `current` ingest (≤15 min, status `ok`) and free disk space; logs to `data/health.log` (sends a notification when `METERAC_ALERT_WEBHOOK` is set)
- cron evaluates alert rules every 5 min (`scripts/check-alerts.sh`): rules in gitignored `data/alerts.json` (see `docs/alerts.example.json`), global by default, per-station state in `data/alerts.state.json`, optional webhook via `data/alerts.env`; logs to `data/alerts.log`
- cron sends Web Push notifications every 5 min (`scripts/check-push.sh`, `scripts/check-push.mjs`) for watched stations of subscribed browsers (offline, suspicious data, PM2.5 ≥ 50); VAPID keys are generated automatically on first API start in gitignored `data/push.json`, subscriptions are stored in the `push_subscriptions` SQLite table; logs to `data/push.log`
- cron records a daily database growth snapshot at 04:00 (`scripts/snapshot-db.sh` → `data/snapshot.log`): actual DB/WAL size and record count in the `db_snapshots` table (used by the growth chart on the status page)
- Admin metrics, logs and backups are read-only views over the local filesystem, SQLite database and system state — no mutation endpoints are exposed

## Data sources

- `https://meter.ac/gs/nodes/html/current.html` — current values for all stations
- `https://meter.ac/gs/nodes/{ID}/daily.txt` — daily aggregates
- `https://meter.ac/gs/nodes/{ID}/data.raw.php` — full history (~5 min resolution)
- `https://meter.ac/gs/metadata/nodes.csv` — metadata (coordinates, altitude, sensors)

The meter.ac server does not support `Range`/query filters, so raw files are downloaded in full and cached locally.

## Tests & CI

```bash
npm test          # node --test: API, ingest, core, alert rules, backup and snapshot tests
npm run build:web # TypeScript check + Vite production build
```

GitHub Actions runs backend syntax checks, the frontend build and the full test suite on every push and pull request (`.github/workflows/build.yml`).

## Screenshots

**Public interface — desktop**

| Stations | Map |
|---|---|
| ![Stations](docs/screenshot-stations.png) | ![Map](docs/screenshot-map.png) |

| Station with chart | Comparison |
|---|---|
| ![Station](docs/screenshot-node.png) | ![Comparison](docs/screenshot-compare.png) |

| Cameras | About meter.ac |
|---|---|
| ![Cameras](docs/screenshot-cameras.png) | ![About meter.ac](docs/screenshot-about.png) |

| Temperature map | Timelapse |
|---|---|
| ![Temperature map](docs/screenshot-temperature.png) | ![Timelapse](docs/screenshot-timelapse.png) |

**Administration (demo, read-only)**

| Status | Suspicious stations |
|---|---|
| ![Admin status](docs/screenshot-admin-status.png) | ![Admin suspects](docs/screenshot-admin-suspects.png) |

| Suspect drill-down | Quality & stations |
|---|---|
| ![Suspect detail](docs/screenshot-admin-suspect-detail.png) | ![Admin quality](docs/screenshot-admin-quality.png) |

| Operations | Alerts by station |
|---|---|
| ![Admin operations](docs/screenshot-admin-ops.png) | ![Admin alerts](docs/screenshot-admin-alerts.png) |

| Edit preview (demo) | Embed widget |
|---|---|
| ![Admin edit demo](docs/screenshot-admin-edit.png) | ![Embed widget](docs/screenshot-embed.png) |

**Mobile**

| Stations | Map | Station | Comparison |
|---|---|---|---|
| ![Stations](docs/screenshot-mobile.png) | ![Map](docs/screenshot-mobile-map.png) | ![Station](docs/screenshot-mobile-node.png) | ![Comparison](docs/screenshot-mobile-compare.png) |

## License

[PolyForm Noncommercial 1.0.0](LICENSE) — the code may only be used for noncommercial purposes.
Commercial use requires a separate paid license.
