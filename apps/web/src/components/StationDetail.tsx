import { useEffect, useState } from 'react';
import type { NodeDetail, Quality, SeriesResponse } from '../types';
import { fetchNode, fetchQuality, fetchSeries } from '../api';
import { METRICS, RANGES, type RangeKey } from '../metrics';
import { fmt0, fmt1, fmtDateTime, fmtDuration, pct } from '../format';
import { AQI_LEVELS, pm25Level } from '../aqi';
import { useI18n } from '../i18n';
import { LineChart, type ChartSeries } from './LineChart';
import { ClimateCard } from './ClimateCard';
import { AqiCalendar } from './AqiCalendar';
import { downloadCsv } from '../csv';
import { readHashParams, updateHashParams } from '../router';

interface Props {
  id: string;
  favorite: boolean;
  onStar: () => void;
  onBack: () => void;
}

type OverlayKey = 'none' | 'yesterday' | 'week';

export function StationDetail({ id, favorite, onStar, onBack }: Props) {
  const { t, locale } = useI18n();
  const [initialParams] = useState(() => readHashParams());
  const [node, setNode] = useState<NodeDetail | null>(null);
  const [metric, setMetric] = useState(() => {
    const m = initialParams.get('metric');
    return m && METRICS.some((x) => x.key === m) ? m : 't';
  });
  const [range, setRange] = useState<RangeKey>(() => {
    const r = initialParams.get('range');
    return r && RANGES.some((x) => x.key === r) ? (r as RangeKey) : '24H';
  });
  const [overlay, setOverlay] = useState<OverlayKey>(() => {
    const o = initialParams.get('overlay');
    return o === 'yesterday' || o === 'week' ? o : 'none';
  });
  const [series, setSeries] = useState<SeriesResponse | null>(null);
  const [overlaySeries, setOverlaySeries] = useState<SeriesResponse | null>(null);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Споделяеми URL параметри: метрика, период и overlay.
  useEffect(() => {
    updateHashParams(`/node/${id}`, {
      metric: metric === 't' ? undefined : metric,
      range: range === '24H' ? undefined : range,
      overlay: overlay === 'none' ? undefined : overlay
    });
  }, [id, metric, range, overlay]);

  useEffect(() => {
    let cancelled = false;
    setNode(null);
    setError(null);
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
    setOverlaySeries(null);

    const rangeDef = RANGES.find((r) => r.key === range)!;
    const to = Date.now();
    const from = to - rangeDef.ms;
    const offsetMs =
      overlay === 'yesterday' ? 86_400_000 : overlay === 'week' ? 7 * 86_400_000 : 0;

    const load = async (fromMs: number, toMs: number): Promise<SeriesResponse> => {
      if (rangeDef.preferRaw) {
        const raw = await fetchSeries(id, metric, 'raw', fromMs, toMs);
        if (raw.points.length) return raw;
      }
      return fetchSeries(id, metric, 'daily', fromMs, toMs);
    };

    (async () => {
      const main = await load(from, to);
      if (cancelled) return;
      setSeries(main);
      if (offsetMs) {
        try {
          let ov = await load(from - offsetMs, to - offsetMs);
          // Ако overlay-ът е с друга резолюция от основната линия, напасваме я.
          if (ov.resolution !== main.resolution) {
            ov = await fetchSeries(
              id,
              metric,
              main.resolution,
              from - offsetMs,
              to - offsetMs
            );
          }
          if (!cancelled) {
            setOverlaySeries({
              ...ov,
              points: ov.points.map(([x, y]) => [x + offsetMs, y])
            });
          }
        } catch {
          /* overlay-ът е по избор — при грешка просто не се показва */
        }
      }
      if (!cancelled) setLoading(false);
    })().catch((e: unknown) => {
      if (!cancelled) {
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [id, metric, range, overlay]);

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
  const flags = node?.quality_flags ?? [];
  const flagsText = flags.map((f) => t('flag.' + f)).join(', ');
  // Твърдо невалидни стойности (извън физичните граници) крият плочките;
  // при меки предупреждения (скок, заседнал сензор, outlier и т.н.) стойностите се показват.
  const hardSuspect = node?.suspect === 1 && flags.includes('range');
  const softSuspect = node?.suspect === 1 && !hardSuspect;
  const hasOverlay = overlay !== 'none' && !!overlaySeries && overlaySeries.points.length > 0;
  const chartSeries: ChartSeries[] = series
    ? [
        { name: t('metric.' + metric), color: metricDef.color, points: series.points },
        ...(hasOverlay && overlaySeries
          ? [
              {
                name:
                  overlay === 'yesterday'
                    ? t('detail.overlayYesterday')
                    : t('detail.overlayWeek'),
                color: '#94A3B8',
                points: overlaySeries.points,
                dashed: true
              }
            ]
          : [])
      ]
    : [];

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

      {hardSuspect ? (
        <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-500">
          ⚠ {t('detail.suspect')}
          {flagsText ? ` (${flagsText})` : ''}
        </p>
      ) : (
        <>
          {softSuspect && (
            <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-500">
              ⚠ {t('detail.suspectSoft')}
              {flagsText ? ` (${flagsText})` : ''}
            </p>
          )}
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
              onClick={() =>
                series && exportCsv(id, metric, range, series, overlay, overlaySeries)
              }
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

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-subtle">{t('detail.overlay')}:</span>
          {(['none', 'yesterday', 'week'] as const).map((o) => (
            <Chip key={o} active={overlay === o} onClick={() => setOverlay(o)}>
              {o === 'none'
                ? t('detail.overlayNone')
                : o === 'yesterday'
                  ? t('detail.overlayYesterday')
                  : t('detail.overlayWeek')}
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
              series={chartSeries}
              unit={metricDef.unit}
              decimals={metricDef.decimals}
              showLegend={hasOverlay}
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

      <ClimateCard nodeId={id} />
      <AqiCalendar nodeId={id} />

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
              <Mini
                label={t('detail.longestGap')}
                value={fmtDuration(quality.gaps.longestMs, locale)}
              />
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

function exportCsv(
  nodeId: string,
  metric: string,
  range: string,
  series: SeriesResponse,
  overlay: OverlayKey,
  overlaySeries: SeriesResponse | null
) {
  const hasOverlay = overlay !== 'none' && !!overlaySeries && overlaySeries.points.length > 0;
  if (hasOverlay && overlaySeries) {
    const offsetMs = overlay === 'yesterday' ? 86_400_000 : 7 * 86_400_000;
    const label = overlay === 'yesterday' ? 'yesterday' : 'week_ago';
    const rows: (string | number)[][] = [
      ...series.points.map(([t, v]) => [metric, new Date(t).toISOString(), v]),
      // overlay точките са отместени за показване върху текущия график — връщаме реалното време
      ...overlaySeries.points.map(([t, v]) => [label, new Date(t - offsetMs).toISOString(), v])
    ];
    downloadCsv(`${nodeId}_${metric}_${range}_vs_${overlay}.csv`, ['series', 'time_iso', 'value'], rows);
  } else {
    downloadCsv(
      `${nodeId}_${metric}_${range}.csv`,
      ['time_iso', 'value'],
      series.points.map(([t, v]) => [new Date(t).toISOString(), v])
    );
  }
}
