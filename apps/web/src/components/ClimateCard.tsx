import { useEffect, useState } from 'react';
import type { Climate } from '../types';
import { fetchClimate } from '../api';
import { fmt1, fmtIsoDate } from '../format';
import { useI18n } from '../i18n';
import { downloadCsv } from '../csv';

export function ClimateCard({ nodeId }: { nodeId: string }) {
  const { t, locale } = useI18n();
  const [data, setData] = useState<Climate | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(false);
    fetchClimate(nodeId)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [nodeId]);

  if (error) return null;

  const today = data?.today;
  const anomaly = today?.anomalyT ?? null;
  const anomalyText =
    anomaly == null
      ? '—'
      : Math.abs(anomaly) < 0.5
        ? t('climate.anomalyNear')
        : anomaly > 0
          ? t('climate.anomalyAbove', { v: fmt1(anomaly) })
          : t('climate.anomalyBelow', { v: fmt1(Math.abs(anomaly)) });
  const anomalyClass =
    anomaly == null || Math.abs(anomaly) < 0.5
      ? 'text-muted'
      : anomaly > 0
        ? 'text-orange-400'
        : 'text-sky-400';

  const monthlyValues = (data?.monthly ?? [])
    .map((m) => m.t)
    .filter((v): v is number => v != null && Number.isFinite(v));
  const minT = monthlyValues.length ? Math.min(...monthlyValues) : 0;
  const maxT = monthlyValues.length ? Math.max(...monthlyValues) : 0;
  const span = maxT - minT;
  const currentMonth =
    data?.today.date.slice(5, 7) != null ? Number(data.today.date.slice(5, 7)) : null;

  return (
    <section className="rounded-2xl border border-line/50 bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{t('climate.title')}</h3>
        <div className="flex items-center gap-2">
          {data?.years.first && (
            <span className="text-[11px] text-subtle">
              {t('climate.archiveSince', {
                date: fmtIsoDate(data.years.first, locale),
                days: data.years.days.toLocaleString(locale)
              })}
            </span>
          )}
          <button
            onClick={() =>
              data &&
              downloadCsv(
                `${nodeId}_climate_monthly.csv`,
                ['month', 'avg_t_c', 'avg_rh_pct', 'avg_pm25_ugm3', 'days'],
                data.monthly.map((m) => [m.month, m.t, m.rh, m.pm25, m.days])
              )
            }
            disabled={!data || data.years.days === 0}
            className="rounded-lg border border-line/70 bg-alt px-2 py-1 text-[11px] font-semibold text-muted transition hover:text-ink disabled:opacity-40"
            title={t('detail.csvTitle')}
          >
            CSV
          </button>
        </div>
      </div>

      {!data ? (
        <p className="mt-3 text-sm text-subtle">{t('common.loading')}</p>
      ) : data.years.days === 0 || !today ? (
        <p className="mt-3 text-sm text-subtle">{t('climate.empty')}</p>
      ) : (
        <>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-line/40 bg-alt px-3 py-2.5">
              <p className="text-[11px] text-muted">
                {t('climate.today')} · {fmtIsoDate(today.date, locale)}
              </p>
              <p className="mt-0.5 text-xl font-bold text-ink">
                {fmt1(today.currentT)}{' '}
                <span className="text-sm font-semibold text-muted">°C</span>
              </p>
              <p className={`mt-0.5 text-xs font-semibold ${anomalyClass}`}>{anomalyText}</p>
              {(today.newHigh || today.newLow) && (
                <p className="mt-1 inline-block rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold text-amber-500">
                  🏆 {today.newHigh ? t('climate.newHigh') : t('climate.newLow')}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-line/40 bg-alt px-3 py-2.5">
              <p className="text-[11px] text-muted">{t('climate.normal')}</p>
              <p className="mt-0.5 text-xl font-bold text-ink">
                {fmt1(today.normalT)}{' '}
                <span className="text-sm font-semibold text-muted">°C</span>
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-subtle">
                {t('climate.normalNote')}
              </p>
            </div>

            <div className="rounded-xl border border-line/40 bg-alt px-3 py-2.5">
              <p className="text-[11px] text-muted">{t('climate.dateRecord')}</p>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-subtle">
                    {t('climate.recordHigh')}
                  </p>
                  <p className="text-sm font-bold text-orange-400">
                    {fmt1(today.recordHigh?.t)} °C
                  </p>
                  <p className="text-[10px] text-subtle">
                    {today.recordHigh ? today.recordHigh.date.slice(0, 4) : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-subtle">
                    {t('climate.recordLow')}
                  </p>
                  <p className="text-sm font-bold text-sky-400">
                    {fmt1(today.recordLow?.t)} °C
                  </p>
                  <p className="text-[10px] text-subtle">
                    {today.recordLow ? today.recordLow.date.slice(0, 4) : '—'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {data.allTime && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-line/40 bg-alt px-3 py-2 text-xs">
              <span className="text-[11px] font-semibold text-muted">
                {t('climate.allTime')}
              </span>
              <span>
                {t('climate.allTimeMax')}:{' '}
                <b className="text-orange-400">{fmt1(data.allTime.max?.t)} °C</b>{' '}
                <span className="text-subtle">
                  · {fmtIsoDate(data.allTime.max?.date, locale)}
                </span>
              </span>
              <span>
                {t('climate.allTimeMin')}:{' '}
                <b className="text-sky-400">{fmt1(data.allTime.min?.t)} °C</b>{' '}
                <span className="text-subtle">
                  · {fmtIsoDate(data.allTime.min?.date, locale)}
                </span>
              </span>
            </div>
          )}

          <div className="mt-4">
            <p className="text-[11px] text-muted">{t('climate.monthly')}</p>
            {monthlyValues.length ? (
              <div className="mt-2 flex items-end gap-1 sm:gap-2">
                {data.monthly.map((m) => {
                  const monthName = new Date(2020, m.month - 1, 1).toLocaleDateString(locale, {
                    month: 'short'
                  });
                  const height =
                    m.t != null && span > 0 ? 10 + ((m.t - minT) / span) * 90 : 10;
                  const isCurrent = currentMonth === m.month;
                  return (
                    <div
                      key={m.month}
                      className="flex flex-1 flex-col items-center gap-1"
                      title={t('climate.monthlyTitle', {
                        month: monthName,
                        t: fmt1(m.t),
                        rh: fmt1(m.rh),
                        pm: fmt1(m.pm25),
                        days: m.days
                      })}
                    >
                      <div className="flex h-16 w-full items-end">
                        <div
                          className={`w-full rounded-t transition-colors ${
                            isCurrent ? 'bg-magenta' : 'bg-magenta/35'
                          }`}
                          style={{ height: `${height}%` }}
                        />
                      </div>
                      <span
                        className={`text-[9px] ${
                          isCurrent ? 'font-bold text-magenta' : 'text-subtle'
                        }`}
                      >
                        {monthName}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="mt-1 text-xs text-subtle">{t('climate.empty')}</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
