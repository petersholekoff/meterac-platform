import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AdminQualityResponse } from '../types';
import { fetchAdminQuality } from '../api';
import { fmt0, fmtDateTime, fmtDuration, pct } from '../format';
import { useI18n } from '../i18n';
import { navigate } from '../router';
import { downloadCsv } from '../csv';

type QualityFilter =
  | 'all'
  | 'active'
  | 'archive'
  | 'suspect'
  | 'hard'
  | 'soft'
  | 'low'
  | 'backfillError';
type QualitySort = 'name' | 'coverage' | 'coverageDesc' | 'gaps' | 'uptime' | 'longest';

export function AdminQuality() {
  const { t, locale } = useI18n();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AdminQualityResponse | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<QualityFilter>('active');
  const [sort, setSort] = useState<QualitySort>('coverage');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchAdminQuality(days));
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  const stations = data?.stations ?? [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = stations.filter((s) => {
      if (q && !`${s.id} ${s.name ?? ''} ${s.location ?? ''}`.toLowerCase().includes(q)) {
        return false;
      }
      switch (filter) {
        case 'active':
          return s.active === 1;
        case 'archive':
          return s.records === 0;
        case 'suspect':
          return s.suspect === 1;
        case 'hard':
          return s.severity === 'hard';
        case 'soft':
          return s.severity === 'soft';
        case 'low':
          return s.coverage < 0.9;
        case 'backfillError':
          return s.backfill != null && s.backfill.status !== 'done';
        default:
          return true;
      }
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sort) {
        case 'coverage':
          return a.coverage - b.coverage || String(a.name).localeCompare(String(b.name));
        case 'coverageDesc':
          return b.coverage - a.coverage || String(a.name).localeCompare(String(b.name));
        case 'gaps':
          return b.gaps - a.gaps || String(a.name).localeCompare(String(b.name));
        case 'uptime':
          return (a.uptime30 ?? 999) - (b.uptime30 ?? 999);
        case 'longest':
          return b.longestGapMs - a.longestGapMs;
        default:
          return String(a.name ?? a.id).localeCompare(String(b.name ?? b.id));
      }
    });
    return sorted;
  }, [stations, query, filter, sort]);

  const summary = useMemo(() => {
    const n = stations.length;
    const withData = stations.filter((s) => s.records > 0);
    const archive = stations.filter((s) => s.records === 0);
    const avgCov = withData.length
      ? withData.reduce((sum, x) => sum + x.coverage, 0) / withData.length
      : 0;
    const suspectsWithData = withData.filter((s) => s.suspect === 1).length;
    const suspectsArchive = archive.filter((s) => s.suspect === 1).length;
    return {
      total: n,
      active: stations.filter((s) => s.active === 1).length,
      online: stations.filter((s) => s.online === 1).length,
      withData: withData.length,
      avgCov,
      low: withData.filter((s) => s.coverage < 0.9).length,
      suspect: suspectsWithData + suspectsArchive,
      suspectsWithData,
      suspectsArchive,
      cleanWithData: withData.length - suspectsWithData,
      cleanArchive: archive.length - suspectsArchive,
      backfillErr: stations.filter((s) => s.backfill && s.backfill.status !== 'done').length,
      archive: archive.length
    };
  }, [stations]);

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(
      `meterac_quality_${data.days}d.csv`,
      [
        'id',
        'name',
        'location',
        'lat',
        'lon',
        'altitude',
        'online',
        'active',
        'status_text',
        'uptime30',
        'sensors',
        'updated_at',
        'last_ts',
        'suspect',
        'severity',
        'quality_flags',
        'records',
        'coverage',
        'gaps',
        'longest_gap_min',
        'daily_records',
        'backfill_status',
        'backfill_rows',
        'backfill_bytes',
        'backfill_downloaded_at',
        'backfill_error'
      ],
      data.stations.map((s) => [
        s.id,
        s.name,
        s.location ?? '',
        s.lat ?? '',
        s.lon ?? '',
        s.altitude ?? '',
        s.online,
        s.active,
        s.status_text ?? '',
        s.uptime30 ?? '',
        s.sensors ?? '',
        s.updated_at ? new Date(s.updated_at).toISOString() : '',
        s.last_ts ? new Date(s.last_ts).toISOString() : '',
        s.suspect,
        s.severity ?? '',
        s.quality_flags.join('|'),
        s.records,
        s.coverage,
        s.gaps,
        Math.round(s.longestGapMs / 60000),
        s.dailyRecords,
        s.backfill?.status ?? '',
        s.backfill?.rows ?? '',
        s.backfill?.bytes ?? '',
        s.backfill?.downloaded_at ? new Date(s.backfill.downloaded_at).toISOString() : '',
        s.backfill?.error ?? ''
      ])
    );
  };

  if (!data) {
    return (
      <p className="py-10 text-center text-sm text-subtle">
        {error ? t('admin.quality.error') : t('common.loading')}
      </p>
    );
  }

  const chip = (active: boolean) =>
    `rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
      active
        ? 'border-magenta/60 bg-magenta/15 text-magenta'
        : 'border-line/70 bg-alt text-muted hover:text-ink'
    }`;

  const filters: { key: QualityFilter; label: string }[] = [
    { key: 'all', label: t('admin.suspects.all') },
    { key: 'active', label: t('admin.quality.filter.active') },
    { key: 'archive', label: t('admin.quality.filter.archive', { n: days }) },
    { key: 'suspect', label: t('admin.quality.filter.suspect') },
    { key: 'hard', label: t('admin.suspects.severity.hard') },
    { key: 'soft', label: t('admin.suspects.severity.soft') },
    { key: 'low', label: t('admin.quality.filter.low') },
    { key: 'backfillError', label: t('admin.quality.filter.backfillError') }
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-subtle">
          {t('admin.quality.updatedAt', { time: fmtDateTime(data.generatedAt, locale) })}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {[7, 30, 90].map((d) => (
            <button key={d} onClick={() => setDays(d)} className={chip(days === d)}>
              {t('status.growthDays', { n: d })}
            </button>
          ))}
          <button
            onClick={exportCsv}
            title={t('detail.csvTitle')}
            className="rounded-lg border border-line/70 bg-alt px-2.5 py-1 text-[11px] font-semibold text-muted transition hover:text-ink"
          >
            CSV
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
          {t('admin.quality.error')}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SummaryCard
          label={t('list.stations')}
          value={String(summary.total)}
          sub={t('admin.quality.withDataBreakdown', {
            withData: summary.withData,
            archive: summary.archive
          })}
        />
        <SummaryCard
          label={t('admin.quality.activeStations')}
          value={String(summary.active)}
          color="text-emerald-500"
          sub={t('admin.quality.activeHint')}
        />
        <SummaryCard
          label={t('admin.quality.onlineStations')}
          value={String(summary.online)}
          sub={t('admin.quality.onlineHint')}
        />
        <SummaryCard
          label={t('admin.quality.avgCoverage')}
          value={pct(summary.avgCov)}
          sub={t('admin.quality.withDataN', { n: summary.withData })}
        />
        <SummaryCard
          label={t('admin.quality.filter.archive', { n: days })}
          value={String(summary.archive)}
          color={summary.archive ? 'text-amber-500' : 'text-ink'}
        />
        <SummaryCard
          label={t('admin.quality.lowCoverage')}
          value={String(summary.low)}
          color={summary.low ? 'text-amber-500' : 'text-ink'}
          sub={t('admin.quality.withDataN', { n: summary.withData })}
        />
        <SummaryCard
          label={t('admin.quality.suspects')}
          value={String(summary.suspect)}
          color={summary.suspect ? 'text-amber-500' : 'text-ink'}
          sub={t('admin.quality.suspectsBreakdown', {
            withData: summary.suspectsWithData,
            archive: summary.suspectsArchive
          })}
        />
        <SummaryCard
          label={t('admin.quality.backfillErrors')}
          value={String(summary.backfillErr)}
          color={summary.backfillErr ? 'text-red-400' : 'text-ink'}
        />
      </div>
      <p className="text-[11px] leading-relaxed text-subtle">
        {t('admin.quality.breakdown', {
          withData: summary.withData,
          cleanWithData: summary.cleanWithData,
          suspectsWithData: summary.suspectsWithData,
          archive: summary.archive,
          cleanArchive: summary.cleanArchive,
          suspectsArchive: summary.suspectsArchive,
          suspects: summary.suspect,
          low: summary.low,
          active: summary.active,
          online: summary.online
        })}
      </p>

      <section className="rounded-2xl border border-line/50 bg-card p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('admin.quality.search')}
            aria-label={t('admin.quality.search')}
            className="w-full rounded-xl border border-line/70 bg-alt px-3 py-2 text-sm text-ink placeholder-subtle outline-none transition focus:border-magenta/60"
          />
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as QualitySort)}
            aria-label={t('admin.quality.sort')}
            className="shrink-0 rounded-xl border border-line/70 bg-alt px-3 py-2 text-sm text-ink outline-none focus:border-magenta/60"
          >
            <option value="coverage">{t('admin.quality.sort.coverage')}</option>
            <option value="coverageDesc">{t('admin.quality.sort.coverageDesc')}</option>
            <option value="gaps">{t('admin.quality.sort.gaps')}</option>
            <option value="longest">{t('admin.quality.sort.longest')}</option>
            <option value="uptime">{t('admin.quality.sort.uptime')}</option>
            <option value="name">{t('admin.quality.sort.name')}</option>
          </select>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button key={f.key} onClick={() => setFilter(f.key)} className={chip(filter === f.key)}>
              {f.label}
            </button>
          ))}
        </div>
      </section>

      {filtered.length === 0 ? (
        <p className="py-12 text-center text-sm text-subtle">{t('admin.suspects.noMatch')}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line/50 bg-card">
          <table className="w-full min-w-[1100px] text-left text-xs">
            <thead className="border-b border-line/50 text-[10px] uppercase tracking-wide text-subtle">
              <tr>
                <th className="px-3 py-2.5">{t('admin.suspects.col.station')}</th>
                <th className="px-3 py-2.5">{t('admin.quality.col.coords')}</th>
                <th className="px-3 py-2.5">{t('admin.quality.col.status')}</th>
                <th className="px-3 py-2.5">{t('admin.quality.col.coverage')}</th>
                <th className="px-3 py-2.5">{t('admin.quality.col.gaps')}</th>
                <th className="px-3 py-2.5">{t('admin.suspects.col.flags')}</th>
                <th className="px-3 py-2.5">Backfill</th>
                <th className="px-3 py-2.5">{t('admin.quality.col.sensors')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => {
                const covColor =
                  s.coverage >= 0.98
                    ? 'text-emerald-500'
                    : s.coverage >= 0.9
                      ? 'text-muted'
                      : 'text-amber-500';
                const bf = s.backfill;
                const noData = s.records === 0;
                return (
                  <tr key={s.id} className="border-t border-line/30 align-top first:border-t-0">
                    <td className="px-3 py-2">
                      <button
                        onClick={() => navigate(`/node/${s.id}`)}
                        className="text-left font-semibold text-ink transition hover:text-magenta"
                      >
                        {s.name}
                      </button>
                      <p className="text-[10px] text-subtle">
                        {s.id}
                        {s.location ? ` · ${s.location}` : ''}
                      </p>
                      <button
                        onClick={() => navigate(`/admin/edit?station=${s.id}`)}
                        title={t('admin.edit.station')}
                        className="mt-0.5 text-[10px] font-semibold text-magenta/80 transition hover:text-magenta"
                      >
                        ✎ {t('admin.edit.short')}
                      </button>
                    </td>
                    <td className="px-3 py-2 tabular-nums text-[11px] text-muted">
                      {s.lat != null && s.lon != null
                        ? `${s.lat.toFixed(3)}, ${s.lon.toFixed(3)}`
                        : '—'}
                      <br />
                      <span className="text-subtle">
                        {s.altitude != null ? `${Math.round(s.altitude)} m` : '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-[11px]">
                      <span
                        className={`font-semibold ${
                          s.active === 1
                            ? 'text-emerald-500'
                            : s.online === 1
                              ? 'text-yellow-500'
                              : 'text-subtle'
                        }`}
                      >
                        {s.active === 1
                          ? t('map.legendActive')
                          : s.online === 1
                            ? t('map.legendOnline')
                            : t('map.legendOffline')}
                      </span>
                      <p className="text-[10px] text-subtle">
                        {s.uptime30 != null ? `${fmt0(s.uptime30)}% 30d` : ''}
                        {s.last_ts ? ` · ${fmtDateTime(s.last_ts, locale)}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-2 tabular-nums text-[11px]">
                      {noData ? (
                        <>
                          <span className="font-bold text-subtle">—</span>
                          <p className="text-[10px] text-subtle">
                            {t('admin.quality.noDataInPeriod')}
                          </p>
                        </>
                      ) : (
                        <>
                          <span className={`font-bold ${covColor}`}>{pct(s.coverage)}</span>
                          <p className="text-[10px] text-subtle">
                            {s.records.toLocaleString(locale)} /{' '}
                            {data.expected.toLocaleString(locale)}
                          </p>
                          <p className="text-[10px] text-subtle">
                            {t('detail.dailyRecords')}: {s.dailyRecords}
                          </p>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-[11px]">
                      {noData ? (
                        <span className="text-subtle">—</span>
                      ) : (
                        <>
                          <span className="font-semibold text-ink">{s.gaps}</span>
                          <p className="text-[10px] text-subtle">
                            {fmtDuration(s.longestGapMs, locale)}
                          </p>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {s.suspect === 1 ? (
                        <div className="flex flex-wrap gap-1">
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                              s.severity === 'hard'
                                ? 'bg-red-400/15 text-red-400'
                                : 'bg-amber-400/15 text-amber-500'
                            }`}
                          >
                            {t('admin.suspects.severity.' + s.severity)}
                          </span>
                          {s.quality_flags.map((f) => (
                            <span
                              key={f}
                              className="rounded-full bg-alt px-1.5 py-0.5 text-[9px] font-semibold text-muted"
                            >
                              {t('flag.' + f)}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-[11px]">
                      {bf ? (
                        <>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                              bf.status === 'done'
                                ? 'bg-emerald-400/15 text-emerald-500'
                                : 'bg-red-400/15 text-red-400'
                            }`}
                            title={bf.error ?? ''}
                          >
                            {t('admin.quality.backfill.' + bf.status) || bf.status}
                          </span>
                          <p className="text-[10px] text-subtle">
                            {bf.rows != null ? `${bf.rows.toLocaleString(locale)} ${t('admin.quality.rows')}` : ''}
                          </p>
                        </>
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </td>
                    <td className="max-w-[180px] px-3 py-2 text-[10px] text-subtle">
                      <span className="line-clamp-2 break-all" title={s.sensors ?? ''}>
                        {s.sensors ?? '—'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  color,
  sub
}: {
  label: string;
  value: string;
  color?: string;
  sub?: string;
}) {
  return (
    <div className="rounded-2xl border border-line/50 bg-card p-3">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={`mt-0.5 text-xl font-bold ${color ?? 'text-ink'}`}>{value}</p>
      {sub && <p className="mt-0.5 text-[10px] text-subtle">{sub}</p>}
    </div>
  );
}
