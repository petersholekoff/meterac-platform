import { useEffect, useState } from 'react';

export type AdminTab = 'status' | 'suspects' | 'quality' | 'ops' | 'edit';

export type Route =
  | { page: 'home' }
  | { page: 'cameras' }
  | { page: 'map' }
  | { page: 'about' }
  | { page: 'compare' }
  | { page: 'admin'; tab: AdminTab }
  | { page: 'node'; id: string };

function parseSegments(clean: string): Route {
  const parts = clean.split('/').filter(Boolean);
  if (parts[0] === 'node' && parts[1]) {
    let id = parts[1];
    try {
      id = decodeURIComponent(id);
    } catch {
      /* оставяме суровото ID */
    }
    return { page: 'node', id };
  }
  if (parts[0] === 'cameras') return { page: 'cameras' };
  if (parts[0] === 'map') return { page: 'map' };
  if (parts[0] === 'about') return { page: 'about' };
  if (parts[0] === 'compare') return { page: 'compare' };
  // Старият #/status вече е част от администрацията.
  if (parts[0] === 'status') return { page: 'admin', tab: 'status' };
  if (parts[0] === 'admin') {
    const tab = parts[1];
    return {
      page: 'admin',
      tab:
        tab === 'suspects' || tab === 'quality' || tab === 'ops' || tab === 'edit'
          ? tab
          : 'status'
    };
  }
  return { page: 'home' };
}

/** Маршрут от pathname (напр. /node/N25, /admin/suspects). */
export function parsePath(pathname: string): Route {
  return parseSegments(pathname.split('?')[0]);
}

/** Стар hash формат (#/node/N25?metric=t) — за обратна съвместимост. */
export function parseHash(hash: string): Route {
  return parseSegments(hash.replace(/^#\/?/, '').split('?')[0]);
}

function routeToPath(route: Route): string {
  switch (route.page) {
    case 'node':
      return `/node/${encodeURIComponent(route.id)}`;
    case 'cameras':
      return '/cameras';
    case 'map':
      return '/map';
    case 'about':
      return '/about';
    case 'compare':
      return '/compare';
    case 'admin':
      return route.tab === 'status' ? '/admin/status' : `/admin/${route.tab}`;
    default:
      return '/';
  }
}

/** Превръща стар hash URL (#/node/N25?metric=t) в path URL (/node/N25?metric=t). */
function legacyHashTarget(hash: string): string | null {
  if (!hash.startsWith('#/')) return null;
  const raw = hash.slice(1);
  const qIndex = raw.indexOf('?');
  const pathPart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const query = qIndex >= 0 ? raw.slice(qIndex) : '';
  return routeToPath(parseSegments(pathPart)) + query;
}

function currentRoute(): Route {
  const legacy = legacyHashTarget(window.location.hash);
  if (legacy) {
    window.history.replaceState(null, '', legacy);
    return parsePath(window.location.pathname);
  }
  return parsePath(window.location.pathname);
}

export function navigate(path: string) {
  const target = path.startsWith('/') ? path : '/' + path;
  const current = window.location.pathname + window.location.search;
  if (current === target) return;
  window.history.pushState(null, '', target);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** Query параметрите от адреса (напр. /map?mode=heat&metric=pm25). */
export function readHashParams(): URLSearchParams {
  return new URLSearchParams(window.location.search);
}

/**
 * Обновява query параметрите в адреса без нова история
 * (за споделяеми линкове към състоянието на картата/графиката/сравнението).
 */
export function updateHashParams(
  path: string,
  params: Record<string, string | number | null | undefined>
): void {
  const clean = path.split('?')[0];
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v == null || v === '') continue;
    sp.set(k, String(v));
  }
  const qs = sp.toString();
  const target = (clean.startsWith('/') ? clean : '/' + clean) + (qs ? `?${qs}` : '');
  const current = window.location.pathname + window.location.search;
  if (current !== target) window.history.replaceState(null, '', target);
}

export function goBack() {
  if (window.history.length > 1) window.history.back();
  else navigate('/');
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(currentRoute);
  useEffect(() => {
    const onChange = () => setRoute(currentRoute());
    window.addEventListener('popstate', onChange);
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('popstate', onChange);
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  return route;
}
