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

export function fmtDuration(ms: number | null | undefined): string {
  if (!ms) return '—';
  const hours = ms / 3600_000;
  if (hours < 1) return `${Math.round(ms / 60_000)} мин`;
  if (hours < 48) return `${hours.toFixed(1)} ч`;
  return `${(hours / 24).toFixed(1)} дни`;
}
