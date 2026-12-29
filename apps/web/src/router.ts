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

export function parseHash(hash: string): Route {
  const clean = hash.replace(/^#\/?/, '').split('?')[0];
  const parts = clean.split('/').filter(Boolean);
  if (parts[0] === 'node' && parts[1]) return { page: 'node', id: parts[1] };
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

export function navigate(path: string) {
  const target = '#' + (path.startsWith('/') ? path : '/' + path);
  if (window.location.hash === target) return;
  window.location.hash = target;
}

/** Query параметрите след „?“ в hash-а (напр. #/map?mode=heat&metric=pm25). */
export function readHashParams(): URLSearchParams {
  const i = window.location.hash.indexOf('?');
  return new URLSearchParams(i >= 0 ? window.location.hash.slice(i + 1) : '');
}

/**
 * Обновява query параметрите в адреса без нова история и без hashchange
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
  const target = '#' + (clean.startsWith('/') ? clean : '/' + clean) + (qs ? `?${qs}` : '');
  if (window.location.hash !== target) window.history.replaceState(null, '', target);
}

export function goBack() {
  if (window.history.length > 1) window.history.back();
  else navigate('/');
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
