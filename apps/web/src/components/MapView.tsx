import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { ApiNode } from '../types';
import { fmt0, fmt1 } from '../format';
import { useI18n } from '../i18n';
import { renderTemperatureField, tempGradientCss, usableForField, BULGARIA_BOUNDS, TEMP_MAX, TEMP_MIN } from '../temperature';

interface Props {
  nodes: ApiNode[];
  onSelect: (id: string) => void;
}

// Английските имена от geoBoundaries → български.
const OBLASTI_BG: Record<string, string> = {
  Blagoevgrad: 'Благоевград',
  Burgas: 'Бургас',
  Dobrich: 'Добрич',
  Gabrovo: 'Габрово',
  Haskovo: 'Хасково',
  Kardzhali: 'Кърджали',
  Kyustendil: 'Кюстендил',
  Lovech: 'Ловеч',
  Montana: 'Монтана',
  Pazardzhik: 'Пазарджик',
  Pernik: 'Перник',
  Pleven: 'Плевен',
  Plovdiv: 'Пловдив',
  Razgrad: 'Разград',
  Ruse: 'Русе',
  Shumen: 'Шумен',
  Silistra: 'Силистра',
  Sliven: 'Сливен',
  Smolyan: 'Смолян',
  Sofia: 'София (област)',
  'Sofia City': 'София (град)',
  'Stara Zagora': 'Стара Загора',
  Targovishte: 'Търговище',
  Varna: 'Варна',
  'Veliko Tarnovo': 'Велико Търново',
  Vidin: 'Видин',
  Vratsa: 'Враца',
  Yambol: 'Ямбол'
};

type StatusFilter = 'all' | 'active' | 'offline';

const FILTERS: { key: StatusFilter; labelKey: string }[] = [
  { key: 'all', labelKey: 'map.all' },
  { key: 'active', labelKey: 'map.active' },
  { key: 'offline', labelKey: 'map.offline' }
];

const matchesFilter = (n: ApiNode, filter: StatusFilter): boolean => {
  if (filter === 'all') return true;
  if (filter === 'active') return n.active === 1;
  return n.active !== 1;
};

export function MapView({ nodes, onSelect }: Props) {
  const { t } = useI18n();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const regions = useRef<L.GeoJSON | null>(null);
  const maskLayer = useRef<L.GeoJSON | null>(null);
  const outline = useRef<GeoJSON.Polygon | GeoJSON.MultiPolygon | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const onSelectRef = useRef(onSelect);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [mode, setMode] = useState<'stations' | 'temp'>('stations');
  const overlay = useRef<L.ImageOverlay | null>(null);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!el.current || map.current) return;
    const bounds = L.latLngBounds(BULGARIA_BOUNDS);
    const m = L.map(el.current, {
      maxBounds: bounds.pad(0.6),
      maxBoundsViscosity: 0.8,
      zoomSnap: 0.5,
      zoomDelta: 0.5
    }).fitBounds(bounds);
    m.setMinZoom(m.getBoundsZoom(bounds));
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
      regions.current = null;
    };
  }, []);

  // Граници на областите + затъмняване извън България (зареждат се веднъж).
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/bg-oblasti.geojson').then((r) => r.json()),
      fetch('/bg-outline.geojson').then((r) => r.json())
    ])
      .then(([oblasti, outlineData]) => {
        if (cancelled || !map.current) return;
        const geometry = outlineData.features[0].geometry as
          | GeoJSON.Polygon
          | GeoJSON.MultiPolygon;
        outline.current = geometry;

        const polygons =
          geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
        const rings = polygons.map((p) => p[0]);
        const worldRing: [number, number][] = [
          [-180, -85],
          [180, -85],
          [180, 85],
          [-180, 85],
          [-180, -85]
        ];
        const mask: GeoJSON.Feature = {
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: [worldRing, ...rings] }
        };
        maskLayer.current = L.geoJSON(mask, {
          style: { stroke: false, fillColor: '#0B0D12', fillOpacity: 0.5 },
          interactive: false
        }).addTo(map.current);

        regions.current = L.geoJSON(oblasti, {
          style: { color: '#1E293B', weight: 1, opacity: 0.75, fillOpacity: 0 },
          onEachFeature: (feature, l) => {
            const name =
              OBLASTI_BG[feature.properties?.shapeName] ?? feature.properties?.shapeName;
            if (name) l.bindTooltip(name, { sticky: true });
          }
        }).addTo(map.current);

        setDataVersion((v) => v + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      regions.current?.remove();
      regions.current = null;
      maskLayer.current?.remove();
      maskLayer.current = null;
    };
  }, []);

  useEffect(() => {
    const l = layer.current;
    const m = map.current;
    if (!l || !m) return;
    l.clearLayers();
    if (overlay.current) {
      overlay.current.remove();
      overlay.current = null;
    }

    if (mode === 'temp') {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const draw = () => {
        const b = m.getBounds();
        // Малък запас около изгледа, за да няма бели ръбове при разместване.
        const padLat = (b.getNorth() - b.getSouth()) * 0.1;
        const padLon = (b.getEast() - b.getWest()) * 0.1;
        const field = renderTemperatureField(
          nodes,
          [
            [b.getSouth() - padLat, b.getWest() - padLon],
            [b.getNorth() + padLat, b.getEast() + padLon]
          ],
          outline.current
        );
        if (!field) return;
        if (overlay.current) {
          overlay.current.setBounds(L.latLngBounds(field.bounds));
          overlay.current.setUrl(field.url);
        } else {
          overlay.current = L.imageOverlay(field.url, field.bounds, { opacity: 0.65 }).addTo(m);
        }
        l.clearLayers();
        for (const c of field.cities) {
          L.marker([c.lat, c.lon], {
            interactive: false,
            icon: L.divIcon({
              className: '',
              html: `<span style="display:block;text-align:center;font:800 12px/14px Inter,system-ui;color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.95),0 0 6px rgba(0,0,0,.6)">${Math.round(c.t)}°</span>`,
              iconSize: [40, 14],
              iconAnchor: [20, 7]
            })
          }).addTo(l);
        }
        regions.current?.bringToFront();
      };
      draw();
      // Още едно чертане след първия layout (шрифтове, скролбар, размери на контейнера).
      const raf = requestAnimationFrame(draw);
      const onMove = () => {
        clearTimeout(timer);
        timer = setTimeout(draw, 200);
      };
      m.on('moveend zoomend resize', onMove);
      return () => {
        cancelAnimationFrame(raf);
        m.off('moveend zoomend resize', onMove);
        clearTimeout(timer);
      };
    }

    for (const n of nodes) {
      if (n.lat == null || n.lon == null) continue;
      if (!matchesFilter(n, filter)) continue;
      const color = n.active === 1 ? '#34D399' : '#6B7280';
      const marker = L.circleMarker([n.lat, n.lon], {
        radius: 6,
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: 0.75
      });
      marker.bindPopup(
        n.suspect === 1
          ? `<div style="min-width:170px;font-family:system-ui">
               <b>${escapeHtml(n.name)}</b><br/>
               <span style="color:#8A93A3">${n.id}${n.altitude != null ? ` · ${Math.round(n.altitude)} m` : ''}</span><br/>
               <span style="color:#F59E0B">⚠ ${t('list.suspect')}</span><br/>
               <a href="#" data-node="${n.id}" style="color:#D946EF;font-weight:600">${t('map.openStation')}</a>
             </div>`
          : `<div style="min-width:170px;font-family:system-ui">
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
  }, [nodes, filter, t, mode, dataVersion]);

  return (
    <div className="relative">
      <div
        ref={el}
        className="h-[70vh] min-h-[420px] w-full overflow-hidden rounded-2xl border border-line/50"
      />
      <div className="absolute right-3 top-3 z-[500] flex flex-col items-end gap-1">
        <div className="flex gap-1 rounded-lg bg-bg/90 p-1 text-[11px] backdrop-blur">
          {(
            [
              { key: 'stations', label: t('map.layerStations') },
              { key: 'temp', label: t('map.layerTemp') }
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              onClick={() => setMode(item.key)}
              className={`rounded-md px-2 py-1 font-semibold transition ${
                mode === item.key ? 'bg-magenta/15 text-magenta' : 'text-muted hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {mode === 'stations' && (
          <div className="flex flex-wrap gap-1 rounded-lg bg-bg/90 p-1 text-[11px] backdrop-blur">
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
        )}
      </div>
      {mode === 'stations' ? (
        <div className="pointer-events-none absolute bottom-4 left-4 z-[500] flex flex-wrap gap-3 rounded-lg bg-bg/85 px-3 py-2 text-[11px] text-muted backdrop-blur">
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400" />{' '}
            {t('map.legendActive')}
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full bg-subtle" />{' '}
            {t('map.legendOffline')}
          </span>
        </div>
      ) : (
        <div className="pointer-events-none absolute bottom-4 left-4 z-[500] rounded-lg bg-bg/85 px-3 py-2 text-[11px] text-muted backdrop-blur">
          <div className="flex items-center justify-between gap-2">
            <span>{TEMP_MIN} °C</span>
            <span>{TEMP_MAX} °C</span>
          </div>
          <div className="mt-1 h-2 w-44 rounded-full" style={{ background: tempGradientCss() }} />
          <p className="mt-1 text-[10px] text-subtle">
            {t('map.tempNote', {
              n: nodes.filter(usableForField).length
            })}
          </p>
        </div>
      )}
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
