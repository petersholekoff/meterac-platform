import { useEffect, useState } from 'react';
import type { Summary } from '../types';
import { fetchSummary } from '../api';

export function AboutPage() {
  const [summary, setSummary] = useState<Summary | null>(null);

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
      <section className="rounded-2xl border border-white/5 bg-card p-6">
        <h1 className="text-2xl font-bold">
          За <span className="text-magenta">METER.AC</span>
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted">
          METER.AC е отворена, многослойна мрежа за непрекъснат мониторинг на атмосферата,
          климата и околната среда в България. Измерванията са с висока времева резолюция
          (5 минути) от равномерно разпределени наземни станции — от градове до планински
          върхове. Данните са публични под лиценз <b className="text-white">CC0</b> и се
          разпространяват по принципите на FAIR данните.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Станции" value={summary ? String(summary.nodes) : '…'} />
          <Stat
            label="Активни сега"
            value={summary ? String(summary.active) : '…'}
            color="text-emerald-400"
          />
          <Stat label="Записа в архива" value="90+ млн." />
          <Stat label="Данни от" value="2018" />
        </div>
      </section>

      <section className="rounded-2xl border border-white/5 bg-card p-6">
        <h2 className="text-lg font-bold">Екип</h2>
        <p className="mt-1 text-xs text-muted">
          Хората, които стоят зад METER.AC (по публикации и официалните страници на мрежата).
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Person
            name="д-р Атанас Терзийски"
            role="Контакт за информация · C.lab, Пловдивски университет"
            bio="Гл. ас. д-р в Химическия факултет (аналитична и компютърна химия), доктор по атмосферна химия от University of Duisburg-Essen. Участва в създаването и изграждането на METER.AC; съосновател и CEO на Nature Tech Ltd."
            href="https://atanas.uni-plovdiv.net/"
            linkLabel="Профил"
          />
          <Person
            name="инж. Стоян Тенев"
            role="Контакт за информация · Пловдивски университет"
            bio="Хардуер и firmware на станциите в мрежата — по данни от публикациите на екипа, в които е съавтор."
          />
          <Person
            name="Ведрин Желязков"
            role="Ideaconsult Ltd. / IDEAconsult"
            bio="Софтуер и бази данни в инфраструктурата на METER.AC; съавтор в основните публикации за мрежата."
          />
          <Person
            name="проф. Николай Кочев"
            role="Химически факултет, Пловдивски университет"
            bio="Съавтор и corresponding автор на статията за METER.AC в сп. Data (2020)."
          />
        </div>
      </section>

      <section className="rounded-2xl border border-white/5 bg-card p-6">
        <h2 className="text-lg font-bold">Институции</h2>
        <p className="mt-1 text-xs text-muted">METER.AC се разработва и поддържа съвместно от:</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Org name="C.lab" note="Пловдивски университет, Химически факултет" href="https://cart.uni-plovdiv.net/" />
          <Org name="MJ Investment Group Ltd." note="Емджи Инвестмънт Груп ООД" />
          <Org name="БЕО Мусала" note="ИЯИЯЕ, Българска академия на науките" href="http://beo-db.inrne.bas.bg/" />
          <Org name="НИГГГ" note="Национален институт по геофизика, геодезия и география, БАН" href="http://www.niggg.bas.bg/en/" />
          <Org name="Институт по астрономия и НАО" note="Българска академия на науките" href="http://www.astro.bas.bg/index.php" />
          <Org name="Nature Tech Ltd." note="Spin-off на C.lab" href="https://naturetech.bg/" />
        </div>
      </section>

      <section className="rounded-2xl border border-white/5 bg-card p-6">
        <h2 className="text-lg font-bold">Публикации</h2>
        <div className="mt-4 space-y-3">
          <Publication
            title="METER.AC: Live Open Access Atmospheric Monitoring Data for Bulgaria with High Spatiotemporal Resolution"
            meta="Data 2020, 5(2), 36 · Terziyski, Tenev, Jeliazkov, Jeliazkova, Kochev"
            href="https://doi.org/10.3390/data5020036"
          />
          <Publication
            title="Multilayer Open Network for Environmental and Climate Monitoring – METER.AC"
            meta="Българско списание по метеорология и хидрология, 29/1, 2025"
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

      <section className="rounded-2xl border border-white/5 bg-card p-6">
        <h2 className="text-lg font-bold">Нашата платформа</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
          <b className="text-white">MeterAC Platform</b> е независим локален архив и
          интерфейс върху публичните данни на METER.AC. Тъй като meter.ac не предоставя
          API и филтри по период, платформата систематично изтегля данните, съхранява ги в
          собствена база и предлага бързо търсене, графики, карта и камери.
        </p>
        <ul className="mt-3 space-y-1.5 text-sm text-muted">
          <li>• Пълен архив: 90+ млн. 5-минутни записа от всички станции + дневни агрегати от 2018</li>
          <li>• Графики по метрика и период (6H → 10Y), карта и видео камери</li>
          <li>• REST API (JSON) за всички данни</li>
          <li>• Стек: SQLite, Node.js ingest worker, Fastify, React + Tailwind + ECharts + Leaflet</li>
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href="https://github.com/petersholekoff/meterac-platform"
            target="_blank"
            rel="noreferrer"
            className="rounded-full border border-white/10 bg-alt px-3 py-1.5 text-xs font-semibold text-muted transition hover:text-white"
          >
            GitHub ↗
          </a>
          <span className="rounded-full border border-white/10 bg-alt px-3 py-1.5 text-xs text-subtle">
            Лиценз: PolyForm Noncommercial 1.0.0
          </span>
        </div>
      </section>

      <section className="rounded-2xl border border-white/5 bg-card p-6">
        <h2 className="text-lg font-bold">Връзки</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          <LinkPill href="https://meter.ac" label="meter.ac" />
          <LinkPill href="https://blogs.uni-plovdiv.net/atmos/about" label="За нас" />
          <LinkPill href="https://meter.ac/gs/nodes/html/contacts.html" label="Контакти" />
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
    <div className="rounded-xl border border-white/5 bg-alt px-3 py-2.5">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={`mt-0.5 text-xl font-bold ${color ?? 'text-white'}`}>{value}</p>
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
    <div className="rounded-xl border border-white/5 bg-alt p-4">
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
            className="shrink-0 text-xs font-semibold text-muted transition hover:text-white"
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
      <p className="font-semibold text-white">{name}</p>
      <p className="mt-0.5 text-xs text-muted">{note}</p>
    </>
  );
  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="rounded-xl border border-white/5 bg-alt p-4 transition hover:border-magenta/40"
    >
      {content}
    </a>
  ) : (
    <div className="rounded-xl border border-white/5 bg-alt p-4">{content}</div>
  );
}

function Publication({ title, meta, href }: { title: string; meta: string; href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="block rounded-xl border border-white/5 bg-alt p-4 transition hover:border-magenta/40"
    >
      <p className="text-sm font-semibold text-white">{title}</p>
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
      className="rounded-full border border-white/10 bg-alt px-3 py-1.5 text-xs font-semibold text-muted transition hover:text-white"
    >
      {label} ↗
    </a>
  );
}
