# MeterAC Platform

Локална платформа за архив и визуализация на данните от [meter.ac](https://meter.ac).

```
meterac-platform/
├── packages/core/   # общ код: база данни, клиент към meter.ac, парсери, формули
├── apps/ingest/     # worker: систематично теглене и запис в базата
├── apps/api/        # REST API (Fastify)
└── apps/web/        # интерфейс (React + Vite + Tailwind + ECharts)
```

## Стартиране

```bash
npm install

# първоначално пълнене
npm run ingest -- metadata
npm run ingest -- current
npm run ingest -- daily            # дневни агрегати за всички станции
npm run ingest -- backfill N25     # пълна raw история за избрана станция (40 MB)

# сървъри
npm run dev:api                    # http://127.0.0.1:8787
npm run dev:web                    # http://127.0.0.1:5173

# или непрекъснат ingest (current на 5 мин, daily на 24 ч)
npm run ingest -- serve
```

Базата е SQLite във `data/meterac.db` (може да се смени с `METERAC_DB`).
Raw файловете се кешират във `data/raw/`.

## Източници

- `https://meter.ac/gs/nodes/html/current.html` — текущи стойности за всички станции
- `https://meter.ac/gs/nodes/{ID}/daily.txt` — дневни агрегати от 2019
- `https://meter.ac/gs/nodes/{ID}/data.raw.php` — пълна история (~5 мин. резолюция)
- `https://meter.ac/gs/metadata/nodes.csv` — метаданни

Сървърът не поддържа `Range`/query филтри, затова raw файловете се теглят цели
и се кешират локално.

## Лиценз

[PolyForm Noncommercial 1.0.0](LICENSE) — кодът може да се ползва само за
некомерсиални цели. За комерсиална употреба е нужен отделен платен лиценз.
