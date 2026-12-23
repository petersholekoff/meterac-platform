import { useState } from 'react';
import type { ApiNode } from '../types';
import { fmt0, fmt1, fmtDateTime } from '../format';
import { pm25Level } from '../aqi';
import { useI18n } from '../i18n';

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

  const q = query.trim().toLowerCase();
  const filtered = nodes
    .filter((n) => {
      const matches =
        !q ||
        n.name.toLowerCase().includes(q) ||
        n.id.toLowerCase().includes(q) ||
        (n.location ?? '').toLowerCase().includes(q);
      return matches && (!freshOnly || n.active === 1);
    })
    .sort((a, b) => {
      const fa = favorites.includes(a.id) ? 0 : 1;
      const fb = favorites.includes(b.id) ? 0 : 1;
      return fa - fb || a.name.localeCompare(b.name);
    });

  const active = nodes.filter((n) => n.active === 1).length;
  const temps = nodes
    .filter((n) => n.active === 1 && n.suspect === 0 && n.t != null)
    .map((n) => n.t as number)
    .sort((a, b) => a - b);
  const avgTemp = temps.length ? temps[Math.floor(temps.length / 2)] : null;
  const lastUpdate = nodes.reduce((m, n) => Math.max(m, n.updated_at ?? 0), 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SummaryCard label={t('list.stations')} value={String(nodes.length)} />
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
          className="w-full rounded-xl border border-line/70 bg-alt px-4 py-2.5 text-sm text-ink placeholder-subtle outline-none transition focus:border-magenta/60"
        />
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
      </div>

      {error && (
        <p className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {filtered.length === 0 ? (
        <p className="py-16 text-center text-sm text-subtle">{t('list.empty')}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((n) => (
            <StationCard
              key={n.id}
              node={n}
              favorite={favorites.includes(n.id)}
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
  onSelect,
  onStar
}: {
  node: ApiNode;
  favorite: boolean;
  onSelect: () => void;
  onStar: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      onClick={onSelect}
      className="cursor-pointer rounded-2xl border border-line/50 bg-card p-4 transition hover:border-magenta/40"
    >
      <div className="flex items-start gap-3">
        <span
          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
            node.online === 1 ? 'bg-emerald-400' : 'bg-subtle'
          }`}
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 truncate font-semibold text-ink">
            <span className="truncate">{node.name}</span>
            {node.suspect === 1 && (
              <span
                className="shrink-0 rounded-full bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-500"
                title={t('list.suspectTitle')}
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

      {node.suspect === 1 ? (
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
