import { useEffect, useState } from 'react';

export type Route =
  | { page: 'home' }
  | { page: 'cameras' }
  | { page: 'map' }
  | { page: 'about' }
  | { page: 'compare' }
  | { page: 'node'; id: string };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'node' && parts[1]) return { page: 'node', id: parts[1] };
  if (parts[0] === 'cameras') return { page: 'cameras' };
  if (parts[0] === 'map') return { page: 'map' };
  if (parts[0] === 'about') return { page: 'about' };
  if (parts[0] === 'compare') return { page: 'compare' };
  return { page: 'home' };
}

export function navigate(path: string) {
  const target = '#' + (path.startsWith('/') ? path : '/' + path);
  if (window.location.hash === target) return;
  window.location.hash = target;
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
