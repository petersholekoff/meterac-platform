import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { ApiNode, CameraInfo, Timelapse } from '../types';
import { fetchTimelapse } from '../api';
import { fmt0, fmt1 } from '../format';
import { useI18n } from '../i18n';
import {
  BULGARIA_BOUNDS,
  fieldDef,
  fieldGradientCss,
  fieldRgb,
  FIELD_DEFS,
  formatFieldValue,
  metricValue,
  hasHardSuspect,
  buildFieldGrid,
  drawFieldGrid,
  renderField,
  renderFieldGrid,
  usableForField,
  type FieldGrid,
  type FieldImage,
  type FieldPoint
} from '../field';
import { readHashParams, updateHashParams } from '../router';

interface Props {
  nodes: ApiNode[];
  cameras: CameraInfo[];
  onSelect: (id: string) => void;
}

type StatusFilter = 'all' | 'active' | 'offline' | 'suspects';
type MapMode = 'stations' | 'temp' | 'cameras' | 'timelapse';

const FILTERS: { key: StatusFilter; labelKey: string; hintKey: string }[] = [
  { key: 'all', labelKey: 'map.all', hintKey: 'map.allHint' },
  { key: 'active', labelKey: 'map.active', hintKey: 'map.activeHint' },
  { key: 'offline', labelKey: 'map.offline', hintKey: 'map.offlineHint' },
  { key: 'suspects', labelKey: 'map.suspects', hintKey: 'map.suspectsHint' }
];

const matchesFilter = (n: ApiNode, filter: StatusFilter): boolean => {
  // Статусните филтри показват всички станции с този статус (съмнителните — с
  // предупредителен маркер); „Съмнителни“ е отделен филтър само за тях.
  if (filter === 'suspects') return n.suspect === 1;
  if (filter === 'all') return true;
  if (filter === 'active') return n.active === 1;
  return n.active !== 1;
};

function viewportBounds(m: L.Map): [[number, number], [number, number]] {
  const b = m.getBounds();
  const padLat = (b.getNorth() - b.getSouth()) * 0.1;
  const padLon = (b.getEast() - b.getWest()) * 0.1;
  return [
    [b.getSouth() - padLat, b.getWest() - padLon],
    [b.getNorth() + padLat, b.getEast() + padLon]
  ];
}

function cssRgb(varName: string, fallback: string): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  if (!raw) return fallback;
  const parts = raw.split(/\s+/).map(Number);
  if (parts.length < 3 || parts.some((v) => !Number.isFinite(v))) return fallback;
  return `rgb(${parts[0]},${parts[1]},${parts[2]})`;
}

const labelIcon = (text: string) =>
  L.divIcon({
    className: '',
    html: `<span style="display:block;text-align:center;font:800 12px/14px Inter,system-ui;color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.95),0 0 6px rgba(0,0,0,.6)">${text}</span>`,
    iconSize: [40, 14],
    iconAnchor: [20, 7]
  });

export function MapView({ nodes, cameras, onSelect }: Props) {
  const { t, locale } = useI18n();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const regions = useRef<L.GeoJSON | null>(null);
  const maskLayer = useRef<L.GeoJSON | null>(null);
  const outline = useRef<GeoJSON.Polygon | GeoJSON.MultiPolygon | null>(null);
  const overlay = useRef<L.ImageOverlay | null>(null);
  const onSelectRef = useRef(onSelect);
  const [initialParams] = useState(() => readHashParams());
  const [filter, setFilter] = useState<StatusFilter>(() => {
    const f = initialParams.get('filter');
    return f === 'active' || f === 'offline' || f === 'suspects' ? f : 'all';
  });
  const [mode, setMode] = useState<MapMode>(() => {
    const m = initialParams.get('mode');
    return m === 'temp' || m === 'cameras' || m === 'timelapse' ? m : 'stations';
  });
  const [dataVersion, setDataVersion] = useState(0);
  const [moveTick, setMoveTick] = useState(0);
  const [themeTick, setThemeTick] = useState(0);
  const [tl, setTl] = useState<Timelapse | null>(null);
  const [tlError, setTlError] = useState(false);
  const [tlTick, setTlTick] = useState(0);
  const [tlIndex, setTlIndex] = useState(0);
  const [tlHours, setTlHours] = useState(() => {
    const h = Number(initialParams.get('hours'));
    return h === 48 || h === 168 ? h : 24;
  });
  const [tlDate, setTlDate] = useState(() => {
    const d = initialParams.get('date');
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
  });
  const [exporting, setExporting] = useState<{ done: number; total: number } | null>(null);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [fieldMetric, setFieldMetric] = useState(() => {
    const m = initialParams.get('metric');
    return m && FIELD_DEFS.some((d) => d.key === m) ? m : 't';
  });
  const [tilesError, setTilesError] = useState(false);
  const tilesFailed = useRef(false);
  const tlCache = useRef(new Map<string, FieldImage>());
  const tlGridRef = useRef<{ key: string; grid: FieldGrid | null } | null>(null);
  const lastFieldRef = useRef<{ url: string; ts: number } | null>(null);
  const tlBustRef = useRef(false);
  const moveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popupOpenRef = useRef(false);
  const pendingPopupRefreshRef = useRef(false);
  const layerKeyRef = useRef('');
  onSelectRef.current = onSelect;

  // Споделяеми URL параметри на картата.
  useEffect(() => {
    updateHashParams('/map', {
      mode: mode === 'stations' ? undefined : mode,
      metric:
        (mode === 'temp' || mode === 'timelapse') && fieldMetric !== 't'
          ? fieldMetric
          : undefined,
      filter: mode === 'stations' && filter !== 'all' ? filter : undefined,
      hours: mode === 'timelapse' && tlHours !== 24 ? tlHours : undefined,
      date: mode === 'timelapse' && tlDate ? tlDate : undefined
    });
  }, [mode, fieldMetric, filter, tlHours, tlDate]);

  const resetTimelapse = () => {
    tlCache.current.clear();
    tlGridRef.current = null;
    lastFieldRef.current = null;
    setTlError(false);
    setTl(null);
    setTlIndex(0);
    setPlaying(true);
  };
  const changeMetric = (key: string) => {
    if (key === fieldMetric) return;
    setFieldMetric(key);
    resetTimelapse();
  };
  const changeHours = (h: number) => {
    if (h === tlHours) return;
    setTlHours(h);
    resetTimelapse();
  };
  const changeDate = (v: string) => {
    setTlDate(v);
    resetTimelapse();
  };
  const refreshTimelapse = () => {
    tlBustRef.current = true;
    resetTimelapse();
    setTlTick((v) => v + 1);
  };
  const def = fieldDef(fieldMetric);

  const downloadFrame = () => {
    const f = lastFieldRef.current;
    if (!f) return;
    const stamp = new Date(f.ts).toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const a = document.createElement('a');
    a.href = f.url;
    a.download = `meterac_${fieldMetric}_${stamp}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const canRecordVideo =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype;

  const recordVideo = async () => {
    if (!tl || !tl.frames.length || exporting || !canRecordVideo) return;
    const m = map.current;
    if (!m) return;
    const grid = buildFieldGrid(tl.stations, viewportBounds(m), outline.current, 480);
    if (!grid) return;

    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : MediaRecorder.isTypeSupported('video/mp4')
          ? 'video/mp4'
          : '';
    const canvas = document.createElement('canvas');
    canvas.width = grid.W;
    canvas.height = grid.H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Отделен canvas за полето — рисува се директно без PNG encode/decode на кадър.
    const fieldCanvas = document.createElement('canvas');
    fieldCanvas.width = grid.W;
    fieldCanvas.height = grid.H;
    const fieldCtx = fieldCanvas.getContext('2d');
    if (!fieldCtx) return;

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(
        canvas.captureStream(12),
        mime ? { mimeType: mime, videoBitsPerSecond: 2_500_000 } : undefined
      );
    } catch {
      return;
    }

    setPlaying(false);
    const maxFrames = 240;
    const step = Math.max(1, Math.ceil(tl.frames.length / maxFrames));
    const indices: number[] = [];
    for (let i = 0; i < tl.frames.length; i += step) indices.push(i);

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    recorder.start();
    setExporting({ done: 0, total: indices.length });

    const frameDelay = 1000 / 12;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const barH = 30;
    try {
      for (let n = 0; n < indices.length; n++) {
        const frame = tl.frames[indices[n]];
        const drawn = drawFieldGrid(fieldCtx, grid, frame.values, def);
        ctx.fillStyle = '#0B0D12';
        ctx.fillRect(0, 0, grid.W, grid.H);
        if (drawn) ctx.drawImage(fieldCanvas, 0, 0);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(0, grid.H - barH, grid.W, barH);
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 13px Inter, system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          new Date(frame.ts).toLocaleString(locale, {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          }),
          10,
          grid.H - barH / 2
        );
        ctx.textAlign = 'right';
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(
          `${fmt1(def.min)} – ${fmt1(def.max)} ${def.unit}`,
          grid.W - 10,
          grid.H - barH / 2
        );
        ctx.textAlign = 'left';
        setExporting({ done: n + 1, total: indices.length });
        await sleep(frameDelay);
      }
    } finally {
      recorder.stop();
      await stopped;
      setExporting(null);
    }

    const type = recorder.mimeType || mime || 'video/webm';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const endTs = tl.frames[tl.frames.length - 1]?.ts ?? Date.now();
    const stamp = new Date(endTs).toISOString().slice(0, 10);
    const blob = new Blob(chunks, { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meterac_${fieldMetric}_timelapse_${tlHours}h_${stamp}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  // Плочки: OSM.de по подразбиране (без API key). При грешка -> Esri (светла/тъмна
  // според темата). OSM/CARTO понякога връщат 200 с блокираща картинка, затова
  // първичният избор е доставчик без такова поведение.
  const addTiles = (m: L.Map) => {
    const light = () => document.documentElement.classList.contains('light');
    const esriUrl = () =>
      `https://services.arcgisonline.com/ArcGIS/rest/services/${
        light() ? 'Canvas/World_Light_Gray_Base' : 'Canvas/World_Dark_Gray_Base'
      }/MapServer/tile/{z}/{y}/{x}`;
    let errors = 0;
    let primary: L.TileLayer | null = L.tileLayer(
      'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
      { attribution: '&copy; OpenStreetMap contributors', maxZoom: 19 }
    ).addTo(m);
    primary.on('tileerror', () => {
      errors += 1;
      if (errors < 4 || tilesFailed.current) return;
      tilesFailed.current = true;
      if (primary) {
        m.removeLayer(primary);
        primary = null;
      }
      let fallback: L.TileLayer | null = L.tileLayer(esriUrl(), {
        attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
        maxZoom: 16
      }).addTo(m);
      fallback.on('tileerror', () => setTilesError(true));
      const obs = new MutationObserver(() => {
        if (!fallback) return;
        fallback.setUrl(esriUrl());
      });
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
      m.on('unload', () => obs.disconnect());
    });
  };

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
    addTiles(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    // Ако данните се обновят, докато е отворен popup (напр. играе видео),
    // изчакваме popup-ът да се затвори и тогава пречертаваме маркерите.
    m.on('popupopen', () => {
      popupOpenRef.current = true;
    });
    m.on('popupclose', () => {
      popupOpenRef.current = false;
      if (pendingPopupRefreshRef.current) {
        pendingPopupRefreshRef.current = false;
        setDataVersion((v) => v + 1);
      }
    });
    const observer = new ResizeObserver(() => m.invalidateSize());
    observer.observe(el.current);
    return () => {
      observer.disconnect();
      m.remove();
      map.current = null;
      layer.current = null;
      regions.current = null;
      maskLayer.current = null;
    };
  }, []);

  // Смяната на темата преоцветява маската и границите на областите.
  useEffect(() => {
    const obs = new MutationObserver(() => setThemeTick((v) => v + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    maskLayer.current?.setStyle({ fillColor: cssRgb('--c-map-mask', '#0B0D12') });
    regions.current?.setStyle({ color: cssRgb('--c-map-border', '#1E293B') });
  }, [themeTick, dataVersion]);

  // При местене/зуум/преоразмеряване пречертаваме полето.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const onMove = () => {
      // Изгледът се промени - кешираните кадри вече не са валидни, а клъстерите
      // на станциите зависят от текущия zoom.
      tlCache.current.clear();
      if (moveTimer.current) clearTimeout(moveTimer.current);
      moveTimer.current = setTimeout(() => setMoveTick((v) => v + 1), 150);
    };
    m.on('moveend zoomend resize', onMove);
    return () => {
      if (moveTimer.current) clearTimeout(moveTimer.current);
      m.off('moveend zoomend resize', onMove);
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
          style: {
            stroke: false,
            fillColor: cssRgb('--c-map-mask', '#0B0D12'),
            fillOpacity: 0.55
          },
          interactive: false
        }).addTo(map.current);

        regions.current = L.geoJSON(oblasti, {
          style: {
            color: cssRgb('--c-map-border', '#1E293B'),
            weight: 1,
            opacity: 0.8,
            fillOpacity: 0
          }
        }).addTo(map.current);

        // Контурът вече е наличен → кешираните кадри и grid-ове без маска се преизчисляват.
        tlCache.current.clear();
        tlGridRef.current = null;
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

  // Таймлапс данните се теглят при първо отваряне, смяна на период/дата/метрика
  // и при ръчно обновяване.
  useEffect(() => {
    if (mode !== 'timelapse' || tl) return;
    const ac = new AbortController();
    setTlError(false);
    const bust = tlBustRef.current;
    tlBustRef.current = false;
    let to: number | undefined;
    if (tlDate) {
      const [y, m, d] = tlDate.split('-').map(Number);
      // Край на избрания локален ден (но не по-късно от сега).
      to = Math.min(new Date(y, m - 1, d + 1).getTime() - 1, Date.now());
    }
    fetchTimelapse(tlHours, fieldMetric, ac.signal, bust, to)
      .then((d) => {
        if (ac.signal.aborted) return;
        tlCache.current.clear();
        tlGridRef.current = null;
        setTl(d);
        setTlIndex(0);
        setPlaying(true);
      })
      .catch((e: unknown) => {
        if (ac.signal.aborted) return;
        console.error('timelapse fetch failed', e);
        setTlError(true);
      });
    return () => {
      ac.abort();
    };
  }, [mode, tl, fieldMetric, tlTick, tlHours, tlDate]);

  // Дългите периоди (7 дни = 2016 кадъра) се прескачат на стъпки при възпроизвеждане.
  const playStep =
    tl && tl.frames.length > 600 ? Math.ceil(tl.frames.length / 600) : 1;

  // Възпроизвеждане.
  useEffect(() => {
    if (mode !== 'timelapse' || !playing || !tl || !tl.frames.length) return;
    const steps = Math.max(1, Math.ceil(tl.frames.length / playStep));
    const interval = Math.max(50, 50_000 / steps / speed);
    const id = setInterval(() => {
      setTlIndex((i) => (i + playStep >= tl.frames.length ? 0 : i + playStep));
    }, interval);
    return () => clearInterval(id);
  }, [mode, playing, tl, speed, playStep]);

  // Рисуване: маркери, температурно поле или таймлапс кадър.
  useEffect(() => {
    const l = layer.current;
    const m = map.current;
    if (!l || !m) return;
    const layerKey = `${mode}|${filter}|${fieldMetric}`;
    if (
      layerKeyRef.current === layerKey &&
      popupOpenRef.current &&
      (mode === 'stations' || mode === 'cameras')
    ) {
      pendingPopupRefreshRef.current = true;
      return;
    }
    pendingPopupRefreshRef.current = false;
    layerKeyRef.current = layerKey;
    l.clearLayers();
    if (overlay.current) {
      overlay.current.remove();
      overlay.current = null;
    }

    if (mode === 'stations') {
      const zoom = m.getZoom();
      const CELL = 56;
      const addStationMarker = (n: ApiNode) => {
        const hard = hasHardSuspect(n);
        const suspect = n.suspect === 1;
        const color = suspect ? '#F59E0B' : n.active === 1 ? '#34D399' : '#6B7280';
        const marker = L.circleMarker([n.lat as number, n.lon as number], {
          radius: hard ? 7 : 6,
          color: hard ? '#DC2626' : color,
          weight: hard ? 2.5 : 2,
          fillColor: color,
          fillOpacity: suspect ? 0.9 : 0.75,
          dashArray: hard ? '3 2' : undefined
        });
        const safeId = escapeHtml(n.id);
        const flagsText = (n.quality_flags ?? []).map((f) => t('flag.' + f)).join(', ');
        const warnHtml =
          n.suspect === 1
            ? `<span style="color:#F59E0B">⚠ ${t('list.suspect')}${flagsText ? ` (${escapeHtml(flagsText)})` : ''}</span><br/>`
            : '';
        marker.bindPopup(
          `<div style="min-width:170px;font-family:system-ui">
             <b>${escapeHtml(n.name)}</b><br/>
             <span style="color:#8A93A3">${safeId}${n.altitude != null ? ` · ${Math.round(n.altitude)} m` : ''}</span><br/>
             ${warnHtml}T: ${fmt1(n.t)} °C · RH: ${fmt0(n.rh)} %<br/>
             ${t('map.pressure')}: ${fmt1(n.p_sea)} hPa<br/>
             PM2.5: ${fmt0(n.pm25)} · CPM: ${fmt0(n.cpm)}<br/>
             <a href="/node/${encodeURIComponent(n.id)}" data-node="${safeId}" style="color:#D946EF;font-weight:600">${t('map.openStation')}</a>
           </div>`
        );
        marker.on('popupopen', (e) => {
          const link = (e.popup.getElement() as HTMLElement | null)?.querySelector(
            'a[data-node]'
          );
          link?.addEventListener('click', (ev) => {
            ev.preventDefault();
            onSelectRef.current(n.id);
          });
        });
        marker.addTo(l);
      };

      // Групиране в екранни клетки (~56 px): при нисък zoom близките станции
      // стават клъстер с брой; клик приближава към тях.
      const groups = new Map<string, ApiNode[]>();
      for (const n of nodes) {
        if (n.lat == null || n.lon == null) continue;
        if (!matchesFilter(n, filter)) continue;
        const pt = m.latLngToLayerPoint([n.lat, n.lon]);
        const key = `${Math.floor(pt.x / CELL)}:${Math.floor(pt.y / CELL)}`;
        const arr = groups.get(key);
        if (arr) arr.push(n);
        else groups.set(key, [n]);
      }
      for (const group of groups.values()) {
        if (group.length === 1 || zoom >= 13) {
          for (const n of group) addStationMarker(n);
          continue;
        }
        const lat = group.reduce((s, n) => s + (n.lat as number), 0) / group.length;
        const lon = group.reduce((s, n) => s + (n.lon as number), 0) / group.length;
        const size = 26 + Math.min(14, group.length * 2);
        const icon = L.divIcon({
          className: '',
          html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:rgba(217,70,239,.25);border:2px solid #D946EF;color:#fff;display:flex;align-items:center;justify-content:center;font:700 12px Inter,system-ui;box-shadow:0 1px 6px rgba(0,0,0,.45)">${group.length}</div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2]
        });
        const marker = L.marker([lat, lon], { icon });
        marker.on('click', () => {
          const b = L.latLngBounds(
            group.map((n) => [n.lat as number, n.lon as number] as [number, number])
          );
          m.fitBounds(b.pad(0.25), { maxZoom: Math.min(14, zoom + 3) });
        });
        marker.addTo(l);
      }
      return;
    }

    if (mode === 'cameras') {
      const byId = new Map(nodes.map((n) => [n.id, n]));
      for (const c of cameras) {
        const n = byId.get(c.node_id);
        if (!n || n.lat == null || n.lon == null) continue;
        const icon = L.divIcon({
          className: '',
          html: `<div style="width:28px;height:28px;border-radius:9999px;background:rgba(217,70,239,.92);border:2px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;font-size:14px">📷</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
          popupAnchor: [0, -14]
        });
        const safeName = escapeHtml(n.name);
        const safeId = escapeHtml(n.id);
        const safeSnap = escapeHtml(c.snap_url);
        const safeVideo = escapeHtml(c.video_url);
        const marker = L.marker([n.lat, n.lon], {
          icon,
          title: `${n.name} (${n.id})`
        });
        marker.bindPopup(
          `<div style="min-width:210px;font-family:system-ui">
             <b>${safeName}</b><br/>
             <span style="color:#8A93A3">${safeId}${n.location ? ` · ${escapeHtml(n.location)}` : ''}</span><br/>
             <button type="button" data-cam-play style="position:relative;display:block;width:100%;margin-top:6px;padding:0;border:0;background:#0B0D12;border-radius:8px;overflow:hidden;cursor:pointer">
               <img src="${safeSnap}" alt="" loading="lazy" style="width:100%;display:block"/>
               <span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35);color:#fff;font-size:24px">▶</span>
             </button>
             <video data-cam-video controls playsinline preload="none" poster="${safeSnap}" style="display:none;width:100%;margin-top:6px;border-radius:8px;background:#000"><source src="${safeVideo}" type="video/mp4"/></video>
             <br/><a href="/node/${encodeURIComponent(n.id)}" data-node="${safeId}" style="color:#D946EF;font-weight:600">${t('map.openStation')}</a>
             · <a href="/cameras" style="color:#D946EF;font-weight:600">${t('nav.cameras')}</a>
           </div>`
        );
        marker.on('popupopen', (e) => {
          const root = e.popup.getElement() as HTMLElement | null;
          const link = root?.querySelector('a[data-node]');
          link?.addEventListener('click', (ev) => {
            ev.preventDefault();
            onSelectRef.current(n.id);
          });
          const playBtn = root?.querySelector('button[data-cam-play]') as HTMLElement | null;
          const video = root?.querySelector('video[data-cam-video]') as HTMLVideoElement | null;
          playBtn?.addEventListener('click', () => {
            if (!video) return;
            playBtn.style.display = 'none';
            video.style.display = 'block';
            video.play().catch(() => {});
          });
        });
        marker.addTo(l);
      }
      return;
    }

    let field: FieldImage | null = null;
    if (mode === 'temp') {
      const pts: FieldPoint[] = nodes
        .filter((n) => usableForField(n, fieldMetric))
        .map((n) => ({
          lat: n.lat as number,
          lon: n.lon as number,
          v: metricValue(n, fieldMetric) as number
        }));
      field = renderField(pts, viewportBounds(m), def, outline.current);
    } else if (tl && tl.frames.length) {
      const cacheKey = `${fieldMetric}:${tlIndex}`;
      const cached = tlCache.current.get(cacheKey);
      if (cached) {
        field = cached;
      } else {
        // Теглата се смятат веднъж за изгледа и се преизползват за всички кадри.
        const bounds = viewportBounds(m);
        const bkey = `${bounds[0][0].toFixed(4)},${bounds[0][1].toFixed(4)},${bounds[1][0].toFixed(4)},${bounds[1][1].toFixed(4)}`;
        const gridKey = `${tl.from}:${tl.to}:${bkey}:${outline.current ? 1 : 0}`;
        if (!tlGridRef.current || tlGridRef.current.key !== gridKey) {
          tlGridRef.current = {
            key: gridKey,
            grid: buildFieldGrid(tl.stations, bounds, outline.current, 320)
          };
        }
        const frame = tl.frames[tlIndex] ?? tl.frames[0];
        if (tlGridRef.current.grid && frame) {
          field = renderFieldGrid(tlGridRef.current.grid, frame.values, def);
        }
        if (field) {
          if (tlCache.current.size > 160) tlCache.current.clear();
          tlCache.current.set(cacheKey, field);
        }
      }
    }
    if (!field) return;

    if (mode === 'timelapse' && tl && tl.frames[tlIndex]) {
      lastFieldRef.current = { url: field.url, ts: tl.frames[tlIndex].ts };
    }
    overlay.current = L.imageOverlay(field.url, field.bounds, { opacity: 0.65 }).addTo(m);
    for (const c of field.cities) {
      L.marker([c.lat, c.lon], { interactive: false, icon: labelIcon(formatFieldValue(def, c.v)) }).addTo(l);
    }
    regions.current?.bringToFront();
  }, [nodes, cameras, filter, t, mode, dataVersion, tlIndex, tl, moveTick, fieldMetric]);

  const nowDate = new Date();
  const todayStr = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
  const frameTs = tl?.frames[tlIndex]?.ts;
  const fmtFrame = (ts?: number) =>
    ts
      ? new Date(ts).toLocaleString(locale, {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        })
      : '—';

  return (
    <div>
      <div className="relative">
        <div
          ref={el}
          className="h-[70vh] min-h-[420px] w-full overflow-hidden rounded-2xl border border-line/50"
        />

      <div className="absolute left-2 right-2 top-2 z-[500] flex flex-col items-end gap-1 sm:left-auto sm:right-3 sm:top-3">
        <div className="flex gap-1 rounded-lg bg-bg/90 p-1 text-[11px] backdrop-blur">
          {(
            [
              { key: 'stations', label: t('map.layerStations') },
              { key: 'temp', label: t('map.layerField') },
              { key: 'cameras', label: t('map.layerCameras') },
              { key: 'timelapse', label: t('map.layerTimelapse') }
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              onClick={() => {
                if (item.key === 'timelapse' && mode !== 'timelapse') refreshTimelapse();
                setMode(item.key);
              }}
              className={`rounded-md px-2 py-1 font-semibold transition ${
                mode === item.key ? 'bg-magenta/15 text-magenta' : 'text-muted hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {(mode === 'temp' || mode === 'timelapse') && (
          <div className="flex flex-wrap justify-end gap-1 rounded-lg bg-bg/90 p-1 text-[11px] backdrop-blur">
            {FIELD_DEFS.map((d) => (
              <button
                key={d.key}
                onClick={() => changeMetric(d.key)}
                className={`rounded-md px-2 py-1 font-semibold transition ${
                  fieldMetric === d.key ? 'bg-magenta/15 text-magenta' : 'text-muted hover:text-ink'
                }`}
              >
                {t('metric.' + d.key)}
              </button>
            ))}
          </div>
        )}
        {mode === 'stations' && (
          <div className="flex flex-wrap gap-1 rounded-lg bg-bg/90 p-1 text-[11px] backdrop-blur">
            {FILTERS.map((f) => {
              const count = nodes.filter((n) => matchesFilter(n, f.key)).length;
              return (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  title={t(f.hintKey)}
                  className={`rounded-md px-2 py-1 font-semibold transition ${
                    f.key === 'suspects' ? 'border-l border-line/60 pl-2.5' : ''
                  } ${
                    filter === f.key ? 'bg-magenta/15 text-magenta' : 'text-muted hover:text-ink'
                  }`}
                >
                  {f.key === 'suspects' ? '⚠ ' : ''}
                  {t(f.labelKey)} {count}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {tilesError && (
        <div className="pointer-events-none absolute left-1/2 top-2 z-[600] -translate-x-1/2 rounded-full bg-bg/90 px-3 py-1 text-xs font-semibold text-red-400 backdrop-blur">
          {t('map.tilesError')}
        </div>
      )}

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
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full border-2 border-red-500 bg-amber-400" />
            <a
              href="/admin/suspects"
              className="pointer-events-auto font-semibold text-amber-500 transition hover:text-amber-400 hover:underline"
            >
              ⚠ {t('map.legendSuspectHidden')} ↗
            </a>
          </span>
        </div>
      ) : mode === 'cameras' ? (
        <div className="pointer-events-none absolute bottom-4 left-4 z-[500] rounded-lg bg-bg/85 px-3 py-2 text-[11px] text-muted backdrop-blur">
          📷 {t('map.camerasNote', { n: cameras.length })}
        </div>
      ) : (
        <div className="pointer-events-none absolute bottom-4 left-4 z-[500] rounded-lg bg-bg/85 px-3 py-2 text-[11px] text-muted backdrop-blur">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-ink">
              {t('metric.' + fieldMetric)}
            </span>
            <span className="text-[10px] text-subtle">{def.unit}</span>
          </div>
          <div className="mt-1 h-2 w-48 rounded-full" style={{ background: fieldGradientCss(def) }} />
          <div className="mt-0.5 flex w-48 justify-between text-[9px] tabular-nums text-subtle">
            {(def.ticks && def.ticks.length
              ? def.ticks
              : def.step && def.step > 0
                ? Array.from(
                    { length: 4 },
                    (_, i) => def.min + ((def.max - def.min) * i) / 3
                  )
                : [
                    def.stops[0].v,
                    def.stops[Math.floor((def.stops.length - 1) / 2)].v,
                    def.stops[def.stops.length - 1].v
                  ]
            ).map((v) => (
              <span key={v}>{Number.isInteger(v) ? v : v.toFixed(1)}</span>
            ))}
          </div>
          <p className="mt-1 max-w-[200px] text-[10px] text-subtle">
            {mode === 'timelapse'
              ? fmtFrame(frameTs)
              : t('map.fieldNote', {
                  n: nodes.filter((n) => usableForField(n, fieldMetric)).length
                })}
          </p>
        </div>
      )}

      </div>

      {mode === 'timelapse' && (
        <div className="mt-3 rounded-2xl border border-line/50 bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-subtle">{t('timelapse.period')}:</span>
            {([24, 48, 168] as const).map((h) => (
              <button
                key={h}
                onClick={() => changeHours(h)}
                disabled={!!exporting}
                className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                  tlHours === h
                    ? 'border-magenta/60 bg-magenta/15 text-magenta'
                    : 'border-line/70 bg-alt text-muted hover:text-ink'
                }`}
              >
                {h === 24
                  ? t('timelapse.p24')
                  : h === 48
                    ? t('timelapse.p48')
                    : t('timelapse.p7d')}
              </button>
            ))}
            <span className="ml-1 text-[11px] text-subtle">{t('timelapse.endDate')}:</span>
            <input
              type="date"
              value={tlDate}
              max={todayStr}
              onChange={(e) => changeDate(e.target.value)}
              disabled={!!exporting}
              className="rounded-lg border border-line/70 bg-alt px-2 py-1 text-[11px] text-ink outline-none focus:border-magenta/60 disabled:opacity-50"
            />
            {tlDate && (
              <button
                onClick={() => changeDate('')}
                disabled={!!exporting}
                className="rounded-lg border border-line/70 bg-alt px-2 py-1 text-[11px] font-semibold text-muted transition hover:text-ink disabled:opacity-50"
              >
                {t('timelapse.now')}
              </button>
            )}
            <div className="ml-auto flex items-center gap-1">
              <button
                onClick={downloadFrame}
                disabled={!tl || !!exporting}
                title={t('timelapse.downloadFrameTitle')}
                className="rounded-lg border border-line/70 bg-alt px-2 py-1 text-[11px] font-semibold text-muted transition hover:text-ink disabled:opacity-40"
              >
                {t('timelapse.downloadFrame')}
              </button>
              <button
                onClick={recordVideo}
                disabled={!tl || !!exporting || !canRecordVideo}
                title={
                  canRecordVideo ? t('timelapse.recordVideoTitle') : t('timelapse.videoUnsupported')
                }
                className="rounded-lg border border-line/70 bg-alt px-2 py-1 text-[11px] font-semibold text-muted transition hover:text-ink disabled:opacity-40"
              >
                {exporting
                  ? t('timelapse.exporting', { done: exporting.done, total: exporting.total })
                  : t('timelapse.recordVideo')}
              </button>
            </div>
          </div>
          {!tl ? (
            tlError ? (
              <div className="flex items-center gap-3">
                <p className="text-sm text-red-400">{t('timelapse.error')}</p>
                <button
                  onClick={refreshTimelapse}
                  className="rounded-lg border border-line/70 bg-alt px-3 py-1.5 text-xs font-semibold text-muted transition hover:text-ink"
                >
                  {t('common.retry')}
                </button>
              </div>
            ) : (
              <p className="text-sm text-subtle">{t('timelapse.loading')}</p>
            )
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={() => setPlaying((p) => !p)}
                  disabled={!!exporting}
                  className="rounded-xl border border-line/70 bg-alt px-3 py-2 text-sm font-semibold text-muted transition hover:text-ink disabled:opacity-50"
                  aria-label={playing ? t('timelapse.pause') : t('timelapse.play')}
                >
                  {playing ? '⏸' : '▶'}
                </button>
                <div className="text-lg font-bold tabular-nums">{fmtFrame(frameTs)}</div>
                <div className="ml-auto flex items-center gap-1">
                  <button
                    onClick={refreshTimelapse}
                    className="rounded-lg border border-line/70 bg-alt px-2 py-1 text-xs font-semibold text-muted transition hover:text-ink"
                    aria-label={t('timelapse.refresh')}
                    title={t('timelapse.refresh')}
                  >
                    ↻
                  </button>
                  {[1, 2, 4].map((s) => (
                    <button
                      key={s}
                      onClick={() => setSpeed(s)}
                      className={`rounded-lg border px-2 py-1 text-xs font-semibold transition ${
                        speed === s
                          ? 'border-magenta/60 bg-magenta/15 text-magenta'
                          : 'border-line/70 bg-alt text-muted hover:text-ink'
                      }`}
                    >
                      {s}×
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={tl.frames.length - 1}
                value={tlIndex}
                disabled={!!exporting}
                onChange={(e) => {
                  setPlaying(false);
                  setTlIndex(Number(e.target.value));
                }}
                className="mt-3 w-full accent-magenta disabled:opacity-50"
              />
              <div className="mt-1 flex justify-between text-[11px] text-subtle">
                <span>{fmtFrame(tl.frames[0]?.ts)}</span>
                <span>{fmtFrame(tl.frames[tl.frames.length - 1]?.ts)}</span>
              </div>
            </>
          )}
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
