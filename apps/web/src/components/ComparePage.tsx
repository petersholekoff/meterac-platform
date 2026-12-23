import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApiNode } from '../types';
import { fetchSeries } from '../api';
import { METRICS, RANGES, type RangeKey } from '../metrics';
import { useI18n } from '../i18n';
import { LineChart, type ChartSeries } from './LineChart';

const COLORS = ['#D946EF', '#8B5CF6', '#34D399', '#FB923C'];
const MAX_STATIONS = 4;

interface Props {
  nodes: ApiNode[];
  favorites: string[];
}

export function ComparePage({ nodes, favorites }: Props) {
  const { t, locale } = useI18n();
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [metric, setMetric] = useState('t');
  const [range, setRange] = useState<RangeKey>('7D');
  const [results, setResults] = useState<Record<string, [number, number][]>>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current || nodes.length === 0) return;
    initialized.current = true;
    const favs = favorites
      .filter((id) => nodes.some((n) => n.id === id))
      .slice(0, MAX_STATIONS);
    setSelected(favs.length ? favs : [nodes[0].id]);
  }, [nodes, favorites]);

  useEffect(() => {
    if (!selected.length) {
      setResults({});
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    const rangeDef = RANGES.find((r) => r.key === range)!;
    const to = Date.now();
    const from = to - rangeDef.ms;

    (async () => {
      const entries = await Promise.all(
        selected.map(async (id) => {
          try {
            if (rangeDef.preferRaw) {
              const raw = await fetchSeries(id, metric, 'raw', from, to);
              if (raw.points.length) return [id, raw.points] as const;
            }
            const daily = await fetchSeries(id, metric, 'daily', from, to);
            return [id, daily.points] as const;
          } catch (e) {
            if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e));
            return [id, [] as [number, number][]] as const;
          }
        })
      );
      if (!cancelled) {
        setResults(Object.fromEntries(entries));
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selected, metric, range]);

  const nameOf = (id: string) => nodes.find((n) => n.id === id)?.name ?? id;
  const metricDef = METRICS.find((m) => m.key === metric)!;

  const chartSeries: ChartSeries[] = selected.map((id, i) => ({
    name: nameOf(id),
    color: COLORS[i % COLORS.length],
    points: results[id] ?? []
  }));

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return nodes
      .filter((n) => !selected.includes(n.id))
      .filter((n) => n.name.toLowerCase().includes(q) || n.id.toLowerCase().includes(q))
      .slice(0, 8);
  }, [nodes, query, selected]);

  const hasData = chartSeries.some((s) => s.points.length > 0);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line/50 bg-card p-4">
        <h2 className="font-semibold">{t('compare.title')}</h2>
        <p className="text-xs text-muted">{t('compare.hint', { n: MAX_STATIONS })}</p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {selected.map((id, i) => (
            <span
              key={id}
              className="flex items-center gap-1.5 rounded-full border border-line/70 bg-alt py-1 pl-2.5 pr-1 text-xs font-semibold"
            >
              <i
                className="h-2 w-2 rounded-full"
                style={{ background: COLORS[i % COLORS.length] }}
              />
              {nameOf(id)}
              <button
                onClick={() => setSelected(selected.filter((x) => x !== id))}
                className="rounded-full px-1.5 text-subtle hover:text-ink"
                aria-label={t('compare.remove', { name: nameOf(id) })}
              >
                ✕
              </button>
            </span>
          ))}
        </div>

        {selected.length < MAX_STATIONS && (
          <div className="relative mt-3 max-w-md">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('compare.add')}
              className="w-full rounded-xl border border-line/70 bg-alt px-4 py-2 text-sm text-ink placeholder-subtle outline-none transition focus:border-magenta/60"
            />
            {matches.length > 0 && (
              <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-line/70 bg-card p-1 shadow-xl">
                {matches.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => {
                      setSelected([...selected, n.id]);
                      setQuery('');
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-alt"
                  >
                    <span className="flex items-center gap-2">
                      <i
                        className={`h-2 w-2 rounded-full ${
                          n.active === 1
                            ? 'bg-emerald-400'
                            : n.online === 1
                              ? 'bg-yellow-400'
                              : 'bg-subtle'
                        }`}
                      />
                      {n.name}
                    </span>
                    <span className="text-xs text-subtle">{n.id}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-line/50 bg-card p-4">
        <div className="flex flex-wrap gap-2">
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
          {selected.length === 0 ? (
            <Center>{t('compare.pickOne')}</Center>
          ) : loading ? (
            <Center>{t('common.loading')}</Center>
          ) : hasData ? (
            <LineChart
              series={chartSeries}
              unit={metricDef.unit}
              decimals={metricDef.decimals}
              showLegend
              locale={locale}
            />
          ) : (
            <Center>{loadError ? `${t('common.error')}: ${loadError}` : t('compare.noDataAll')}</Center>
          )}
        </div>

        {selected.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line/40 pt-3 text-xs">
            {selected.map((id, i) => {
              const count = results[id]?.length ?? 0;
              return (
                <span key={id} className="flex items-center gap-1.5">
                  <i
                    className="h-2 w-2 rounded-full"
                    style={{ background: COLORS[i % COLORS.length] }}
                  />
                  <span className="text-ink">{nameOf(id)}</span>
                  <span
                    className={count ? 'text-subtle' : 'text-amber-500'}
                    title={count ? undefined : t('compare.noDataTitle')}
                  >
                    {count ? t('common.points', { n: count }) : t('compare.noData')}
                  </span>
                </span>
              );
            })}
          </div>
        )}
      </div>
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
