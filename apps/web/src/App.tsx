import { useEffect, useState } from 'react';
import type { ApiNode, CameraInfo } from './types';
import { fetchCameras, fetchNodes } from './api';
import { StationList } from './components/StationList';
import { StationDetail } from './components/StationDetail';
import { CameraList } from './components/CameraList';
import { MapView } from './components/MapView';
import { AboutPage } from './components/AboutPage';
import { ComparePage } from './components/ComparePage';
import { goBack, navigate, useRoute } from './router';

const FAV_KEY = 'meterac-favorites';
const THEME_KEY = 'meterac-theme';

export default function App() {
  const route = useRoute();
  const [nodes, setNodes] = useState<ApiNode[]>([]);
  const [cameras, setCameras] = useState<CameraInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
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

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchNodes()
        .then((n) => {
          if (!cancelled) {
            setNodes(n);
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
    if (route.page !== 'cameras') return;
    let cancelled = false;
    fetchCameras()
      .then((c) => {
        if (!cancelled) setCameras(c);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [route.page]);

  const toggleFavorite = (id: string) =>
    setFavorites((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]));

  return (
    <div className="min-h-screen bg-bg text-ink">
      <header className="sticky top-0 z-10 border-b border-line/50 bg-bg/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-3 text-left transition hover:opacity-80"
            aria-label="Начало"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-magenta to-purple text-sm font-black">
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
            className="text-[11px] text-subtle transition hover:text-magenta"
          >
            meter.ac ↗
          </a>
          <button
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            className="ml-auto rounded-xl border border-line/70 bg-alt px-3 py-2 text-sm text-muted transition hover:text-ink"
            aria-label="Смени темата"
            title={theme === 'dark' ? 'Светла тема' : 'Тъмна тема'}
          >
            {theme === 'dark' ? '☀' : '☾'}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5">
        {route.page === 'node' ? (
          <StationDetail
            id={route.id}
            favorite={favorites.includes(route.id)}
            onStar={() => toggleFavorite(route.id)}
            onBack={goBack}
          />
        ) : (
          <>
            <div className="mb-5 inline-flex flex-wrap rounded-xl border border-line/70 bg-alt p-1">
              <SegButton active={route.page === 'home'} onClick={() => navigate('/')}>
                Станции
              </SegButton>
              <SegButton active={route.page === 'compare'} onClick={() => navigate('/compare')}>
                Сравнение
              </SegButton>
              <SegButton active={route.page === 'cameras'} onClick={() => navigate('/cameras')}>
                Камери{cameras.length ? ` (${cameras.length})` : ''}
              </SegButton>
              <SegButton active={route.page === 'map'} onClick={() => navigate('/map')}>
                Карта
              </SegButton>
              <SegButton active={route.page === 'about'} onClick={() => navigate('/about')}>
                За meter.ac
              </SegButton>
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
              <MapView nodes={nodes} onSelect={(id) => navigate(`/node/${id}`)} />
            ) : route.page === 'compare' ? (
              <ComparePage nodes={nodes} favorites={favorites} />
            ) : (
              <AboutPage />
            )}
          </>
        )}
      </main>
    </div>
  );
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
      className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
        active ? 'bg-magenta/15 text-magenta' : 'text-muted hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}
