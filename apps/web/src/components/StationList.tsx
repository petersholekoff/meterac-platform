import { useState } from 'react';
import type { ApiNode } from '../types';
import { fmt0, fmt1, fmtDateTime, fmtDistance } from '../format';
import { pm25Level } from '../aqi';
import { useI18n } from '../i18n';
import { distanceKm } from '../geo';
import { isMetricExcluded } from '../field';

interface Coordinates {
  lat: number;
  lon: number;
}

type NearState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  errorKey?: string;
  coords?: Coordinates;
};

const NEAR_LIMIT = 8;

interface Props {
  nodes: ApiNode[];
  favorites: string[];
  error: string | null;
  onToggleFavorite: (id: string) => void;
  onSelect: (id: string) => void;
}

export function StationList({ nodes, favorites, error, onToggleFavorite, onSelect }: Props) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const [freshOnly, setFreshOnly] = useState(true);
  const [near, setNear] = useState<NearState>({ status: 'idle' });
  const [nearOn, setNearOn] = useState(false);

  const toggleNear = () => {
    if (nearOn) {
      setNearOn(false);
      return;
    }
    if (near.coords) {
      setNearOn(true);
      return;
    }
    if (!('geolocation' in navigator)) {
      setNear({ status: 'error', errorKey: 'list.nearMeUnsupported' });
      return;
    }
    setNear({ status: 'loading' });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNear({
          status: 'ready',
          coords: { lat: pos.coords.latitude, lon: pos.coords.longitude }
        });
        setNearOn(true);
      },
      (err) => {
        setNear({
          status: 'error',
          errorKey:
            err.code === err.PERMISSION_DENIED ? 'list.nearMeDenied' : 'list.nearMeUnavailable'
        });
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  };

  const q = query.trim().toLowerCase();
  const matchesQuery = (n: ApiNode) =>
    !q ||
    n.name.toLowerCase().includes(q) ||
    n.id.toLowerCase().includes(q) ||
    (n.location ?? '').toLowerCase().includes(q);

  const nearActive = nearOn && near.status === 'ready' && !!near.coords;
  const rows: { node: ApiNode; km?: number }[] = nearActive
    ? nodes
        .filter((n) => n.lat != null && n.lon != null && matchesQuery(n))
        .map((n) => ({
          node: n,
          km: distanceKm(
            near.coords!.lat,
            near.coords!.lon,
            n.lat as number,
            n.lon as number
          )
        }))
        .sort((a, b) => (a.km ?? 0) - (b.km ?? 0))
        .slice(0, NEAR_LIMIT)
    : nodes
        .filter((n) => matchesQuery(n) && (!freshOnly || n.active === 1))
        .sort((a, b) => {
          const fa = favorites.includes(a.id) ? 0 : 1;
          const fb = favorites.includes(b.id) ? 0 : 1;
          return fa - fb || a.name.localeCompare(b.name);
        })
        .map((node) => ({ node }));

  const active = nodes.filter((n) => n.active === 1).length;
  const temps = nodes
    .filter((n) => n.active === 1 && !isMetricExcluded(n, 't') && n.t != null)
    .map((n) => n.t as number)
    .sort((a, b) => a - b);
  const avgTemp = temps.length ? temps[Math.floor(temps.length / 2)] : null;
  const lastUpdate = nodes.reduce((m, n) => Math.max(m, n.last_ts ?? 0), 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SummaryCard label={t('list.allStations')} value={String(nodes.length)} />
        <SummaryCard label={t('list.active')} value={String(active)} color="text-emerald-400" />
        <SummaryCard
          label={t('list.avgTemp')}
          value={avgTemp == null ? '—' : `${avgTemp.toFixed(1)} °C`}
          color="text-orange-400"
        />
        <SummaryCard
          label={t('list.updated')}
          value={fmtDateTime(lastUpdate || null, locale)}
          small
        />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('list.search')}
          aria-label={t('list.search')}
          className="w-full rounded-xl border border-line/70 bg-alt px-4 py-2.5 text-sm text-ink placeholder-subtle outline-none transition focus:border-magenta/60"
        />
        <div className="flex flex-wrap gap-2 sm:shrink-0 sm:flex-nowrap">
          <button
            onClick={() => setFreshOnly((v) => !v)}
            className={`shrink-0 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
              freshOnly
                ? 'border-magenta/60 bg-magenta/15 text-magenta'
                : 'border-line/70 bg-alt text-muted hover:text-ink'
            }`}
          >
            {t('list.activeOnly')}
          </button>
          <button
            onClick={toggleNear}
            disabled={near.status === 'loading'}
            title={t('list.nearMe')}
            className={`shrink-0 rounded-xl border px-4 py-2.5 text-sm font-semibold transition disabled:opacity-60 ${
              nearActive
                ? 'border-magenta/60 bg-magenta/15 text-magenta'
                : 'border-line/70 bg-alt text-muted hover:text-ink'
            }`}
          >
            📍{' '}
            {near.status === 'loading' ? t('list.nearMeLoading') : t('list.nearMe')}
          </button>
        </div>
      </div>

      {near.status === 'error' && near.errorKey && (
        <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-500">
          {t(near.errorKey)}
        </p>
      )}

      {nearActive && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-magenta/30 bg-magenta/10 px-4 py-2.5 text-xs">
          <p className="font-semibold text-magenta">
            📍 {t('list.nearMeTitle')}{' '}
            <span className="font-normal text-muted">· {t('list.nearMeHint')}</span>
          </p>
          <button
            onClick={() => setNearOn(false)}
            className="shrink-0 rounded-lg border border-line/70 bg-alt px-2.5 py-1 text-[11px] font-semibold text-muted transition hover:text-ink"
          >
            {t('list.nearMeOff')}
          </button>
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {rows.length === 0 ? (
        <p className="py-16 text-center text-sm text-subtle">{t('list.empty')}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map(({ node: n, km }) => (
            <StationCard
              key={n.id}
              node={n}
              favorite={favorites.includes(n.id)}
              distance={km != null ? fmtDistance(km, locale) : undefined}
              onSelect={() => onSelect(n.id)}
              onStar={() => onToggleFavorite(n.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  color,
  small
}: {
  label: string;
  value: string;
  color?: string;
  small?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-line/50 bg-card p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-1 font-bold ${small ? 'text-sm' : 'text-2xl'} ${color ?? 'text-ink'}`}>
        {value}
      </p>
    </div>
  );
}

function StationCard({
  node,
  favorite,
  distance,
  onSelect,
  onStar
}: {
  node: ApiNode;
  favorite: boolean;
  distance?: string;
  onSelect: () => void;
  onStar: () => void;
}) {
  const { t } = useI18n();
  const flags = node.quality_flags ?? [];
  const hardSuspect = node.suspect === 1 && flags.includes('range');
  const dotClass =
    node.active === 1 ? 'bg-emerald-400' : node.online === 1 ? 'bg-yellow-400' : 'bg-subtle';
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${node.name} (${node.id})`}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className="cursor-pointer rounded-2xl border border-line/50 bg-card p-4 transition hover:border-magenta/40 focus-visible:border-magenta/60"
    >
      <div className="flex items-start gap-3">
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 truncate font-semibold text-ink">
            <span className="truncate">{node.name}</span>
            {node.suspect === 1 && (
              <span
                className="shrink-0 rounded-full bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-500"
                title={
                  flags.length ? flags.map((f) => t('flag.' + f)).join(', ') : t('list.suspectTitle')
                }
              >
                ⚠ {t('list.suspect')}
              </span>
            )}
          </p>
          <p className="truncate text-xs text-muted">
            {node.id}
            {node.location && node.location !== node.name ? ` · ${node.location}` : ''}
            {node.altitude != null ? ` · ${Math.round(node.altitude)} m` : ''}
            {node.uptime30 != null ? ` · ${Math.round(node.uptime30)}% 30d` : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {distance && (
            <span className="rounded-full bg-magenta/10 px-1.5 py-0.5 text-[10px] font-semibold text-magenta">
              📍 {distance}
            </span>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onStar();
            }}
            className={`text-lg leading-none transition ${
              favorite ? 'text-yellow-400' : 'text-subtle hover:text-ink'
            }`}
            aria-label={favorite ? t('common.favoriteRemove') : t('common.favoriteAdd')}
          >
            {favorite ? '★' : '☆'}
          </button>
        </div>
      </div>

      {hardSuspect ? (
        <div className="mt-4 rounded-lg bg-amber-400/10 px-3 py-2 text-center text-xs font-semibold text-amber-500">
          ⚠ {t('list.suspect')}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-4 gap-2 text-center">
          <Value label="T" value={fmt1(node.t)} unit="°C" />
          <Value label="RH" value={fmt0(node.rh)} unit="%" />
          <Value
            label="PM2.5"
            value={fmt0(node.pm25)}
            unit="µg"
            color={pm25Level(node.pm25)?.color}
          />
          <Value label="CPM" value={fmt0(node.cpm)} unit="" />
        </div>
      )}
    </div>
  );
}

function Value({
  label,
  value,
  unit,
  color
}: {
  label: string;
  value: string;
  unit: string;
  color?: string;
}) {
  return (
    <div className="rounded-lg bg-alt px-2 py-2">
      <p className="text-[10px] uppercase tracking-wide text-subtle">{label}</p>
      <p
        className={`text-lg font-bold leading-tight sm:text-xl ${color ? '' : 'text-ink'}`}
        style={color ? { color } : undefined}
      >
        {value}
        {unit && <span className="ml-0.5 text-[10px] font-normal text-muted">{unit}</span>}
      </p>
    </div>
  );
}
