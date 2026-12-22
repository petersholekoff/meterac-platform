import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { ApiNode } from '../types';
import { fmt0, fmt1 } from '../format';
import { useI18n } from '../i18n';

interface Props {
  nodes: ApiNode[];
  onSelect: (id: string) => void;
}

const BULGARIA: [number, number] = [42.7339, 25.4858];

type StatusFilter = 'all' | 'active' | 'online' | 'offline';

const FILTERS: { key: StatusFilter; labelKey: string }[] = [
  { key: 'all', labelKey: 'map.all' },
  { key: 'active', labelKey: 'map.active' },
  { key: 'online', labelKey: 'map.online' },
  { key: 'offline', labelKey: 'map.offline' }
];

const matchesFilter = (n: ApiNode, filter: StatusFilter): boolean => {
  if (filter === 'all') return true;
  if (filter === 'active') return n.active === 1;
  if (filter === 'online') return n.active !== 1 && n.online === 1;
  return n.active !== 1 && n.online !== 1;
};

export function MapView({ nodes, onSelect }: Props) {
  const { t } = useI18n();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelect);
  const [filter, setFilter] = useState<StatusFilter>('all');
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current).setView(BULGARIA, 7);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    const observer = new ResizeObserver(() => m.invalidateSize());
    observer.observe(el.current);
    return () => {
      observer.disconnect();
      m.remove();
      map.current = null;
      layer.current = null;
    };
  }, []);

  useEffect(() => {
    const l = layer.current;
    if (!l) return;
    l.clearLayers();
    for (const n of nodes) {
      if (n.lat == null || n.lon == null) continue;
      if (!matchesFilter(n, filter)) continue;
      const color = n.active === 1 ? '#34D399' : n.online === 1 ? '#FACC15' : '#6B7280';
      const marker = L.circleMarker([n.lat, n.lon], {
        radius: 6,
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: 0.75
      });
      marker.bindPopup(
        `<div style="min-width:170px;font-family:system-ui">
           <b>${escapeHtml(n.name)}</b><br/>
           <span style="color:#8A93A3">${n.id}${n.altitude != null ? ` · ${Math.round(n.altitude)} m` : ''}</span><br/>
           T: ${fmt1(n.t)} °C · RH: ${fmt0(n.rh)} %<br/>
           ${t('map.pressure')}: ${fmt1(n.p_sea)} hPa<br/>
           PM2.5: ${fmt0(n.pm25)} · CPM: ${fmt0(n.cpm)}<br/>
           <a href="#" data-node="${n.id}" style="color:#D946EF;font-weight:600">${t('map.openStation')}</a>
         </div>`
      );
      marker.on('popupopen', (e) => {
        const link = (e.popup.getElement() as HTMLElement | null)?.querySelector('a[data-node]');
        link?.addEventListener('click', (ev) => {
          ev.preventDefault();
          onSelectRef.current(n.id);
        });
      });
      marker.addTo(l);
    }
  }, [nodes, filter, t]);

  return (
    <div className="relative">
      <div
        ref={el}
        className="h-[70vh] min-h-[420px] w-full overflow-hidden rounded-2xl border border-line/50"
      />
      <div className="absolute right-3 top-3 z-[500] flex flex-wrap gap-1 rounded-lg bg-bg/90 p-1 text-[11px] backdrop-blur">
        {FILTERS.map((f) => {
          const count = nodes.filter((n) => matchesFilter(n, f.key)).length;
          return (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-md px-2 py-1 font-semibold transition ${
                filter === f.key ? 'bg-magenta/15 text-magenta' : 'text-muted hover:text-ink'
              }`}
            >
              {t(f.labelKey)} {count}
            </button>
          );
        })}
      </div>
      <div className="pointer-events-none absolute bottom-4 left-4 z-[500] flex flex-wrap gap-3 rounded-lg bg-bg/85 px-3 py-2 text-[11px] text-muted backdrop-blur">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400" />{' '}
          {t('map.legendActive')}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-full bg-yellow-400" />{' '}
          {t('map.legendOnline')}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-full bg-subtle" />{' '}
          {t('map.legendOffline')}
        </span>
      </div>
    </div>
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
