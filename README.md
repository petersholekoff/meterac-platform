# MeterAC Platform

Локална платформа за **архив, анализ и визуализация** на данните от [meter.ac](https://meter.ac) — мрежа от метеорологични и екологични сензорни станции в България.

Публична инсталация: **https://meterac.example/**

![Станции](docs/screenshot-stations.png)

## Функции

- **Пълен архив** — 90+ млн. 5-минутни записа от 232 станции + дневни агрегати от 2018 г. в собствена SQLite база
- **Графики по станция** — 7 метрики × периоди 6H / 24H / 7D / 30D / 6M / 1Y / 10Y, с автоматично падане към дневни агрегати
- **Сравнение** — до 4 станции в една графика (overlay с легенда)
- **Карта** — всички станции с филтри по статус (активни / онлайн / офлайн)
- **Камери** — само активните (до 14 дни), с постер кадър и видео
- **Интерполирани карти** — температура, влажност, налягане, PM2.5 и радиация (IDW, изрязани по границата на България)
- **Таймлапс** — последните 24 ч от избраната карта, с точна дата и час, плейбек и слайдер
- **AQI** — европейски индекс за качество на въздуха с цветове за PM2.5/PM10
- **Качество на данните** — uptime 30d, покритие за период, брой и най-дълга липсваща дупка
- **Интерфейс** — тъмна/светла тема, български/английски, мобилна навигация
- **PWA** — инсталируема на телефон, с офлайн shell
- **REST API** с OpenAPI документация на `/api/docs`
- **CSV експорт** на графиката

## Стек

| Слой | Технология |
|---|---|
| База данни | SQLite (WAL) |
| Ingest worker | Node.js (ESM), потоково парсване на CSV |
| API | Fastify |
| Интерфейс | React + Vite + Tailwind CSS + ECharts + Leaflet |
| Монорепо | npm workspaces |
| Тестове / CI | `node --test` + GitHub Actions |

## Структура

```
meterac-platform/
├── packages/core/   # SQLite схема, клиент към meter.ac, парсери, формули (Psea, Tdew)
├── apps/ingest/     # worker: current / daily / backfill / cameras / serve
├── apps/api/        # REST API (Fastify) + сервиране на web build-а
└── apps/web/        # React интерфейс (i18n, PWA, карта, графики)
```

## Стартиране

```bash
npm install

# първоначално пълнене
npm run ingest -- metadata
npm run ingest -- current
npm run ingest -- daily               # дневни агрегати за всички станции
npm run ingest -- backfill            # пълна raw история за всички (няколко GB)
npm run ingest -- backfill-retry      # само неуспешните/незавършени backfill-и
npm run ingest -- cameras            # кои камери са активни

# сървъри
npm run dev:api                       # http://127.0.0.1:8787 (API + готовия интерфейс)
npm run dev:web                       # http://127.0.0.1:5173 (dev режим с HMR)

# непрекъснато обновяване (current на 5 мин, daily на 24 ч, камери на 6 ч)
npm run ingest -- serve
```

Базата е SQLite във `data/meterac.db` (може да се смени с `METERAC_DB`).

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

Човешки четирима документация: `/api/docs`.

API-то има глобален rate limit (600 заявки/мин. на IP), по-строги лимити за `/api/timelapse` (60/мин.) и `/api/nodes/:id/series` (180/мин.), както и security headers чрез `@fastify/helmet` (CSP, HSTS, X-Content-Type-Options и др.).

## Деплой (тази машина)

- `meterac-api.service` (systemd) стартира API-то автоматично при boot
- Tailscale Funnel дава публичния HTTPS адрес (`tailscale funnel 8787`)
- cron обновява данните: current на 5 мин, daily в 02:15, камери на 6 ч
- cron проверява за неуспешни backfill-и в 04:15 и ги повторя (`backfill-retry`; при липса на грешки не прави нищо)
- Скрипт-обвивка: `scripts/cron-ingest.sh`
- cron прави дневен backup на базата в 03:30 (`scripts/backup-db.sh`): онлайн SQLite backup → локален `quick_check` → zstd архив + sha256, пази последните 7 дни; целевата директория се задава с `METERAC_BACKUP_DIR` (може в gitignore-натия `data/backup.env`, който wrapper-ът зарежда)
- cron проверява здравето на API-то на 15 мин (`scripts/health-check.sh`): `/api/health` проверява DB, свежестта на последния `current` ingest (≤15 мин, статус `ok`) и свободното място на диска; логва в `data/health.log` (при `METERAC_ALERT_WEBHOOK` праща и известие)

## Източници на данни

- `https://meter.ac/gs/nodes/html/current.html` — текущи стойности за всички станции
- `https://meter.ac/gs/nodes/{ID}/daily.txt` — дневни агрегати
- `https://meter.ac/gs/nodes/{ID}/data.raw.php` — пълна история (~5 мин. резолюция)
- `https://meter.ac/gs/metadata/nodes.csv` — метаданни (координати, надм. височина, сензори)

Сървърът на meter.ac не поддържа `Range`/query филтри, затова raw файловете се теглят цели и се кешират локално.

## Скриншоти

**Desktop**

| Списък | Карта |
|---|---|
| ![Станции](docs/screenshot-stations.png) | ![Карта](docs/screenshot-map.png) |

| Станция с графика | Сравнение |
|---|---|
| ![Станция](docs/screenshot-node.png) | ![Сравнение](docs/screenshot-compare.png) |

| Камери | За meter.ac |
|---|---|
| ![Камери](docs/screenshot-cameras.png) | ![За meter.ac](docs/screenshot-about.png) |

| Температурна карта | Таймлапс (24 ч) |
|---|---|
| ![Температура](docs/screenshot-temperature.png) | ![Таймлапс](docs/screenshot-timelapse.png) |

**Mobile**

| Станции | Карта | Станция | Сравнение |
|---|---|---|---|
| ![Станции](docs/screenshot-mobile.png) | ![Карта](docs/screenshot-mobile-map.png) | ![Станция](docs/screenshot-mobile-node.png) | ![Сравнение](docs/screenshot-mobile-compare.png) |

## Лиценз

[PolyForm Noncommercial 1.0.0](LICENSE) — кодът може да се ползва само за некомерсиални цели.
За комерсиална употреба е нужен отделен платен лиценз.
