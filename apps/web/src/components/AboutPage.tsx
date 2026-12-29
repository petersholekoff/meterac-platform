import { useEffect, useState } from 'react';
import type { Summary } from '../types';
import { fetchSummary } from '../api';
import { useI18n } from '../i18n';

export function AboutPage() {
  const { t, lang, locale } = useI18n();
  const [summary, setSummary] = useState<Summary | null>(null);
  const recordsValue =
    summary?.records != null
      ? t('about.statRecordsValue', {
          n: new Intl.NumberFormat(locale, {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1
          }).format(summary.records / 1_000_000)
        })
      : '…';

  useEffect(() => {
    let cancelled = false;
    fetchSummary()
      .then((s) => {
        if (!cancelled) setSummary(s);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-line/50 bg-card p-6">
        <h1 className="text-2xl font-bold">{t('about.title')}</h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted">{t('about.intro')}</p>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label={t('about.statStations')} value={summary ? String(summary.nodes) : '…'} />
          <Stat
            label={t('about.statActive')}
            value={summary ? String(summary.active) : '…'}
            color="text-emerald-400"
          />
          <Stat label={t('about.statRecords')} value={recordsValue} />
          <Stat
            label={t('about.statSince')}
            value={summary?.since ? summary.since.slice(0, 4) : '…'}
          />
        </div>
      </section>

      <section className="rounded-2xl border border-line/50 bg-card p-6">
        <h2 className="text-lg font-bold">{t('about.team')}</h2>
        <p className="mt-1 text-xs text-muted">{t('about.teamNote')}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Person
            name="д-р Атанас Терзийски"
            role={t('about.p1.role')}
            bio={t('about.p1.bio')}
            href="https://atanas.uni-plovdiv.net/"
            linkLabel={t('about.p1.link')}
          />
          <Person name="инж. Стоян Тенев" role={t('about.p2.role')} bio={t('about.p2.bio')} />
          <Person name="Ведрин Желязков" role={t('about.p3.role')} bio={t('about.p3.bio')} />
          <Person name="проф. Николай Кочев" role={t('about.p4.role')} bio={t('about.p4.bio')} />
        </div>
      </section>

      <section className="rounded-2xl border border-line/50 bg-card p-6">
        <h2 className="text-lg font-bold">{t('about.institutions')}</h2>
        <p className="mt-1 text-xs text-muted">{t('about.institutionsNote')}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Org
            name="C.lab"
            note={t('about.o1.note')}
            href="https://cart.uni-plovdiv.net/"
          />
          <Org name="MJ Investment Group Ltd." note={t('about.o2.note')} />
          <Org
            name="БЕО Мусала"
            note={t('about.o3.note')}
            href="http://beo-db.inrne.bas.bg/"
          />
          <Org name="НИГГГ" note={t('about.o4.note')} href="http://www.niggg.bas.bg/en/" />
          <Org
            name="Институт по астрономия и НАО"
            note={t('about.o5.note')}
            href="http://www.astro.bas.bg/index.php"
          />
          <Org name="Nature Tech Ltd." note={t('about.o6.note')} href="https://naturetech.bg/" />
        </div>
      </section>

      <section className="rounded-2xl border border-line/50 bg-card p-6">
        <h2 className="text-lg font-bold">{t('about.publications')}</h2>
        <div className="mt-4 space-y-3">
          <Publication
            title="METER.AC: Live Open Access Atmospheric Monitoring Data for Bulgaria with High Spatiotemporal Resolution"
            meta="Data 2020, 5(2), 36 · Terziyski, Tenev, Jeliazkov, Jeliazkova, Kochev"
            href="https://doi.org/10.3390/data5020036"
          />
          <Publication
            title="Multilayer Open Network for Environmental and Climate Monitoring – METER.AC"
            meta={t('about.pub2.meta')}
            href="https://meteorology.meteo.bg/global-change/files/2025/BJMH_2025_V29_N1/BJMH_29_1_2.pdf"
          />
          <Publication
            title="A Multisensor Environmental Monitoring Device"
            meta="SIELA 2020"
            href="https://doi.org/10.1109/SIELA49118.2020.9167052"
          />
          <Publication
            title="Beta and Gamma Rays Evaluation Gauge"
            meta="SIELA 2022"
            href="https://doi.org/10.1109/SIELA54794.2022.9845742"
          />
          <Publication
            title="UV Radiation Monitoring Probe"
            meta="SIELA 2022"
            href="https://doi.org/10.1109/SIELA54794.2022.9845750"
          />
          <Publication
            title="Feasibility of in situ radon monitoring using common GM counters"
            meta="RAD 2022"
            href="https://doi.org/10.21175/radproc.2022.04"
          />
        </div>
      </section>

      <section className="rounded-2xl border border-line/50 bg-card p-6">
        <h2 className="text-lg font-bold">{t('about.platform')}</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
          {t('about.platformIntro')}
        </p>
        <ul className="mt-3 space-y-1.5 text-sm text-muted">
          <li>• {t('about.platformLi1')}</li>
          <li>• {t('about.platformLi2')}</li>
          <li>• {t('about.platformLi3')}</li>
          <li>• {t('about.platformLi4')}</li>
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href="https://github.com/petersholekoff/meterac-platform"
            target="_blank"
            rel="noreferrer"
            className="rounded-full border border-line/70 bg-alt px-3 py-1.5 text-xs font-semibold text-muted transition hover:text-ink"
          >
            GitHub ↗
          </a>
          <span className="rounded-full border border-line/70 bg-alt px-3 py-1.5 text-xs text-subtle">
            {t('about.license')}
          </span>
        </div>
      </section>

      <section className="rounded-2xl border border-line/50 bg-card p-6">
        <h2 className="text-lg font-bold">{t('about.embed')}</h2>
        <p className="mt-1 text-xs text-muted">{t('about.embedNote')}</p>
        <pre className="mt-3 overflow-x-auto rounded-xl border border-line/50 bg-alt p-3 text-[11px] leading-relaxed text-muted">
          <code>{`<iframe src="${window.location.origin}/embed.html?station=N25&metric=t&lang=${lang}" width="320" height="180" style="border:0;border-radius:16px" loading="lazy"></iframe>`}</code>
        </pre>
        <p className="mt-3 text-xs text-muted">{t('about.embedScript')}</p>
        <pre className="mt-2 overflow-x-auto rounded-xl border border-line/50 bg-alt p-3 text-[11px] leading-relaxed text-muted">
          <code>{`<div data-meterac-station="N25" data-metric="t" data-lang="${lang}"></div>\n<script src="${window.location.origin}/embed.js" async></script>`}</code>
        </pre>
      </section>

      <section className="rounded-2xl border border-line/50 bg-card p-6">
        <h2 className="text-lg font-bold">{t('about.links')}</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          <LinkPill href="https://meter.ac" label="meter.ac" />
          <LinkPill href="https://blogs.uni-plovdiv.net/atmos/about" label={t('about.linkAbout')} />
          <LinkPill href="https://meter.ac/gs/nodes/html/contacts.html" label={t('about.linkContacts')} />
          <LinkPill href="https://discord.gg/CBR5HjZ" label="Discord" />
          <LinkPill href="https://t.me/meter_ac" label="Telegram" />
          <LinkPill href="https://www.facebook.com/meter.ac" label="Facebook" />
          <LinkPill href="https://naturetech.bg/" label="Nature Tech" />
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-xl border border-line/50 bg-alt px-3 py-2.5">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={`mt-0.5 text-xl font-bold ${color ?? 'text-ink'}`}>{value}</p>
    </div>
  );
}

function Person({
  name,
  role,
  bio,
  href,
  linkLabel
}: {
  name: string;
  role: string;
  bio: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <div className="rounded-xl border border-line/50 bg-alt p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{name}</p>
          <p className="text-xs text-magenta/90">{role}</p>
        </div>
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 text-xs font-semibold text-muted transition hover:text-ink"
          >
            {linkLabel ?? 'Линк'} ↗
          </a>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted">{bio}</p>
    </div>
  );
}

function Org({ name, note, href }: { name: string; note: string; href?: string }) {
  const content = (
    <>
      <p className="font-semibold text-ink">{name}</p>
      <p className="mt-0.5 text-xs text-muted">{note}</p>
    </>
  );
  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="rounded-xl border border-line/50 bg-alt p-4 transition hover:border-magenta/40"
    >
      {content}
    </a>
  ) : (
    <div className="rounded-xl border border-line/50 bg-alt p-4">{content}</div>
  );
}

function Publication({ title, meta, href }: { title: string; meta: string; href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="block rounded-xl border border-line/50 bg-alt p-4 transition hover:border-magenta/40"
    >
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-0.5 text-xs text-muted">{meta} · DOI ↗</p>
    </a>
  );
}

function LinkPill({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="rounded-full border border-line/70 bg-alt px-3 py-1.5 text-xs font-semibold text-muted transition hover:text-ink"
    >
      {label} ↗
    </a>
  );
}
