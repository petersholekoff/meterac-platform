# MeterAC Platform

A self-hosted platform for **archiving, analyzing and visualizing** data from [meter.ac](https://meter.ac) — a network of meteorological and environmental sensor stations in Bulgaria.

![Stations](docs/screenshot-stations.png)

## Features

- **Full archive** — 90M+ 5-minute records from 232 stations plus daily aggregates since 2018 in a local SQLite database
- **Station charts** — 7 metrics × ranges 6H / 24H / 7D / 30D / 6M / 1Y / 10Y, automatically falling back to daily aggregates
- **Comparison** — up to 4 stations on one chart (overlay with legend)
- **Map** — all stations with status filters (active / online / offline)
- **Cameras** — active cameras only (seen within the last 14 days), with poster frame and video
- **Interpolated maps** — temperature, humidity, pressure, PM2.5 and radiation (IDW, clipped to Bulgaria's border)
- **Timelapse** — the last 24 hours of the selected map, with exact date and time, playback and slider
- **AQI** — European air quality index with PM2.5/PM10 colors
- **Data quality** — 30d uptime, period coverage, number and longest missing gap
- **Interface** — dark/light theme, Bulgarian/English, mobile navigation
- **PWA** — installable on mobile, with an offline shell
- **REST API** with OpenAPI documentation at `/api/docs`
- **CSV export** of charts

## Stack

| Layer | Technology |
|---|---|
| Database | SQLite (WAL) |
| Ingest worker | Node.js (ESM), streaming CSV parsing |
| API | Fastify |
| Frontend | React + Vite + Tailwind CSS + ECharts + Leaflet |
| Monorepo | npm workspaces |
| Tests / CI | `node --test` + GitHub Actions |

## Project layout

```
meterac-platform/
├── packages/core/   # SQLite schema, meter.ac client, parsers, formulas (Psea, Tdew)
├── apps/ingest/     # worker: current / daily / backfill / cameras / serve
├── apps/api/        # REST API (Fastify) + serves the web build
└── apps/web/        # React interface (i18n, PWA, map, charts)
```

## Getting started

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
npm run dev:api                       # http://127.0.0.1:8787 (API + built interface)
npm run dev:web                       # http://127.0.0.1:5173 (dev mode with HMR)

# continuous updates (current every 5 min, daily every 24 h, cameras every 6 h)
npm run ingest -- serve
```

The database is stored in `data/meterac.db` (can be changed with `METERAC_DB`).

## API

```
GET /api/health
GET /api/summary
GET /api/nodes
GET /api/nodes/:id
GET /api/nodes/:id/series?metric=t|dew|p|p_raw|rh|pm25|pm10|cpm&res=raw|daily&from=&to=
GET /api/nodes/:id/quality?from=&to=
GET /api/timelapse?hours=24&metric=t|rh|p|pm25|cpm
GET /api/cameras
GET /api/openapi.json
```

Human-readable documentation: `/api/docs`.

The API has a global rate limit (600 requests/min per IP), stricter limits for `/api/timelapse` (60/min) and `/api/nodes/:id/series` (180/min), as well as security headers via `@fastify/helmet` (CSP, HSTS, X-Content-Type-Options, etc.).

## Deployment

Deployment-specific settings (public URL, backup directory, webhook URLs) are kept outside the repository:

- `meterac-api.service` (systemd) starts the API automatically on boot
- Tailscale Funnel provides the public HTTPS address (`tailscale funnel 8787`); the origin used in OG tags and OpenAPI is derived at runtime from the incoming request, so no deployment hostname is committed
- cron updates the data: current every 5 min, daily at 02:15, cameras every 6 h
- cron retries failed backfills at 04:15 (`backfill-retry`; does nothing when there are no failures)
- Wrapper script: `scripts/cron-ingest.sh`
- cron makes a daily database backup at 03:30 (`scripts/backup-db.sh`): online SQLite backup → local `quick_check` → zstd archive + sha256, keeping the last 7 days; the target directory is configured with `METERAC_BACKUP_DIR` (may be placed in the gitignored `data/backup.env`, loaded by the wrapper)
- cron checks API health every 15 min (`scripts/health-check.sh`): `/api/health` checks the DB, the freshness of the last `current` ingest (≤15 min, status `ok`) and free disk space; logs to `data/health.log` (sends a notification when `METERAC_ALERT_WEBHOOK` is set)

## Data sources

- `https://meter.ac/gs/nodes/html/current.html` — current values for all stations
- `https://meter.ac/gs/nodes/{ID}/daily.txt` — daily aggregates
- `https://meter.ac/gs/nodes/{ID}/data.raw.php` — full history (~5 min resolution)
- `https://meter.ac/gs/metadata/nodes.csv` — metadata (coordinates, altitude, sensors)

The meter.ac server does not support `Range`/query filters, so raw files are downloaded in full and cached locally.

## Screenshots

**Desktop**

| Stations | Map |
|---|---|
| ![Stations](docs/screenshot-stations.png) | ![Map](docs/screenshot-map.png) |

| Station with chart | Comparison |
|---|---|
| ![Station](docs/screenshot-node.png) | ![Comparison](docs/screenshot-compare.png) |

| Cameras | About meter.ac |
|---|---|
| ![Cameras](docs/screenshot-cameras.png) | ![About meter.ac](docs/screenshot-about.png) |

| Temperature map | Timelapse (24 h) |
|---|---|
| ![Temperature](docs/screenshot-temperature.png) | ![Timelapse](docs/screenshot-timelapse.png) |

**Mobile**

| Stations | Map | Station | Comparison |
|---|---|---|---|
| ![Stations](docs/screenshot-mobile.png) | ![Map](docs/screenshot-mobile-map.png) | ![Station](docs/screenshot-mobile-node.png) | ![Comparison](docs/screenshot-mobile-compare.png) |

## License

[PolyForm Noncommercial 1.0.0](LICENSE) — the code may only be used for noncommercial purposes.
Commercial use requires a separate paid license.
