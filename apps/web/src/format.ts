export const fmt1 = (v: number | null | undefined): string =>
  v == null ? '—' : v.toFixed(1);

export const fmt0 = (v: number | null | undefined): string =>
  v == null ? '—' : Math.round(v).toString();

export function fmtBytes(b: number | null | undefined): string {
  if (!b) return '—';
  const mb = b / 1048576;
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(1)} MB`;
}

export function fmtDateTime(ms: number | null | undefined, locale = 'bg-BG'): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export const pct = (v: number | null | undefined): string =>
  v == null ? '—' : `${(v * 100).toFixed(1)}%`;

export function fmtDuration(ms: number | null | undefined, locale = 'bg-BG'): string {
  if (ms == null) return '—';
  const bg = locale.startsWith('bg');
  const hours = ms / 3600_000;
  if (hours < 1) return `${Math.max(0, Math.round(ms / 60_000))} ${bg ? 'мин' : 'min'}`;
  if (hours < 48) return `${hours.toFixed(1)} ${bg ? 'ч' : 'h'}`;
  return `${(hours / 24).toFixed(1)} ${bg ? 'дни' : 'd'}`;
}

export function fmtDistance(km: number, locale = 'bg-BG'): string {
  const bg = locale.startsWith('bg');
  if (km < 1) return `${Math.round(km * 1000)} ${bg ? 'м' : 'm'}`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} ${bg ? 'км' : 'km'}`;
}

export function fmtIsoDate(iso: string | null | undefined, locale = 'bg-BG'): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}
