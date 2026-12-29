import { useEffect, useState } from 'react';
import type { AqiDay, AqiYear } from '../types';
import { fetchAqi } from '../api';
import { AQI_LEVELS, pm25Level } from '../aqi';
import { fmt1, fmtIsoDate } from '../format';
import { useI18n } from '../i18n';
import { downloadCsv } from '../csv';

export function AqiCalendar({ nodeId }: { nodeId: string }) {
  const { t, locale } = useI18n();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [data, setData] = useState<AqiYear | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    fetchAqi(nodeId, year)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [nodeId, year]);

  if (error) return null;

  const byMonth: AqiDay[][] = Array.from({ length: 12 }, () => []);
  for (const d of data?.days ?? []) {
    const mi = Number(d.date.slice(5, 7)) - 1;
    if (mi >= 0 && mi < 12) byMonth[mi].push(d);
  }
  const stats = data?.stats;
  const meanLevel = pm25Level(stats?.mean);
  const meanStatus =
    stats?.mean != null
      ? stats.mean > stats.euAnnualLimit
        ? t('aqi.overEu')
        : stats.mean > stats.whoAnnualLimit
          ? t('aqi.overWho')
          : t('aqi.withinWho')
      : '';

  return (
    <section className="rounded-2xl border border-line/50 bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{t('aqi.title')}</h3>
        <div className="flex flex-wrap items-center gap-1">
          {(data?.availableYears ?? []).map((y) => (
            <button
              key={y}
              onClick={() => setYear(y)}
              className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition ${
                data?.year === y
                  ? 'border-magenta/60 bg-magenta/15 text-magenta'
                  : 'border-line/70 bg-alt text-muted hover:text-ink'
              }`}
            >
              {y}
            </button>
          ))}
          <button
            onClick={() =>
              data &&
              downloadCsv(
                `${nodeId}_pm25_${data.year}.csv`,
                ['date', 'pm25_ugm3', 'aqi_level'],
                data.days
                  .filter((d) => d.pm25 != null)
                  .map((d) => [d.date, d.pm25, d.level])
              )
            }
            disabled={!data || !stats || stats.days === 0}
            className="rounded-lg border border-line/70 bg-alt px-2 py-0.5 text-[11px] font-semibold text-muted transition hover:text-ink disabled:opacity-40"
            title={t('detail.csvTitle')}
          >
            CSV
          </button>
        </div>
      </div>

      {!data || !stats ? (
        <p className="mt-3 text-sm text-subtle">{t('common.loading')}</p>
      ) : stats.days === 0 ? (
        <p className="mt-3 text-sm text-subtle">{t('aqi.noData')}</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-[11px] text-muted">{t('aqi.mean')}</p>
              <p
                className="text-lg font-bold"
                style={meanLevel ? { color: meanLevel.color } : undefined}
              >
                {fmt1(stats.mean)} µg/m³
              </p>
              <p className="text-[10px] leading-snug text-subtle">{meanStatus}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted">{t('aqi.maxDay')}</p>
              <p className="text-lg font-bold text-ink">
                {stats.max ? `${fmt1(stats.max.v)} µg/m³` : '—'}
              </p>
              <p className="text-[10px] text-subtle">
                {stats.max ? fmtIsoDate(stats.max.date, locale) : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted">{t('aqi.aboveWho')}</p>
              <p className="text-lg font-bold text-amber-500">{stats.aboveWhoDaily}</p>
              <p className="text-[10px] text-subtle">
                {stats.days - stats.aboveWhoDaily} / {stats.days}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted">{t('aqi.daysWithData')}</p>
              <p className="text-lg font-bold text-ink">{stats.days}</p>
              <p className="text-[10px] text-subtle">{t('aqi.limits')}</p>
            </div>
          </div>

          <div className="mt-4 space-y-1 overflow-x-auto">
            {byMonth.map((days, mi) => {
              const monthName = new Date(2020, mi, 1).toLocaleDateString(locale, {
                month: 'short'
              });
              return (
                <div key={mi} className="flex items-center gap-2">
                  <span className="w-7 shrink-0 text-[10px] text-subtle">{monthName}</span>
                  <div className="flex gap-[2px]">
                    {days.map((d) => {
                      const color =
                        d.pm25 != null
                          ? (AQI_LEVELS.find((l) => l.key === d.level)?.color ?? '#6B7280')
                          : undefined;
                      const title =
                        d.pm25 != null && d.level
                          ? t('aqi.cellTitle', {
                              date: fmtIsoDate(d.date, locale),
                              v: fmt1(d.pm25),
                              level: t('aqi.' + d.level)
                            })
                          : `${fmtIsoDate(d.date, locale)} · —`;
                      return (
                        <div
                          key={d.date}
                          title={title}
                          className={`h-3 w-3 shrink-0 rounded-[3px] sm:h-3.5 sm:w-3.5 ${
                            color ? '' : 'border border-line/40 bg-alt'
                          }`}
                          style={color ? { background: color } : undefined}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-subtle">
            {AQI_LEVELS.map((l) => (
              <span key={l.key} className="flex items-center gap-1">
                <i
                  className="inline-block h-2 w-2 rounded-sm"
                  style={{ background: l.color }}
                />
                {t('aqi.' + l.key)}
              </span>
            ))}
            <span className="ml-auto">{t('aqi.note')}</span>
          </div>
        </>
      )}
    </section>
  );
}
