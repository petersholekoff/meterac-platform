import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AdminAlertsResponse,
  AdminBackupsResponse,
  AdminCronResponse,
  AdminLogsResponse,
  AdminMetricsResponse
} from '../types';
import {
  fetchAdminAlerts,
  fetchAdminBackups,
  fetchAdminCron,
  fetchAdminLogs,
  fetchAdminMetrics
} from '../api';
import { fmtBytes, fmtDateTime, fmtDuration } from '../format';
import { useI18n } from '../i18n';
import { navigate } from '../router';

const LOG_KINDS = ['ingest', 'health', 'alerts', 'push', 'backup', 'snapshot'] as const;

export function AdminOps() {
  const { t, locale } = useI18n();
  const [metrics, setMetrics] = useState<AdminMetricsResponse | null>(null);
  const [alerts, setAlerts] = useState<AdminAlertsResponse | null>(null);
  const [backups, setBackups] = useState<AdminBackupsResponse | null>(null);
  const [cron, setCron] = useState<AdminCronResponse | null>(null);
  const [logs, setLogs] = useState<AdminLogsResponse | null>(null);
  const [logKind, setLogKind] = useState<string>('ingest');
  const [logQuery, setLogQuery] = useState('');
  const [logErrorsOnly, setLogErrorsOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<Record<string, boolean>>({});

  const load = useCallback(async (kind: string) => {
    setLoading(true);
    const [m, a, b, c, l] = await Promise.allSettled([
      fetchAdminMetrics(),
      fetchAdminAlerts(),
      fetchAdminBackups(),
      fetchAdminCron(),
      fetchAdminLogs(kind)
    ]);
    if (m.status === 'fulfilled') setMetrics(m.value);
    if (a.status === 'fulfilled') setAlerts(a.value);
    if (b.status === 'fulfilled') setBackups(b.value);
    if (c.status === 'fulfilled') setCron(c.value);
    if (l.status === 'fulfilled') setLogs(l.value);
    setFailed({
      metrics: m.status === 'rejected',
      alerts: a.status === 'rejected',
      backups: b.status === 'rejected',
      cron: c.status === 'rejected',
      logs: l.status === 'rejected'
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    load(logKind);
  }, [load, logKind]);

  const visibleLines = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return (logs?.lines ?? []).filter((line) => {
      if (logErrorsOnly && !/(грешка|error|fail|exception|eaddrinuse)/i.test(line)) return false;
      if (q && !line.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, logQuery, logErrorsOnly]);

  const chip = (active: boolean) =>
    `rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
      active
        ? 'border-magenta/60 bg-magenta/15 text-magenta'
        : 'border-line/70 bg-alt text-muted hover:text-ink'
    }`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-subtle">{t('admin.ops.note')}</p>
        <button
          onClick={() => load(logKind)}
          disabled={loading}
          className="rounded-lg border border-line/70 bg-alt px-2.5 py-1 text-[11px] font-semibold text-muted transition hover:text-ink disabled:opacity-50"
        >
          {t('admin.suspects.refresh')}
        </button>
      </div>

      {/* ---------------- API метрики ---------------- */}
      <Section title={t('admin.ops.metrics')}>
        {failed.metrics && <ErrorLine />}
        {!metrics ? (
          <Muted>{t('common.loading')}</Muted>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Mini label={t('admin.ops.metrics.requests')} value={String(metrics.totals.requests)} />
              <Mini
                label={t('admin.ops.metrics.errors4xx')}
                value={String(metrics.totals.errors4xx)}
                color={metrics.totals.errors4xx ? 'text-amber-500' : undefined}
              />
              <Mini
                label={t('admin.ops.metrics.errors5xx')}
                value={String(metrics.totals.errors5xx)}
                color={metrics.totals.errors5xx ? 'text-red-400' : undefined}
              />
              <Mini
                label={t('admin.ops.metrics.rateLimited')}
                value={String(metrics.totals.rateLimited)}
                color={metrics.totals.rateLimited ? 'text-amber-500' : undefined}
              />
              <Mini
                label={t('admin.ops.metrics.uptime')}
                value={fmtDuration(metrics.uptimeSec * 1000, locale)}
              />
            </div>
            <p className="mt-2 text-[11px] text-subtle">
              RSS {metrics.memory.rssMB} MB · Heap {metrics.memory.heapUsedMB} MB ·{' '}
              {t('admin.ops.metrics.startedAt', {
                time: fmtDateTime(metrics.startedAt, locale)
              })}
            </p>
            <div className="mt-3 overflow-x-auto rounded-xl border border-line/50">
              <table className="w-full min-w-[480px] text-left text-[11px]">
                <thead className="border-b border-line/50 text-[10px] uppercase text-subtle">
                  <tr>
                    <th className="px-2.5 py-1.5">{t('admin.ops.metrics.route')}</th>
                    <th className="px-2 py-1.5">{t('admin.ops.metrics.count')}</th>
                    <th className="px-2 py-1.5">{t('admin.ops.metrics.avg')}</th>
                    <th className="px-2 py-1.5">{t('admin.ops.metrics.max')}</th>
                    <th className="px-2 py-1.5">{t('admin.ops.metrics.errors')}</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {metrics.routes.map((r) => (
                    <tr key={r.route} className="border-t border-line/30">
                      <td className="px-2.5 py-1.5 font-mono text-[10px] text-muted">{r.route}</td>
                      <td className="px-2 py-1.5">{r.count}</td>
                      <td className="px-2 py-1.5">{r.avgMs} ms</td>
                      <td className="px-2 py-1.5">{r.maxMs} ms</td>
                      <td className={`px-2 py-1.5 ${r.errors ? 'text-red-400' : 'text-subtle'}`}>
                        {r.errors}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>

      {/* ---------------- Логове ---------------- */}
      <Section title={t('admin.ops.logs')}>
        <div className="flex flex-wrap items-center gap-1.5">
          {LOG_KINDS.map((k) => (
            <button key={k} onClick={() => setLogKind(k)} className={chip(logKind === k)}>
              {t('admin.ops.log.' + k)}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            value={logQuery}
            onChange={(e) => setLogQuery(e.target.value)}
            placeholder={t('admin.ops.logs.search')}
            aria-label={t('admin.ops.logs.search')}
            className="w-full rounded-xl border border-line/70 bg-alt px-3 py-1.5 text-xs text-ink placeholder-subtle outline-none transition focus:border-magenta/60"
          />
          <button
            onClick={() => setLogErrorsOnly((v) => !v)}
            className={chip(logErrorsOnly)}
          >
            {t('admin.ops.logs.errorsOnly')}
          </button>
        </div>
        {failed.logs && <ErrorLine />}
        <div className="mt-2">
          {!logs ? (
            <Muted>{t('common.loading')}</Muted>
          ) : (
            <>
              <div className="flex flex-wrap justify-between gap-2 text-[10px] text-subtle">
                <span>
                  {t('admin.ops.logs.meta', {
                    n: visibleLines.length,
                    size: fmtBytes(logs.size)
                  })}
                </span>
                <span>
                  {logs.mtime ? fmtDateTime(logs.mtime, locale) : '—'}
                </span>
              </div>
              <pre className="mt-1 max-h-72 overflow-auto rounded-xl border border-line/50 bg-alt p-3 font-mono text-[10px] leading-relaxed text-muted">
                {visibleLines.length ? visibleLines.join('\n') : t('admin.ops.logs.empty')}
              </pre>
            </>
          )}
        </div>
      </Section>

      {/* ---------------- Известия ---------------- */}
      <Section title={t('admin.ops.alerts')}>
        {failed.alerts && <ErrorLine />}
        {!alerts ? (
          <Muted>{t('common.loading')}</Muted>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Mini
                label={t('admin.ops.alerts.subscriptions')}
                value={String(alerts.push.subscriptions)}
              />
              <Mini
                label={t('admin.ops.alerts.watched')}
                value={String(alerts.push.watchedTotal)}
              />
              <Mini
                label={t('admin.ops.alerts.langs')}
                value={`bg ${alerts.push.langs.bg} · en ${alerts.push.langs.en}`}
              />
              <Mini
                label={t('admin.ops.alerts.rules')}
                value={String(alerts.rules.length)}
              />
              <Mini
                label={t('admin.ops.alerts.activeCount')}
                value={String(alerts.rules.reduce((s, r) => s + r.firingCount, 0))}
                color={
                  alerts.rules.some((r) => r.firingCount > 0) ? 'text-amber-500' : undefined
                }
              />
            </div>
            {!alerts.configured ? (
              <Muted>{t('admin.ops.alerts.notConfigured')}</Muted>
            ) : (
              <div className="mt-3 overflow-x-auto rounded-xl border border-line/50">
                <table className="w-full min-w-[620px] text-left text-[11px]">
                  <thead className="border-b border-line/50 text-[10px] uppercase text-subtle">
                    <tr>
                      <th className="px-2.5 py-1.5">{t('admin.ops.alerts.rule')}</th>
                      <th className="px-2 py-1.5">{t('admin.ops.alerts.scope')}</th>
                      <th className="px-2 py-1.5">{t('admin.ops.alerts.condition')}</th>
                      <th className="px-2 py-1.5">{t('admin.ops.alerts.state')}</th>
                      <th className="px-2 py-1.5">{t('admin.ops.alerts.lastNotified')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alerts.rules.map((r) => (
                      <tr key={r.id} className="border-t border-line/30">
                        <td className="px-2.5 py-1.5 font-semibold text-ink">{r.id}</td>
                        <td className="px-2 py-1.5 text-muted">
                          {r.scope === 'all'
                            ? t('admin.ops.alerts.scope.all')
                            : r.scope === 'list'
                              ? t('admin.ops.alerts.scope.list', { n: r.stations?.length ?? 0 })
                              : t('admin.ops.alerts.scope.station', { id: r.station ?? '' })}
                        </td>
                        <td className="px-2 py-1.5 font-mono text-[10px] text-muted">
                          {r.summary}
                        </td>
                        <td className="px-2 py-1.5">
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                              r.status === 'firing'
                                ? 'bg-red-400/15 text-red-400'
                                : r.status === 'pending'
                                  ? 'bg-amber-400/15 text-amber-500'
                                  : 'bg-emerald-400/15 text-emerald-500'
                            }`}
                          >
                            {t('admin.ops.alerts.state.' + r.status)}
                            {r.firingCount > 0 ? ` · ${r.firingCount}` : ''}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-subtle">
                          {r.lastNotifiedAt ? fmtDateTime(r.lastNotifiedAt, locale) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {alerts.configured && (
              <button
                onClick={() => navigate('/admin/edit')}
                className="mt-2 rounded-lg border border-magenta/40 bg-magenta/10 px-2.5 py-1 text-[11px] font-semibold text-magenta transition hover:bg-magenta/20"
              >
                ✎ {t('admin.edit.openRules')}
              </button>
            )}
            {alerts.configured && alerts.rules.some((r) => r.firingStations.length > 0) && (
              <div className="mt-3">
                <p className="text-[11px] font-semibold text-muted">
                  {t('admin.ops.alerts.active')}
                </p>
                <div className="mt-1.5 max-h-48 space-y-1.5 overflow-auto pr-1">
                  {alerts.rules
                    .filter((r) => r.firingStations.length > 0)
                    .map((r) => (
                      <div key={r.id} className="flex flex-wrap items-center gap-1">
                        <span className="text-[11px] font-semibold text-ink">{r.id}</span>
                        <span className="text-[10px] text-subtle">({r.firingCount})</span>
                        {r.firingStations.map((s) => (
                          <a
                            key={s.id}
                            href={`/node/${encodeURIComponent(s.id)}`}
                            title={s.name}
                            className="rounded-full border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-500 transition hover:border-amber-400/60 hover:bg-amber-400/20"
                          >
                            {s.id}
                          </a>
                        ))}
                      </div>
                    ))}
                </div>
              </div>
            )}
            {alerts.recent.length > 0 && (
              <div className="mt-3">
                <p className="text-[11px] font-semibold text-muted">
                  {t('admin.ops.alerts.recent')}
                </p>
                <ul className="mt-1 max-h-40 space-y-1 overflow-auto text-[11px]">
                  {alerts.recent.slice(0, 20).map((l, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="shrink-0 tabular-nums text-subtle">{l.at ?? ''}</span>
                      <span className="text-muted">
                        <AlertText text={l.text} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </Section>

      {/* ---------------- Бекъпи ---------------- */}
      <Section title={t('admin.ops.backups')}>
        {failed.backups && <ErrorLine />}
        {!backups ? (
          <Muted>{t('common.loading')}</Muted>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Mini
                label={t('admin.ops.backups.dbSize')}
                value={fmtBytes(backups.disk.dbBytes)}
              />
              <Mini
                label={t('admin.ops.backups.dbFree')}
                value={backups.disk.db ? fmtBytes(backups.disk.db.freeBytes) : '—'}
              />
              <Mini
                label={t('admin.ops.backups.growth')}
                value={
                  backups.forecast.bytesPerDay
                    ? `${fmtBytes(backups.forecast.bytesPerDay)} / ${t('admin.ops.backups.day')}`
                    : '—'
                }
              />
              <Mini
                label={t('admin.ops.backups.daysLeft')}
                value={
                  backups.forecast.daysUntilFull != null
                    ? String(backups.forecast.daysUntilFull)
                    : '—'
                }
                color={
                  backups.forecast.daysUntilFull != null && backups.forecast.daysUntilFull < 30
                    ? 'text-red-400'
                    : undefined
                }
              />
            </div>
            <p className="mt-2 text-[11px] text-subtle">
              {t('admin.ops.backups.dir', { dir: backups.backupDir })}
              {backups.disk.backup
                ? ` · ${t('admin.ops.backups.free', { size: fmtBytes(backups.disk.backup.freeBytes) })}`
                : ''}
            </p>
            <div className="mt-2 space-y-1 text-[11px]">
              {backups.lastOk && (
                <p className="text-muted">
                  <span className="text-subtle">{t('status.backupOk')}: </span>
                  {backups.lastOk.at ? fmtDateTime(Date.parse(backups.lastOk.at), locale) : '—'} ·{' '}
                  {backups.lastOk.message}
                </p>
              )}
              {backups.lastStart && (
                <p className="text-subtle">
                  {t('status.backupStart')}:{' '}
                  {backups.lastStart.at
                    ? fmtDateTime(Date.parse(backups.lastStart.at), locale)
                    : '—'}{' '}
                  · {backups.lastStart.message}
                </p>
              )}
              {backups.lastError && (
                <p className="text-red-400">
                  {t('status.backupError')}:{' '}
                  {backups.lastError.at
                    ? fmtDateTime(Date.parse(backups.lastError.at), locale)
                    : '—'}{' '}
                  · {backups.lastError.message}
                </p>
              )}
            </div>
            <div className="mt-3 overflow-x-auto rounded-xl border border-line/50">
              <table className="w-full min-w-[480px] text-left text-[11px]">
                <thead className="border-b border-line/50 text-[10px] uppercase text-subtle">
                  <tr>
                    <th className="px-2.5 py-1.5">{t('admin.ops.backups.archive')}</th>
                    <th className="px-2 py-1.5">{t('admin.ops.backups.date')}</th>
                    <th className="px-2 py-1.5">{t('admin.ops.backups.size')}</th>
                    <th className="px-2 py-1.5">sha256</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {backups.archives.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-2.5 py-3 text-subtle">
                        {t('status.backupNone')}
                      </td>
                    </tr>
                  ) : (
                    backups.archives.map((a) => (
                      <tr key={a.file} className="border-t border-line/30">
                        <td className="px-2.5 py-1.5 font-mono text-[10px] text-muted">
                          {a.file}
                        </td>
                        <td className="px-2 py-1.5 text-subtle">
                          {fmtDateTime(a.mtime, locale)}
                        </td>
                        <td className="px-2 py-1.5">{fmtBytes(a.size)}</td>
                        <td className="px-2 py-1.5 font-mono text-[10px] text-subtle">
                          {a.sha ? `${a.sha.slice(0, 12)}…` : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>

      {/* ---------------- Cron ---------------- */}
      <Section title={t('admin.ops.cron')}>
        {failed.cron && <ErrorLine />}
        {!cron ? (
          <Muted>{t('common.loading')}</Muted>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line/50">
            <table className="w-full min-w-[680px] text-left text-[11px]">
              <thead className="border-b border-line/50 text-[10px] uppercase text-subtle">
                <tr>
                  <th className="px-2.5 py-1.5">{t('admin.ops.cron.schedule')}</th>
                  <th className="px-2 py-1.5">{t('admin.ops.cron.task')}</th>
                  <th className="px-2 py-1.5">{t('admin.ops.cron.last')}</th>
                </tr>
              </thead>
              <tbody>
                {cron.tasks.map((task, i) => (
                  <tr key={i} className="border-t border-line/30 align-top">
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-[10px] text-muted">
                      {task.schedule}
                    </td>
                    <td className="px-2 py-1.5">
                      <p className="font-semibold text-ink">{task.label}</p>
                      <p
                        className="max-w-[380px] truncate font-mono text-[10px] text-subtle"
                        title={task.command}
                      >
                        {task.command}
                      </p>
                    </td>
                    <td className="px-2 py-1.5">
                      {task.last ? (
                        <>
                          <span
                            className={`font-semibold ${
                              task.last.ok ? 'text-emerald-500' : 'text-red-400'
                            }`}
                          >
                            {task.last.ok ? 'OK' : 'FAIL'}
                          </span>{' '}
                          <span className="text-subtle">
                            {task.last.at ? fmtDateTime(task.last.at, locale) : ''}
                          </span>
                          {task.last.text && (
                            <p
                              className="max-w-[320px] truncate text-[10px] text-subtle"
                              title={task.last.text}
                            >
                              {task.last.text}
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* ---------------- Ръчни действия (демо) ---------------- */}
      <Section title={t('admin.ops.manual')}>
        <p className="text-[11px] text-subtle">{t('admin.ops.manualNote')}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {['current', 'daily', 'cameras', 'backfill-retry'].map((k) => (
            <button
              key={k}
              disabled
              title={t('admin.ops.manualNote')}
              className="rounded-lg border border-line/70 bg-alt px-2.5 py-1 text-[11px] font-semibold text-muted opacity-50"
            >
              {t('admin.ops.log.ingest')}: {k}
            </button>
          ))}
        </div>
      </Section>
    </div>
  );
}

/** Текст от лога с кликаеми линкове към станциите (N123 → /node/N123). */
function AlertText({ text }: { text: string }) {
  const parts = text.split(/(\bN\d+\b)/g);
  return (
    <>
      {parts.map((part, i) =>
        /^\bN\d+\b$/.test(part) ? (
          <a
            key={i}
            href={`/node/${encodeURIComponent(part)}`}
            className="font-semibold text-magenta transition hover:underline"
          >
            {part}
          </a>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line/50 bg-card p-4">
      <h3 className="font-semibold">{title}</h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Mini({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-xl border border-line/40 bg-alt px-3 py-2">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={`text-base font-bold ${color ?? 'text-ink'}`}>{value}</p>
    </div>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 text-xs text-subtle">{children}</p>;
}

function ErrorLine() {
  return <p className="text-xs text-red-400">⚠</p>;
}
