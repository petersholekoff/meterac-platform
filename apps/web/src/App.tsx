import { lazy, Suspense, useEffect, useState } from 'react';
import type { ApiNode, CameraInfo } from './types';
import { fetchCameras, fetchNodes } from './api';
import { StationList } from './components/StationList';
import { CameraList } from './components/CameraList';
import { AboutPage } from './components/AboutPage';
import { MobileNav } from './components/MobileNav';
import { goBack, navigate, useRoute } from './router';
import { useI18n } from './i18n';

// Тежките страници (Leaflet/ECharts) се зареждат при първо посещение.
const StationDetail = lazy(() =>
  import('./components/StationDetail').then((m) => ({ default: m.StationDetail }))
);
const MapView = lazy(() => import('./components/MapView').then((m) => ({ default: m.MapView })));
const ComparePage = lazy(() =>
  import('./components/ComparePage').then((m) => ({ default: m.ComparePage }))
);
const AdminPage = lazy(() =>
  import('./components/AdminPage').then((m) => ({ default: m.AdminPage }))
);

const FAV_KEY = 'meterac-favorites';
const THEME_KEY = 'meterac-theme';

export default function App() {
  const route = useRoute();
  const { t, lang, setLang } = useI18n();
  const [nodes, setNodes] = useState<ApiNode[]>([]);
  const [cameras, setCameras] = useState<CameraInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
  );

  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAV_KEY);
      return raw ? (JSON.parse(raw) as string[]) : ['N25'];
    } catch {
      return ['N25'];
    }
  });

  useEffect(() => {
    localStorage.setItem(FAV_KEY, JSON.stringify(favorites));
  }, [favorites]);

  // Заглавие на таба и meta описание според текущата страница/станция.
  useEffect(() => {
    const pageTitles: Record<string, string> = {
      home: t('nav.stations'),
      compare: t('nav.compare'),
      map: t('nav.map'),
      cameras: t('nav.cameras'),
      about: t('nav.about'),
      admin: t('nav.admin')
    };
    let title = `${pageTitles[route.page] ?? ''} — MeterAC Platform`;
    let desc = t('meta.description');
    if (route.page === 'node') {
      const n = nodes.find((x) => x.id === route.id);
      const name = n ? `${n.name} (${n.id})` : route.id;
      title = `${name} — MeterAC Platform`;
      desc = t('meta.node', { name });
    } else if (route.page === 'home') {
      title = `MeterAC Platform — ${t('nav.stations')}`;
    }
    const canonical = window.location.origin + window.location.pathname;
    const shareUrl = canonical + window.location.search;
    document.title = title;
    setMeta('meta[name="description"]', desc);
    setMeta(
      'meta[name="robots"]',
      route.page === 'admin' ? 'noindex,nofollow' : 'index,follow,max-image-preview:large'
    );
    setMeta('meta[property="og:title"]', title);
    setMeta('meta[property="og:description"]', desc);
    setMeta('meta[name="twitter:title"]', title);
    setMeta('meta[name="twitter:description"]', desc);
    setMeta('meta[property="og:url"]', shareUrl);
    const canonicalLink = document.querySelector('link[rel="canonical"]');
    if (canonicalLink) canonicalLink.setAttribute('href', canonical);
  }, [route, nodes, t]);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchNodes()
        .then((n) => {
          if (!cancelled) {
            setNodes((prev) => (JSON.stringify(prev) === JSON.stringify(n) ? prev : n));
            setError(null);
          }
        })
        .catch((e: unknown) => {
          if (!cancelled) setError(e instanceof Error ? e.message : String(e));
        });
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchCameras()
        .then((c) => {
          if (!cancelled) {
            setCameras((prev) => (JSON.stringify(prev) === JSON.stringify(c) ? prev : c));
          }
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const toggleFavorite = (id: string) =>
    setFavorites((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));

  const tabs = [
    { page: 'home', label: t('nav.stations'), path: '/' },
    { page: 'compare', label: t('nav.compare'), path: '/compare' },
    { page: 'map', label: t('nav.map'), path: '/map' },
    {
      page: 'cameras',
      label: t('nav.cameras') + (cameras.length ? ` (${cameras.length})` : ''),
      path: '/cameras'
    },
    { page: 'about', label: t('nav.about'), path: '/about' },
    { page: 'admin', label: t('nav.admin'), path: '/admin' }
  ] as const;

  return (
    <div className="min-h-screen bg-bg text-ink">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:text-ink"
      >
        {t('common.skipToContent')}
      </a>
      <header className="sticky top-0 z-10 border-b border-line/50 bg-bg/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-3 text-left transition hover:opacity-80"
            aria-label={t('nav.home')}
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-magenta to-purple text-sm font-black text-white">
              M
            </div>
            <p className="text-sm font-bold leading-tight">
              MeterAC <span className="text-magenta">Platform</span>
            </p>
          </button>
          <a
            href="https://meter.ac"
            target="_blank"
            rel="noreferrer"
            className="hidden text-[11px] text-subtle transition hover:text-magenta sm:inline"
          >
            meter.ac ↗
          </a>

          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={() => setLang(lang === 'bg' ? 'en' : 'bg')}
              className="rounded-xl border border-line/70 bg-alt px-3 py-1.5 text-[11px] font-bold uppercase text-muted transition hover:text-ink"
              aria-label={t('common.langToggle')}
              title={t('common.langToggle')}
            >
              {lang}
            </button>
            <button
              onClick={() => setTheme((th) => (th === 'dark' ? 'light' : 'dark'))}
              className="rounded-xl border border-line/70 bg-alt px-3 py-1.5 text-sm text-muted transition hover:text-ink"
              aria-label={t('common.themeToggle')}
              title={theme === 'dark' ? t('common.themeToLight') : t('common.themeToDark')}
            >
              {theme === 'dark' ? '☀' : '☾'}
            </button>
          </div>
        </div>
      </header>

      {!online && (
        <div className="border-b border-amber-400/30 bg-amber-400/10 px-4 py-1.5 text-center text-xs font-semibold text-amber-500">
          {t('common.offline')}
        </div>
      )}

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-5 pb-24 outline-none sm:pb-5">
        <Suspense
          fallback={
            <div className="rounded-2xl border border-line/70 bg-card p-8 text-center text-sm text-subtle">
              {t('common.loading')}
            </div>
          }
        >
          {route.page === 'node' ? (
            <StationDetail
              id={route.id}
              favorite={favorites.includes(route.id)}
              camera={cameras.find((c) => c.node_id === route.id) ?? null}
              onStar={() => toggleFavorite(route.id)}
              onBack={goBack}
            />
          ) : (
            <>
              <div className="mb-5 hidden flex-wrap rounded-xl border border-line/70 bg-alt p-1 sm:inline-flex">
                {tabs.map((tab) => (
                  <SegButton
                    key={tab.page}
                    active={route.page === tab.page}
                    onClick={() => navigate(tab.path)}
                  >
                    {tab.label}
                  </SegButton>
                ))}
              </div>

              {route.page === 'home' ? (
                <StationList
                  nodes={nodes}
                  favorites={favorites}
                  error={error}
                  onToggleFavorite={toggleFavorite}
                  onSelect={(id) => navigate(`/node/${id}`)}
                />
              ) : route.page === 'cameras' ? (
                <CameraList cameras={cameras} />
              ) : route.page === 'map' ? (
                <MapView
                  nodes={nodes}
                  cameras={cameras}
                  onSelect={(id) => navigate(`/node/${id}`)}
                />
              ) : route.page === 'compare' ? (
                <ComparePage nodes={nodes} favorites={favorites} />
              ) : route.page === 'about' ? (
                <AboutPage />
              ) : (
                <AdminPage tab={route.tab} />
              )}
            </>
          )}
        </Suspense>
      </main>

      {route.page !== 'node' && <MobileNav />}
    </div>
  );
}

function setMeta(selector: string, content: string) {
  const el = document.querySelector(selector);
  if (el) el.setAttribute('content', content);
}

function SegButton({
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
      aria-current={active ? 'page' : undefined}
      className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
        active ? 'bg-magenta/15 text-magenta' : 'text-muted hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}
