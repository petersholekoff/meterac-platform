import { useCallback, useEffect, useState } from 'react';
import type { StatusRun, SystemStatus } from '../types';
import { fetchStatus } from '../api';
import { fmtBytes, fmtDateTime, fmtDuration, fmtIsoDate } from '../format';
import { useI18n } from '../i18n';

const RUN_KINDS = ['current', 'daily', 'cameras', 'backfill', 'metadata'];

export function StatusPage() {
  const { t, locale } = useI18n();
  const [data, setData] = useState<SystemStatus | null>(null);
  const [days, setDays] = useState(30);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const d = await fetchStatus(days);
      setData(d);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  const kindLabel = (kind: string) => {
    const key = 'status.run.kind.' + kind;
    const s = t(key);
    return s === key ? kind : s;
  };
  const statusLabel = (s: string) =>
    s === 'ok'
      ? t('status.run.ok')
      : s === 'error'
        ? t('status.run.error')
        : s === 'running'
          ? t('status.run.running')
          : s;
  const badgeClass = (s: string) =>
    s === 'ok'
      ? 'bg-emerald-400/15 text-emerald-500'
      : s === 'error'
        ? 'bg-red-400/15 text-red-400'
        : 'bg-amber-400/15 text-amber-500';
  const duration = (r: StatusRun) =>
    r.finished_at != null
      ? t('status.run.duration', { s: ((r.finished_at - r.started_at) / 1000).toFixed(1) })
      : '…';
  const fmtRecords = (n: number) =>
    t('about.statRecordsValue', {
      n: new Intl.NumberFormat(locale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1
      }).format(n / 1_000_000)
    });

  if (!data) {
    return (
      <p className="py-16 text-center text-sm text-subtle">
        {error ? t('status.error') : t('status.loading')}
      </p>
    );
  }

  const h = data.health;
  const checks = h.checks;
  const activeGroups = Object.values(
    data.alerts.active.reduce<
      Record<string, { id: string; stations: string[]; lastNotifiedAt: number | null }>
    >((acc, a) => {
      const group = (acc[a.id] ??= { id: a.id, stations: [], lastNotifiedAt: null });
      if (a.station) group.stations.push(a.station);
      if (
        a.lastNotifiedAt &&
        (!group.lastNotifiedAt || a.lastNotifiedAt > group.lastNotifiedAt)
      ) {
        group.lastNotifiedAt = a.lastNotifiedAt;
      }
      return acc;
    }, {})
  );
  const g = data.growth;
  const maxRows = Math.max(1, ...g.rowsPerDay.map((d) => d.rows));
  const periodRows = g.rowsPerDay.reduce((s, d) => s + d.rows, 0);
  const avgPerDay = g.days ? periodRows / g.days : 0;
  const firstCum = g.cumulative[0];
  const lastCum = g.cumulative[g.cumulative.length - 1];
  const periodBytes =
    firstCum && lastCum ? Math.max(0, lastCum.bytesEstimate - firstCum.bytesEstimate) : 0;
  const cumVals = g.cumulative.map((c) => c.records);
  const minCum = Math.min(...cumVals);
  const maxCum = Math.max(...cumVals, minCum + 1);
  const linePts = g.cumulative.map((c, i) => {
    const x = g.cumulative.length > 1 ? (i / (g.cumulative.length - 1)) * 100 : 0;
    const y = 38 - ((c.records - minCum) / (maxCum - minCum)) * 34;
    return [x, y] as const;
  });
  const areaPath = linePts.length
    ? `M0,40 L${linePts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' L')} L100,40 Z`
    : '';
  const shortDay = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
  const fmtNum = (n: number) => Math.round(n).toLocaleString(locale);
  return (
    <div className="space-y-4">
      <section
        className={`rounded-2xl border p-4 ${
          h.ok ? 'border-emerald-400/30 bg-emerald-400/10' : 'border-red-400/30 bg-red-400/10'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={`text-lg font-bold ${h.ok ? 'text-emerald-500' : 'text-red-400'}`}>
            {h.ok ? `✓ ${t('status.overallOk')}` : `⚠ ${t('status.overallFail')}`}
          </h2>
          <div className="flex items-center gap-2 text-xs text-muted">
            <span>{t('status.updated', { time: fmtDateTime(data.time, locale) })}</span>
            <button
              onClick={load}
              disabled={loading}
              className="rounded-lg border border-line/70 bg-alt px-2.5 py-1 text-[11px] font-semibold text-muted transition hover:text-ink disabled:opacity-50"
            >
              {t('status.refresh')}
            </button>
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <CheckCard
            ok={checks.database.ok}
            title={t('status.check.database')}
            detail={checks.database.ok ? t('status.ok') : (checks.database.error ?? t('status.fail'))}
          />
          <CheckCard
            ok={checks.ingest.ok}
            title={t('status.check.ingest')}
            detail={
              checks.ingest.ageSec != null
                ? t('status.ingestAge', {
                    d: fmtDuration(checks.ingest.ageSec * 1000, locale)
                  })
                : t('status.ingestNoData')
            }
          />
          <CheckCard
            ok={checks.disk.ok}
            title={t('status.check.disk')}
            detail={
              checks.disk.freeGb != null
                ? t('status.diskInfo', {
                    gb: checks.disk.freeGb,
                    db: checks.disk.dbGb ?? '—'
                  })
                : t('status.fail')
            }
          />
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-line/50 bg-card p-4">
          <h3 className="font-semibold">{t('status.archive')}</h3>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Stat label={t('status.archiveNodes')} value={String(data.archive.nodes)}>
              {t('status.archiveOnline')}: {data.archive.online} · {t('status.archiveActive')}:{' '}
              {data.archive.active}
            </Stat>
            <Stat label={t('status.archiveRecords')} value={fmtRecords(data.archive.records)}>
              {data.archive.since
                ? t('status.archiveSince', { date: fmtIsoDate(data.archive.since, locale) })
                : ''}
            </Stat>
            <Stat
              label={t('status.archiveDaily')}
              value={data.archive.daily.count.toLocaleString(locale)}
            >
              {data.archive.daily.first && data.archive.daily.last
                ? t('status.archiveDailyRange', {
                    first: fmtIsoDate(data.archive.daily.first, locale),
                    last: fmtIsoDate(data.archive.daily.last, locale)
                  })
                : ''}
            </Stat>
            <Stat
              label={t('status.cameras')}
              value={`${data.cameras.active} / ${data.cameras.total}`}
            >
              {t('status.camerasActive')} / {t('status.camerasTotal')} ·{' '}
              {t('status.camerasChecked')}:{' '}
              {data.cameras.lastCheckedAt
                ? fmtDateTime(data.cameras.lastCheckedAt, locale)
                : '—'}
            </Stat>
          </div>
        </section>

        <section className="rounded-2xl border border-line/50 bg-card p-4">
          <h3 className="font-semibold">{t('status.backfill')}</h3>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Mini label={t('status.backfillDone')} value={String(data.backfill.done)} />
            <Mini label={t('status.backfillError')} value={String(data.backfill.error)} />
            <Mini label={t('status.backfillPending')} value={String(data.backfill.pending)} />
            <Mini label={t('status.backfillTotal')} value={String(data.backfill.total)} />
          </div>
          <p className="mt-2 text-xs text-subtle">
            {t('status.backfillLast')}:{' '}
            {data.backfill.last ? fmtDateTime(data.backfill.last, locale) : '—'}
          </p>
          {data.backfill.errors.length > 0 && (
            <div className="mt-2">
              <p className="text-xs font-semibold text-red-400">{t('status.backfillErrors')}</p>
              <ul className="mt-1 space-y-1 text-[11px] text-muted">
                {data.backfill.errors.map((e) => (
                  <li key={e.node_id} className="truncate" title={e.error ?? ''}>
                    <b className="text-ink">{e.node_id}</b> · {e.error ?? '—'}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-line/50 bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">{t('status.growth')}</h3>
          <div className="flex gap-1">
            {[30, 90].map((d) => (
              <button
                key={d}
                onClick={() => setDays(d)}
                className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition ${
                  days === d
                    ? 'border-magenta/60 bg-magenta/15 text-magenta'
                    : 'border-line/70 bg-alt text-muted hover:text-ink'
                }`}
              >
                {t('status.growthDays', { n: d })}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <p className="text-[11px] text-muted">{t('status.growthSize')}</p>
            <p className="text-lg font-bold text-ink">{fmtBytes(g.dbBytes)}</p>
            <p className="text-[10px] text-subtle">
              {t('status.growthWal', { size: fmtBytes(g.walBytes) })}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-muted">{t('status.growthTotal')}</p>
            <p className="text-lg font-bold text-ink">{fmtRecords(g.totalRecords)}</p>
            <p className="text-[10px] text-subtle">
              {t('status.growthCumulativeNote', { per: g.bytesPerRecord ?? '—' })}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-muted">{t('status.growthAvgDay')}</p>
            <p className="text-lg font-bold text-ink">{fmtNum(avgPerDay)}</p>
            <p className="text-[10px] text-subtle">
              {g.rowsPerDay.length
                ? t('status.growthRange', {
                    first: shortDay(g.rowsPerDay[0].date),
                    last: shortDay(g.rowsPerDay[g.rowsPerDay.length - 1].date)
                  })
                : ''}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-muted">{t('status.growthPeriod')}</p>
            <p className="text-lg font-bold text-ink">+{fmtRecords(periodRows)}</p>
            <p className="text-[10px] text-subtle">~{fmtBytes(periodBytes)}</p>
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="text-xs font-semibold text-muted">{t('status.growthRows')}</p>
            <div className="mt-2 flex h-28 items-end gap-[2px]">
              {g.rowsPerDay.map((d) => (
                <div
                  key={d.date}
                  title={t('status.growthDayTitle', {
                    date: fmtIsoDate(d.date, locale),
                    rows: fmtNum(d.rows),
                    stations: d.stations
                  })}
                  className="min-w-0 flex-1 rounded-t bg-magenta/60 transition-colors hover:bg-magenta"
                  style={{ height: `${Math.max(1, (d.rows / maxRows) * 100)}%` }}
                />
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-subtle">
              <span>{g.rowsPerDay[0] ? shortDay(g.rowsPerDay[0].date) : ''}</span>
              <span>{t('status.growthMaxDay', { n: fmtNum(maxRows) })}</span>
              <span>
                {g.rowsPerDay.length
                  ? shortDay(g.rowsPerDay[g.rowsPerDay.length - 1].date)
                  : ''}
              </span>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-muted">{t('status.growthCumulative')}</p>
            <svg
              viewBox="0 0 100 40"
              preserveAspectRatio="none"
              className="mt-2 h-28 w-full text-magenta"
              role="img"
              aria-label={t('status.growthCumulative')}
            >
              {areaPath && <path d={areaPath} fill="currentColor" opacity="0.14" />}
              {linePts.length > 1 && (
                <polyline
                  points={linePts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            <div className="mt-1 flex flex-wrap justify-between gap-x-2 text-[10px] text-subtle">
              <span>
                {firstCum ? `${shortDay(firstCum.date)} · ${fmtRecords(firstCum.records)}` : ''}
              </span>
              <span>
                {lastCum ? `${shortDay(lastCum.date)} · ${fmtRecords(lastCum.records)}` : ''}
              </span>
            </div>
          </div>
        </div>
        <p className="mt-2 text-[10px] text-subtle">
          {t('status.growthSnapshotsNote', { n: g.snapshots.length })}
        </p>
      </section>

      <section className="rounded-2xl border border-line/50 bg-card p-4">
        <h3 className="font-semibold">{t('status.ingestLast')}</h3>
        <div className="mt-3 space-y-1.5">
          {RUN_KINDS.map((kind) => {
            const r = data.ingest.lastByKind[kind];
            return (
              <div key={kind} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="w-36 shrink-0 font-semibold text-ink">{kindLabel(kind)}</span>
                {r ? (
                  <>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeClass(r.status)}`}
                    >
                      {statusLabel(r.status)}
                    </span>
                    <span className="text-muted">
                      {r.finished_at ? fmtDateTime(r.finished_at, locale) : '…'}
                    </span>
                    <span className="text-subtle">· {duration(r)}</span>
                    {r.message && <span className="text-subtle">· {r.message}</span>}
                  </>
                ) : (
                  <span className="text-subtle">—</span>
                )}
              </div>
            );
          })}
        </div>

        <h3 className="mt-4 font-semibold">{t('status.ingestRecent')}</h3>
        {data.ingest.recent.length === 0 ? (
          <p className="mt-2 text-xs text-subtle">{t('status.run.noRuns')}</p>
        ) : (
          <div className="mt-2 space-y-1">
            {data.ingest.recent.map((r, i) => (
              <div
                key={i}
                className="flex flex-wrap items-center gap-2 border-t border-line/30 pt-1 text-[11px] first:border-t-0 first:pt-0"
              >
                <span
                  className={`w-16 shrink-0 rounded-full px-1.5 py-0.5 text-center text-[10px] font-bold ${badgeClass(r.status)}`}
                >
                  {statusLabel(r.status)}
                </span>
                <span className="w-28 shrink-0 font-semibold text-muted">{kindLabel(r.kind)}</span>
                <span className="text-subtle">
                  {r.finished_at ? fmtDateTime(r.finished_at, locale) : '…'}
                </span>
                <span className="text-subtle">· {duration(r)}</span>
                {r.message && (
                  <span className="max-w-full truncate text-subtle" title={r.message}>
                    · {r.message}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-line/50 bg-card p-4">
          <h3 className="font-semibold">{t('status.alerts')}</h3>
          {data.alerts.configured ? (
            <>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                <span>{t('status.alertsRules', { n: data.alerts.rules })}</span>
                <span>{t('status.alertsPush', { n: data.alerts.pushSubscriptions })}</span>
              </div>
              {activeGroups.length === 0 ? (
                <p className="mt-2 text-xs text-subtle">{t('status.alertsNone')}</p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {activeGroups.map((group) => (
                    <li
                      key={group.id}
                      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-amber-400/20 bg-amber-400/10 px-2.5 py-1.5 text-xs text-amber-500"
                    >
                      <span>⚠ {group.id}</span>
                      <span className="font-semibold">
                        {t('status.alertsStations', { n: group.stations.length })}
                      </span>
                      {group.stations.length > 0 && (
                        <span className="flex flex-wrap items-center gap-x-1.5 text-subtle">
                          {group.stations.slice(0, 8).map((id) => (
                            <a
                              key={id}
                              href={`/node/${encodeURIComponent(id)}`}
                              className="font-semibold text-amber-500/90 transition hover:text-amber-500 hover:underline"
                            >
                              {id}
                            </a>
                          ))}
                          {group.stations.length > 8 ? <span>…</span> : null}
                        </span>
                      )}
                      {group.lastNotifiedAt && (
                        <span className="text-subtle">
                          {t('status.alertsNotice', {
                            time: fmtDateTime(group.lastNotifiedAt, locale)
                          })}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="mt-2 text-xs text-subtle">{t('status.alertsNotConfigured')}</p>
          )}
        </section>

        <section className="rounded-2xl border border-line/50 bg-card p-4">
          <h3 className="font-semibold">{t('status.backup')}</h3>
          {data.backup && (data.backup.lastOk || data.backup.lastStart || data.backup.lastError) ? (
            <dl className="mt-2 space-y-2 text-xs">
              {data.backup.lastOk && (
                <div>
                  <dt className="text-subtle">{t('status.backupOk')}</dt>
                  <dd className="text-ink">
                    {data.backup.lastOk.at
                      ? fmtDateTime(Date.parse(data.backup.lastOk.at), locale)
                      : '—'}{' '}
                    · {data.backup.lastOk.message}
                  </dd>
                </div>
              )}
              {data.backup.lastStart && (
                <div>
                  <dt className="text-subtle">{t('status.backupStart')}</dt>
                  <dd className="text-muted">
                    {data.backup.lastStart.at
                      ? fmtDateTime(Date.parse(data.backup.lastStart.at), locale)
                      : '—'}{' '}
                    · {data.backup.lastStart.message}
                  </dd>
                </div>
              )}
              {data.backup.lastError && (
                <div>
                  <dt className="text-subtle">{t('status.backupError')}</dt>
                  <dd className="text-red-400">
                    {data.backup.lastError.at
                      ? fmtDateTime(Date.parse(data.backup.lastError.at), locale)
                      : '—'}{' '}
                    · {data.backup.lastError.message}
                  </dd>
                </div>
              )}
            </dl>
          ) : (
            <p className="mt-2 text-xs text-subtle">{t('status.backupNone')}</p>
          )}
          <p className="mt-3 text-[11px] text-subtle">
            {t('status.uptime', { d: fmtDuration(data.uptimeSec * 1000, locale) })}
          </p>
        </section>
      </div>
    </div>
  );
}

function CheckCard({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <div className="rounded-xl border border-line/50 bg-card px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${ok ? 'bg-emerald-400' : 'bg-red-400'}`}
        />
        <p className="text-xs font-semibold text-ink">{title}</p>
      </div>
      <p className="mt-1 text-[11px] text-muted">{detail}</p>
    </div>
  );
}

function Stat({
  label,
  value,
  children
}: {
  label: string;
  value: string;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <p className="text-[11px] text-muted">{label}</p>
      <p className="text-lg font-bold text-ink">{value}</p>
      {children && <p className="text-[10px] leading-snug text-subtle">{children}</p>}
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-alt px-2.5 py-2">
      <p className="text-[10px] text-muted">{label}</p>
      <p className="text-base font-bold text-ink">{value}</p>
    </div>
  );
}
