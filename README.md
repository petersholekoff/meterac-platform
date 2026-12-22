# MeterAC Platform

Локална платформа за **архив, анализ и визуализация** на данните от [meter.ac](https://meter.ac) — мрежа от метеорологични и екологични сензорни станции в България.

![Станции](docs/screenshot-stations.png)

## Какво представлява

meter.ac публикува данни само като файлове (HTML/CSV), без API и без филтри по период. Тази платформа ги изтегля систематично, съхранява ги в собствена база и предоставя бърз интерфейс за разглеждане на цялата история.

- **Пълен архив** — цялата raw история (~94 млн. 5-минутни записа от 232 станции) + дневни агрегати от 2018 г.
- **Визуализация** — интерактивни графики по станция, метрика и период (6H → 10Y)
- **Карта** — всички станции с текущи стойности и търсене
- **Камери** — активните камери на станциите с видео
- **REST API** — JSON достъп до всички данни, подходящ и за мобилно приложение

## Стек

| Слой | Технология |
|---|---|
| База данни | SQLite (WAL) |
| Ingest worker | Node.js (ESM), потоково парсване на CSV |
| API | Fastify |
| Интерфейс | React + Vite + Tailwind CSS + ECharts + Leaflet |
| Монорепо | npm workspaces |

## Структура

```
meterac-platform/
├── packages/core/   # SQLite схема, клиент към meter.ac, парсери, формули (Psea, Tdew)
├── apps/ingest/     # worker: current / daily / backfill / cameras / serve
├── apps/api/        # REST API (Fastify)
└── apps/web/        # React интерфейс
```

## Стартиране

```bash
npm install

# първоначално пълнене
npm run ingest -- metadata
npm run ingest -- current
npm run ingest -- daily               # дневни агрегати за всички станции
npm run ingest -- backfill            # пълна raw история за всички (няколко GB)

# сървъри
npm run dev:api                       # http://127.0.0.1:8787
npm run dev:web                       # http://127.0.0.1:5173

# непрекъснато обновяване (current на 5 мин, daily на 24 ч, камери на 6 ч)
npm run ingest -- serve
```

Базата е SQLite във `data/meterac.db` (може да се смени с `METERAC_DB`).

## API

```
GET /api/summary
GET /api/nodes
GET /api/nodes/:id
GET /api/nodes/:id/series?metric=t|dew|p|p_raw|rh|pm25|pm10|cpm&res=raw|daily&from=&to=
GET /api/cameras
```

## Източници на данни

- `https://meter.ac/gs/nodes/html/current.html` — текущи стойности за всички станции
- `https://meter.ac/gs/nodes/{ID}/daily.txt` — дневни агрегати
- `https://meter.ac/gs/nodes/{ID}/data.raw.php` — пълна история (~5 мин. резолюция)
- `https://meter.ac/gs/metadata/nodes.csv` — метаданни (координати, надм. височина, сензори)

Сървърът на meter.ac не поддържа `Range`/query филтри, затова raw файловете се теглят цели и се кешират локално.

## Скриншоти

| Станция с графика | Карта |
|---|---|
| ![Станция](docs/screenshot-node.png) | ![Карта](docs/screenshot-map.png) |

## Лиценз

[PolyForm Noncommercial 1.0.0](LICENSE) — кодът може да се ползва само за некомерсиални цели.
За комерсиална употреба е нужен отделен платен лиценз.
