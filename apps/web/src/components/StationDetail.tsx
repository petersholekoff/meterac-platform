import { useEffect, useState } from 'react';
import type { NodeDetail, Quality, SeriesResponse } from '../types';
import { fetchNode, fetchQuality, fetchSeries } from '../api';
import { METRICS, RANGES, type RangeKey } from '../metrics';
import { fmt0, fmt1, fmtDateTime, fmtDuration, pct } from '../format';
import { AQI_LEVELS, pm10Level, pm25Level } from '../aqi';
import { useI18n } from '../i18n';
import { LineChart } from './LineChart';

interface Props {
  id: string;
  favorite: boolean;
  onStar: () => void;
  onBack: () => void;
}

export function StationDetail({ id, favorite, onStar, onBack }: Props) {
  const { t, locale } = useI18n();
  const [node, setNode] = useState<NodeDetail | null>(null);
  const [metric, setMetric] = useState('t');
  const [range, setRange] = useState<RangeKey>('24H');
  const [series, setSeries] = useState<SeriesResponse | null>(null);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchNode(id)
      .then((n) => {
        if (!cancelled) setNode(n);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSeries(null);

    const rangeDef = RANGES.find((r) => r.key === range)!;
    const to = Date.now();
    const from = to - rangeDef.ms;

    (async () => {
      if (rangeDef.preferRaw) {
        const raw = await fetchSeries(id, metric, 'raw', from, to);
        if (raw.points.length) {
          if (!cancelled) {
            setSeries(raw);
            setLoading(false);
          }
          return;
        }
      }
      const daily = await fetchSeries(id, metric, 'daily', from, to);
      if (!cancelled) {
        setSeries(daily);
        setLoading(false);
      }
    })().catch((e: unknown) => {
      if (!cancelled) {
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [id, metric, range]);

  useEffect(() => {
    let cancelled = false;
    const rangeDef = RANGES.find((r) => r.key === range)!;
    const to = Date.now();
    setQuality(null);
    fetchQuality(id, to - rangeDef.ms, to)
      .then((q) => {
        if (!cancelled) setQuality(q);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, range]);

  const metricDef = METRICS.find((m) => m.key === metric)!;
  const isShortRange = range === '6H' || range === '24H' || range === '7D';
  const pm25 = pm25Level(node?.pm25);
  const pm10 = pm10Level(node?.pm10);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <button
          onClick={onBack}
          className="rounded-xl border border-line/70 bg-alt px-3 py-2 text-sm text-muted transition hover:text-ink"
        >
          ← {t('common.back')}
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold">{node?.name ?? id}</h2>
          <p className="truncate text-xs text-muted">
            {id}
            {node?.location ? ` · ${node.location}` : ''}
            {node?.altitude != null ? ` · ${Math.round(node.altitude)} m` : ''}
          </p>
        </div>
        <button
          onClick={onStar}
          className={`text-2xl leading-none transition ${
            favorite ? 'text-yellow-400' : 'text-subtle hover:text-ink'
          }`}
          aria-label={favorite ? t('common.favoriteRemove') : t('common.favoriteAdd')}
        >
          {favorite ? '★' : '☆'}
        </button>
      </div>

      {node?.suspect === 1 ? (
        <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-500">
          ⚠ {t('detail.suspect')}
          {node.quality_flags?.length
            ? ` (${node.quality_flags.map((f) => t('flag.' + f)).join(', ')})`
            : ''}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Tile label={t('metric.t')} value={`${fmt1(node?.t)} °C`} color="#FF8A65" />
            <Tile label={t('metric.dew')} value={`${fmt1(node?.dew)} °C`} color="#FACC15" />
            <Tile label={t('metric.p')} value={`${fmt1(node?.p_sea)} hPa`} color="#C084FC" />
            <Tile label={t('metric.p_raw')} value={`${fmt1(node?.p_raw)} hPa`} color="#C084FC" />
            <Tile label={t('metric.rh')} value={`${fmt0(node?.rh)} %`} color="#38BDF8" />
            <Tile
              label={t('metric.pm25')}
              value={`${fmt0(node?.pm25)} µg/m³`}
              color={pm25?.color ?? '#34D399'}
              badge={pm25 ? t('aqi.' + pm25.key) : undefined}
            />
            <Tile
              label={t('metric.pm10')}
              value={`${fmt0(node?.pm10)} µg/m³`}
              color={pm10?.color ?? '#FB923C'}
              badge={pm10 ? t('aqi.' + pm10.key) : undefined}
            />
            <Tile label={t('metric.cpm')} value={`${fmt0(node?.cpm)} CPM`} color="#A3E635" />
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[10px] text-subtle">
            <span>AQI:</span>
            {AQI_LEVELS.map((l) => (
              <span key={l.key} className="flex items-center gap-1">
                <i
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{ background: l.color }}
                />
                {t('aqi.' + l.key)}
              </span>
            ))}
          </div>
        </>
      )}

      <div className="rounded-2xl border border-line/50 bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">{t('detail.chart')}</h3>
          <div className="flex items-center gap-2">
            <span className="text-xs text-subtle">
              {series
                ? `${t('common.points', { n: series.points.length })} · ${
                    series.resolution === 'raw' ? t('detail.raw5min') : t('detail.dailyAgg')
                  }`
                : ''}
            </span>
            <button
              onClick={() => series && exportCsv(id, metric, range, series.points)}
              disabled={!series?.points.length}
              className="rounded-lg border border-line/70 bg-alt px-2 py-1 text-[11px] font-semibold text-muted transition hover:text-ink disabled:opacity-40"
              title={t('detail.csvTitle')}
            >
              CSV
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {METRICS.map((m) => (
            <Chip key={m.key} active={m.key === metric} onClick={() => setMetric(m.key)}>
              {t('metric.' + m.key)}
            </Chip>
          ))}
        </div>

        <div className="mt-2 flex flex-wrap gap-2">
          {RANGES.map((r) => (
            <Chip key={r.key} active={r.key === range} onClick={() => setRange(r.key)}>
              {r.label}
            </Chip>
          ))}
        </div>

        <div className="mt-4">
          {loading ? (
            <Center>{t('common.loading')}</Center>
          ) : error ? (
            <Center>
              <span className="text-red-300">{error}</span>
            </Center>
          ) : series && series.points.length > 0 ? (
            <LineChart
              series={[
                { name: t('metric.' + metric), color: metricDef.color, points: series.points }
              ]}
              unit={metricDef.unit}
              decimals={metricDef.decimals}
              locale={locale}
            />
          ) : (
            <Center>{t('common.noData')}</Center>
          )}
        </div>

        <p className="mt-2 text-xs text-subtle">
          {isShortRange ? t('detail.shortRangeNote') : t('detail.longRangeNote')}
        </p>
      </div>

      <div className="rounded-2xl border border-line/50 bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted">{t('detail.quality', { range })}</p>
          {quality && (
            <span
              className={`text-xs font-bold ${
                quality.raw.coverage >= 0.9 ? 'text-emerald-500' : 'text-amber-500'
              }`}
            >
              {t('detail.coverage', { p: pct(quality.raw.coverage) })}
            </span>
          )}
        </div>
        {quality ? (
          <>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Mini
                label={t('detail.uptime30')}
                value={node?.uptime30 != null ? `${fmt0(node.uptime30)}%` : '—'}
              />
              <Mini label={t('detail.gaps')} value={String(quality.gaps.count)} />
              <Mini label={t('detail.longestGap')} value={fmtDuration(quality.gaps.longestMs)} />
              <Mini label={t('detail.dailyRecords')} value={String(quality.daily.points)} />
            </div>
            {quality.raw.coverage < 0.9 && (
              <p className="mt-2 text-xs text-amber-500">{t('detail.missingWarning')}</p>
            )}
          </>
        ) : (
          <p className="mt-2 text-xs text-subtle">{t('detail.calculating')}</p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-line/50 bg-card p-4">
          <p className="text-xs text-muted">{t('detail.dailyData')}</p>
          <p className="mt-1 font-semibold">
            {t('detail.days', { n: node?.daily.n ?? 0 })}
          </p>
          <p className="text-xs text-subtle">
            {node?.daily.first ?? '—'} → {node?.daily.last ?? '—'}
          </p>
        </div>
        <div className="rounded-2xl border border-line/50 bg-card p-4">
          <p className="text-xs text-muted">{t('detail.rawArchive')}</p>
          <p className="mt-1 font-semibold">
            {node?.backfill?.status === 'done'
              ? t('detail.rows', { n: (node.backfill.rows ?? 0).toLocaleString(locale) })
              : t('detail.noRaw')}
          </p>
          <p className="text-xs text-subtle">
            {node?.backfill?.downloaded_at
              ? t('detail.downloaded', { date: fmtDateTime(node.backfill.downloaded_at, locale) })
              : t('detail.downloadHint', { id })}
          </p>
        </div>
      </div>
    </div>
  );
}

function Tile({
  label,
  value,
  color,
  badge
}: {
  label: string;
  value: string;
  color: string;
  badge?: string;
}) {
  return (
    <div className="rounded-xl border border-line/50 bg-alt px-3 py-2">
      <div className="flex items-center justify-between gap-1">
        <p className="text-[11px] text-muted">{label}</p>
        {badge && (
          <span className="text-[9px] font-semibold" style={{ color }}>
            {badge}
          </span>
        )}
      </div>
      <p className="text-sm font-bold" style={{ color }}>
        {value}
      </p>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] text-muted">{label}</p>
      <p className="text-sm font-bold text-ink">{value}</p>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
        active
          ? 'border-magenta/60 bg-magenta/15 text-magenta'
          : 'border-line/70 bg-alt text-muted hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-[340px] items-center justify-center text-sm text-subtle">
      {children}
    </div>
  );
}

function exportCsv(nodeId: string, metric: string, range: string, points: [number, number][]) {
  const lines = ['time_iso,value'];
  for (const [t, v] of points) lines.push(`${new Date(t).toISOString()},${v}`);
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${nodeId}_${metric}_${range}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
