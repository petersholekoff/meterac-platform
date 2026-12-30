import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AdminSuspectDetail,
  AdminSuspectHistory,
  AdminSuspectsResponse,
  ReadingRow
} from '../types';
import {
  fetchAdminSuspectDetail,
  fetchAdminSuspectHistory,
  fetchAdminSuspects
} from '../api';
import { fmt0, fmt1, fmtDateTime, fmtDuration } from '../format';
import { useI18n } from '../i18n';
import { navigate, readHashParams } from '../router';
import { downloadCsv } from '../csv';

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AdminSuspects() {
  const { t, locale } = useI18n();
  const [data, setData] = useState<AdminSuspectsResponse | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [flagFilter, setFlagFilter] = useState<string | null>(null);
  const [severity, setSeverity] = useState<'all' | 'hard' | 'soft'>(() => {
    const s = readHashParams().get('severity');
    return s === 'hard' || s === 'soft' ? s : 'all';
  });
  const [histHours, setHistHours] = useState(24);
  const [history, setHistory] = useState<AdminSuspectHistory | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminSuspectDetail | null>(null);
  const [detailError, setDetailError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetchAdminSuspects();
      setData(d);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async (hours: number) => {
    try {
      setHistory(await fetchAdminSuspectHistory(hours));
    } catch {
      /* историята не е критична */
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    loadHistory(histHours);
  }, [loadHistory, histHours]);

  const openDetail = (id: string) => {
    setDetailId(id);
    setDetail(null);
    setDetailError(false);
    fetchAdminSuspectDetail(id)
      .then(setDetail)
      .catch(() => setDetailError(true));
  };

  const closeDetail = () => {
    setDetailId(null);
    setDetail(null);
    setDetailError(false);
  };

  const suspects = data?.suspects ?? [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return suspects.filter((s) => {
      if (severity !== 'all' && s.severity !== severity) return false;
      if (flagFilter && !s.quality_flags.includes(flagFilter)) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        String(s.name ?? '').toLowerCase().includes(q) ||
        String(s.location ?? '').toLowerCase().includes(q)
      );
    });
  }, [suspects, query, flagFilter, severity]);

  const exportCsv = () => {
    if (!data) return;
    const rows = data.suspects.map((s) => [
      s.id,
      s.name,
      s.location ?? '',
      s.lat ?? '',
      s.lon ?? '',
      s.altitude ?? '',
      s.severity,
      s.quality_flags.join('|'),
      s.affected_metrics.join('|'),
      s.t ?? '',
      s.dew ?? '',
      s.rh ?? '',
      s.p_raw ?? '',
      s.p_sea ?? '',
      s.pm25 ?? '',
      s.cpm ?? '',
      s.last_ts ? new Date(s.last_ts).toISOString() : ''
    ]);
    downloadCsv(
      'meterac_suspects.csv',
      [
        'id',
        'name',
        'location',
        'lat',
        'lon',
        'altitude',
        'severity',
        'quality_flags',
        'affected_metrics',
        't',
        'dew',
        'rh',
        'p_raw',
        'p_sea',
        'pm25',
        'cpm',
        'last_ts'
      ],
      rows
    );
  };

  if (!data) {
    return (
      <p className="py-10 text-center text-sm text-subtle">
        {error ? t('admin.suspects.error') : t('common.loading')}
      </p>
    );
  }

  const flagEntries = Object.entries(data.summary.byFlag).sort((a, b) => b[1] - a[1]);
  const chip = (active: boolean) =>
    `rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
      active
        ? 'border-magenta/60 bg-magenta/15 text-magenta'
        : 'border-line/70 bg-alt text-muted hover:text-ink'
    }`;

  // SVG графика на броя съмнителни станции във времето.
  const pts = history?.counts ?? [];
  const maxTotal = Math.max(1, ...pts.map((p) => p.total));
  const line = pts.map((p, i) => {
    const x = pts.length > 1 ? (i / (pts.length - 1)) * 100 : 0;
    const y = 30 - (p.total / maxTotal) * 26;
    return [x, y] as const;
  });
  const lineStr = line.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const areaPath = line.length
    ? `M0,32 L${line.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' L')} L100,32 Z`
    : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-subtle">
          {t('admin.suspects.updatedAt', { time: fmtDateTime(data.generatedAt, locale) })}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={exportCsv}
            title={t('detail.csvTitle')}
            className="rounded-lg border border-line/70 bg-alt px-2.5 py-1 text-[11px] font-semibold text-muted transition hover:text-ink"
          >
            CSV
          </button>
          <button
            onClick={() => downloadJson('meterac_suspects.json', data)}
            className="rounded-lg border border-line/70 bg-alt px-2.5 py-1 text-[11px] font-semibold text-muted transition hover:text-ink"
          >
            JSON
          </button>
          <button
            onClick={load}
            disabled={loading}
            className="rounded-lg border border-line/70 bg-alt px-2.5 py-1 text-[11px] font-semibold text-muted transition hover:text-ink disabled:opacity-50"
          >
            {t('admin.suspects.refresh')}
          </button>
        </div>
      </div>
      {error && (
        <p className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-2.5 text-xs text-red-400">
          {t('admin.suspects.error')}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard label={t('admin.suspects.total')} value={String(data.summary.total)} />
        <SummaryCard
          label={t('admin.suspects.hard')}
          value={String(data.summary.hard)}
          color="text-red-400"
        />
        <SummaryCard
          label={t('admin.suspects.soft')}
          value={String(data.summary.soft)}
          color="text-amber-500"
        />
      </div>

      {/* История във времето */}
      <section className="rounded-2xl border border-line/50 bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">{t('admin.history.title')}</h3>
          <div className="flex gap-1">
            {[24, 168].map((h) => (
              <button
                key={h}
                onClick={() => setHistHours(h)}
                className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition ${
                  histHours === h
                    ? 'border-magenta/60 bg-magenta/15 text-magenta'
                    : 'border-line/70 bg-alt text-muted hover:text-ink'
                }`}
              >
                {t('admin.history.hours', { n: h })}
              </button>
            ))}
          </div>
        </div>
        {history ? (
          <>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <MiniStat
                label={t('admin.history.new24h')}
                value={String(history.new24h)}
                color="text-amber-500"
              />
              <MiniStat
                label={t('admin.history.avgRecovery')}
                value={
                  history.avgRecoveryMs != null
                    ? fmtDuration(history.avgRecoveryMs, locale)
                    : '—'
                }
              />
              <MiniStat
                label={t('admin.history.recoveries')}
                value={String(history.recoveries)}
                color="text-emerald-500"
              />
            </div>
            <div className="mt-3 grid gap-4 lg:grid-cols-2">
              <div>
                <p className="text-[11px] text-muted">{t('admin.history.chart')}</p>
                <svg
                  viewBox="0 0 100 32"
                  preserveAspectRatio="none"
                  className="mt-1 h-24 w-full text-magenta"
                  role="img"
                  aria-label={t('admin.history.chart')}
                >
                  {areaPath && <path d={areaPath} fill="currentColor" opacity="0.14" />}
                  {line.length > 1 && (
                    <polyline
                      points={lineStr}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                </svg>
                <div className="mt-0.5 flex justify-between text-[10px] text-subtle">
                  <span>
                    {pts[0]
                      ? new Date(pts[0].ts).toLocaleString(locale, {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit'
                        })
                      : ''}
                  </span>
                  <span>{t('admin.history.max', { n: maxTotal })}</span>
                  <span>
                    {pts.length
                      ? new Date(pts[pts.length - 1].ts).toLocaleString(locale, {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit'
                        })
                      : ''}
                  </span>
                </div>
              </div>
              <div>
                <p className="text-[11px] text-muted">{t('admin.history.events')}</p>
                {history.events.length === 0 ? (
                  <p className="mt-2 text-xs text-subtle">{t('admin.history.noEvents')}</p>
                ) : (
                  <ul className="mt-1.5 max-h-32 space-y-1 overflow-auto pr-1 text-[11px]">
                    {history.events.slice(0, 12).map((e, i) => (
                      <li key={i} className="flex flex-wrap items-center gap-1.5">
                        <span className="tabular-nums text-subtle">
                          {fmtDateTime(e.ts, locale)}
                        </span>
                        <button
                          onClick={() => e.nodeId && openDetail(e.nodeId)}
                          className="font-semibold text-ink hover:text-magenta"
                        >
                          {e.nodeId} {e.name && e.name !== e.nodeId ? e.name : ''}
                        </button>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                            e.event === 'recovered'
                              ? 'bg-emerald-400/15 text-emerald-500'
                              : e.event === 'new'
                                ? 'bg-red-400/15 text-red-400'
                                : 'bg-amber-400/15 text-amber-500'
                          }`}
                        >
                          {t('admin.history.event.' + e.event)}
                        </span>
                        {e.flags.length > 0 && (
                          <span className="text-subtle">
                            {e.flags.map((f) => t('flag.' + f)).join(', ')}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        ) : (
          <p className="mt-2 text-xs text-subtle">{t('common.loading')}</p>
        )}
      </section>

      <section className="rounded-2xl border border-line/50 bg-card p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          {t('admin.suspects.byFlag')}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button onClick={() => setFlagFilter(null)} className={chip(flagFilter === null)}>
            {t('admin.suspects.all')} ({data.summary.total})
          </button>
          {flagEntries.map(([f, n]) => (
            <button
              key={f}
              onClick={() => setFlagFilter(flagFilter === f ? null : f)}
              className={chip(flagFilter === f)}
            >
              {t('flag.' + f)} <span className="opacity-70">{n}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('admin.suspects.search')}
            aria-label={t('admin.suspects.search')}
            className="w-full rounded-xl border border-line/70 bg-alt px-3 py-2 text-sm text-ink placeholder-subtle outline-none transition focus:border-magenta/60"
          />
          <div className="flex shrink-0 flex-wrap gap-1">
            {(['all', 'hard', 'soft'] as const).map((s) => (
              <button key={s} onClick={() => setSeverity(s)} className={chip(severity === s)}>
                {s === 'all' ? t('admin.suspects.all') : t('admin.suspects.severity.' + s)}
              </button>
            ))}
          </div>
        </div>
      </section>

      {filtered.length === 0 ? (
        <p className="py-12 text-center text-sm text-subtle">
          {suspects.length === 0 ? t('admin.suspects.empty') : t('admin.suspects.noMatch')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line/50 bg-card">
          <table className="w-full min-w-[860px] text-left text-xs">
            <thead className="border-b border-line/50 text-[10px] uppercase tracking-wide text-subtle">
              <tr>
                <th className="px-4 py-2.5">{t('admin.suspects.col.station')}</th>
                <th className="px-3 py-2.5">{t('admin.suspects.col.severity')}</th>
                <th className="px-3 py-2.5">{t('admin.suspects.col.flags')}</th>
                <th className="px-3 py-2.5">{t('admin.suspects.col.affected')}</th>
                <th className="px-3 py-2.5">{t('admin.suspects.col.values')}</th>
                <th className="px-3 py-2.5">{t('admin.suspects.col.updated')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id} className="border-t border-line/30 align-top first:border-t-0">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => openDetail(s.id)}
                        className="text-left font-semibold text-ink transition hover:text-magenta"
                      >
                        {s.name}
                      </button>
                      <button
                        onClick={() => navigate(`/node/${s.id}`)}
                        title={t('admin.suspects.openStation')}
                        className="text-[10px] text-subtle transition hover:text-magenta"
                      >
                        ↗
                      </button>
                    </div>
                    <p className="text-[10px] text-subtle">
                      {s.id}
                      {s.location ? ` · ${s.location}` : ''}
                      {s.altitude != null ? ` · ${Math.round(s.altitude)} m` : ''}
                    </p>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        s.severity === 'hard'
                          ? 'bg-red-400/15 text-red-400'
                          : 'bg-amber-400/15 text-amber-500'
                      }`}
                    >
                      {t('admin.suspects.severity.' + s.severity)}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {s.quality_flags.map((f) => (
                        <span
                          key={f}
                          className="rounded-full bg-alt px-1.5 py-0.5 text-[10px] font-semibold text-muted"
                        >
                          {t('flag.' + f)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {s.affected_metrics.length >= 7 ? (
                        <span className="rounded-full bg-red-400/10 px-1.5 py-0.5 text-[10px] font-semibold text-red-400">
                          {t('admin.suspects.allMetrics')}
                        </span>
                      ) : (
                        s.affected_metrics.map((m) => (
                          <span
                            key={m}
                            className="rounded-full bg-magenta/10 px-1.5 py-0.5 text-[10px] font-semibold text-magenta"
                          >
                            {t('metric.' + m)}
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-muted">
                    <span className="whitespace-nowrap">
                      T {fmt1(s.t)}° · RH {fmt0(s.rh)}%
                    </span>
                    <br />
                    <span className="whitespace-nowrap">
                      P {fmt1(s.p_sea)}/{fmt1(s.p_raw)} hPa
                    </span>
                    <br />
                    <span className="whitespace-nowrap">
                      PM2.5 {fmt0(s.pm25)} · CPM {fmt0(s.cpm)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-subtle">
                    {fmtDateTime(s.last_ts, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detailId && (
        <SuspectDetailModal
          detailId={detailId}
          detail={detail}
          error={detailError}
          onClose={closeDetail}
          onOpenNode={(id) => {
            closeDetail();
            navigate(`/node/${id}`);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ detail modal */

const SPARK_METRICS: [string, keyof ReadingRow, string][] = [
  ['t', 't', 'var(--c-tile-t)'],
  ['dew', 'dew', 'var(--c-tile-dew)'],
  ['p', 'p_sea', 'var(--c-tile-p)'],
  ['rh', 'rh', 'var(--c-tile-rh)'],
  ['pm25', 'pm25', 'var(--c-aqi-good)'],
  ['cpm', 'cpm', 'var(--c-tile-cpm)']
];

function SuspectDetailModal({
  detailId,
  detail,
  error,
  onClose,
  onOpenNode
}: {
  detailId: string;
  detail: AdminSuspectDetail | null;
  error: boolean;
  onClose: () => void;
  onOpenNode: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const affected = new Set(detail?.affected_metrics ?? []);
  const st = detail?.station;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="my-4 w-full max-w-4xl rounded-2xl border border-line/70 bg-card p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-lg font-bold">
              {st ? `${st.name} · ${st.id}` : detailId}
            </h3>
            {st && (
              <p className="text-xs text-subtle">
                {st.location ?? ''}
                {st.altitude != null ? ` · ${Math.round(st.altitude)} m` : ''}
                {st.lat != null && st.lon != null
                  ? ` · ${st.lat.toFixed(3)}, ${st.lon.toFixed(3)}`
                  : ''}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={() => onOpenNode(detailId)}
              className="rounded-lg border border-line/70 bg-alt px-2.5 py-1 text-[11px] font-semibold text-muted transition hover:text-ink"
            >
              {t('admin.suspects.openStation')} ↗
            </button>
            <button
              onClick={onClose}
              aria-label={t('common.close')}
              className="rounded-lg border border-line/70 bg-alt px-2.5 py-1 text-sm text-muted transition hover:text-ink"
            >
              ✕
            </button>
          </div>
        </div>

        {error ? (
          <p className="mt-6 text-center text-sm text-red-400">
            {t('admin.suspects.detailError')}
          </p>
        ) : !detail || !st ? (
          <p className="mt-6 text-center text-sm text-subtle">{t('common.loading')}</p>
        ) : (
          <div className="mt-4 space-y-5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  detail.severity === 'hard'
                    ? 'bg-red-400/15 text-red-400'
                    : 'bg-amber-400/15 text-amber-500'
                }`}
              >
                {t('admin.suspects.severity.' + detail.severity)}
              </span>
              {detail.quality_flags.map((f) => (
                <span
                  key={f}
                  className="rounded-full bg-alt px-1.5 py-0.5 text-[10px] font-semibold text-muted"
                >
                  {t('flag.' + f)}
                </span>
              ))}
              <span className="ml-1 text-[11px] text-subtle">
                {t('admin.suspects.col.affected')}:
              </span>
              {detail.affected_metrics.length >= 7 ? (
                <span className="rounded-full bg-red-400/10 px-1.5 py-0.5 text-[10px] font-semibold text-red-400">
                  {t('admin.suspects.allMetrics')}
                </span>
              ) : (
                detail.affected_metrics.map((m) => (
                  <span
                    key={m}
                    className="rounded-full bg-magenta/10 px-1.5 py-0.5 text-[10px] font-semibold text-magenta"
                  >
                    {t('metric.' + m)}
                  </span>
                ))
              )}
            </div>

            {/* Sparklines за последните 24 ч. */}
            <section>
              <h4 className="text-xs font-semibold text-muted">{t('admin.detail.sparklines')}</h4>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {SPARK_METRICS.map(([metricKey, field, color]) => {
                  const vals = detail.series.map((r) => r[field] as number | null);
                  const finite = vals.filter((v): v is number => v != null && Number.isFinite(v));
                  const last = finite.length ? finite[finite.length - 1] : null;
                  const isAffected = affected.has(metricKey);
                  return (
                    <div
                      key={metricKey}
                      className={`rounded-xl border px-2.5 py-2 ${
                        isAffected ? 'border-amber-400/50 bg-amber-400/5' : 'border-line/50 bg-alt'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-muted">
                          {t('metric.' + metricKey)}
                        </span>
                        <span className="text-xs font-bold" style={{ color }}>
                          {metricKey === 'rh' || metricKey === 'pm25' || metricKey === 'cpm'
                            ? fmt0(last)
                            : fmt1(last)}
                        </span>
                      </div>
                      <Sparkline values={vals} color={color} />
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Сравнение със съседни станции */}
            <section>
              <h4 className="text-xs font-semibold text-muted">{t('admin.detail.neighbors')}</h4>
              {detail.neighbors.length === 0 ? (
                <p className="mt-1 text-xs text-subtle">{t('admin.detail.noNeighbors')}</p>
              ) : (
                <div className="mt-2 overflow-x-auto rounded-xl border border-line/50">
                  <table className="w-full min-w-[560px] text-left text-[11px]">
                    <thead className="border-b border-line/50 text-[10px] uppercase text-subtle">
                      <tr>
                        <th className="px-2.5 py-1.5">{t('admin.suspects.col.station')}</th>
                        <th className="px-2 py-1.5">км</th>
                        <th className="px-2 py-1.5">T °C</th>
                        <th className="px-2 py-1.5">RH %</th>
                        <th className="px-2 py-1.5">Psea</th>
                        <th className="px-2 py-1.5">Praw</th>
                        <th className="px-2 py-1.5">PM2.5</th>
                        <th className="px-2 py-1.5">CPM</th>
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      <tr className="border-b border-line/30 bg-amber-400/5 font-semibold">
                        <td className="px-2.5 py-1.5">
                          {st.name} · {st.id}
                        </td>
                        <td className="px-2 py-1.5">—</td>
                        <td className="px-2 py-1.5">{fmt1(st.t)}</td>
                        <td className="px-2 py-1.5">{fmt0(st.rh)}</td>
                        <td className="px-2 py-1.5">{fmt1(st.p_sea)}</td>
                        <td className="px-2 py-1.5">{fmt1(st.p_raw)}</td>
                        <td className="px-2 py-1.5">{fmt0(st.pm25)}</td>
                        <td className="px-2 py-1.5">{fmt0(st.cpm)}</td>
                      </tr>
                      {detail.neighbors.map((n) => (
                        <tr key={n.id} className="border-t border-line/30">
                          <td className="px-2.5 py-1.5 text-muted">
                            {n.name} · {n.id}
                          </td>
                          <td className="px-2 py-1.5 text-subtle">{n.distanceKm.toFixed(1)}</td>
                          <td className="px-2 py-1.5">{fmt1(n.t)}</td>
                          <td className="px-2 py-1.5">{fmt0(n.rh)}</td>
                          <td className="px-2 py-1.5">{fmt1(n.p_sea)}</td>
                          <td className="px-2 py-1.5">{fmt1(n.p_raw)}</td>
                          <td className="px-2 py-1.5">{fmt0(n.pm25)}</td>
                          <td className="px-2 py-1.5">{fmt0(n.cpm)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <div className="grid gap-4 lg:grid-cols-2">
              {/* Последни сурови записи */}
              <section>
                <h4 className="text-xs font-semibold text-muted">{t('admin.detail.recent')}</h4>
                <div className="mt-2 overflow-x-auto rounded-xl border border-line/50">
                  <table className="w-full min-w-[420px] text-left text-[11px] tabular-nums">
                    <thead className="border-b border-line/50 text-[10px] uppercase text-subtle">
                      <tr>
                        <th className="px-2 py-1.5">{t('admin.suspects.col.updated')}</th>
                        <th className="px-2 py-1.5">T</th>
                        <th className="px-2 py-1.5">dew</th>
                        <th className="px-2 py-1.5">Praw</th>
                        <th className="px-2 py-1.5">Psea</th>
                        <th className="px-2 py-1.5">RH</th>
                        <th className="px-2 py-1.5">PM</th>
                        <th className="px-2 py-1.5">CPM</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.recent.slice(0, 8).map((r) => (
                        <tr key={r.ts} className="border-t border-line/30 text-muted">
                          <td className="whitespace-nowrap px-2 py-1.5">
                            {fmtDateTime(r.ts, locale)}
                          </td>
                          <td className="px-2 py-1.5">{fmt1(r.t)}</td>
                          <td className="px-2 py-1.5">{fmt1(r.dew)}</td>
                          <td className="px-2 py-1.5">{fmt1(r.p_raw)}</td>
                          <td className="px-2 py-1.5">{fmt1(r.p_sea)}</td>
                          <td className="px-2 py-1.5">{fmt0(r.rh)}</td>
                          <td className="px-2 py-1.5">{fmt0(r.pm25)}</td>
                          <td className="px-2 py-1.5">{fmt0(r.cpm)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* История на състоянието на станцията */}
              <section>
                <h4 className="text-xs font-semibold text-muted">{t('admin.detail.events')}</h4>
                {detail.events.length === 0 ? (
                  <p className="mt-1 text-xs text-subtle">{t('admin.history.noEvents')}</p>
                ) : (
                  <ul className="mt-2 space-y-1 text-[11px]">
                    {detail.events.slice(0, 8).map((e, i) => (
                      <li key={i} className="flex flex-wrap items-center gap-1.5">
                        <span className="tabular-nums text-subtle">
                          {fmtDateTime(e.ts, locale)}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                            e.event === 'recovered'
                              ? 'bg-emerald-400/15 text-emerald-500'
                              : e.event === 'new'
                                ? 'bg-red-400/15 text-red-400'
                                : 'bg-amber-400/15 text-amber-500'
                          }`}
                        >
                          {t('admin.history.event.' + e.event)}
                        </span>
                        <span className="text-subtle">
                          {e.flags.map((f) => t('flag.' + f)).join(', ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Sparkline({ values, color }: { values: (number | null)[]; color: string }) {
  const pts = values
    .map((v, i) => ({ v, i }))
    .filter((p): p is { v: number; i: number } => p.v != null && Number.isFinite(p.v));
  if (pts.length < 2) {
    return <div className="mt-1 h-9 text-[10px] text-subtle">—</div>;
  }
  const min = Math.min(...pts.map((p) => p.v));
  const max = Math.max(...pts.map((p) => p.v));
  const span = max - min || 1;
  const n = values.length;
  const coords = pts.map((p) => {
    const x = n > 1 ? (p.i / (n - 1)) * 100 : 0;
    const y = 28 - ((p.v - min) / span) * 24;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  return (
    <svg
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      className="mt-1 h-9 w-full"
      aria-hidden="true"
    >
      <polyline
        points={coords.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function SummaryCard({
  label,
  value,
  color
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div className="rounded-2xl border border-line/50 bg-card p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${color ?? 'text-ink'}`}>{value}</p>
    </div>
  );
}

function MiniStat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-xl border border-line/40 bg-alt px-3 py-2">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={`text-lg font-bold ${color ?? 'text-ink'}`}>{value}</p>
    </div>
  );
}
