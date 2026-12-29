import type {
  AdminAlertsResponse,
  AdminBackupsResponse,
  AdminCronResponse,
  AdminLogsResponse,
  AdminMetricsResponse,
  AdminQualityResponse,
  AdminSuspectDetail,
  AdminSuspectHistory,
  AdminSuspectsResponse,
  ApiNode,
  AqiYear,
  CameraInfo,
  Climate,
  NodeDetail,
  Quality,
  SeriesResponse,
  Summary,
  SystemStatus,
  Timelapse
} from './types';

async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api' + path, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export const fetchNodes = () => apiGet<ApiNode[]>('/nodes');

export const fetchCameras = () => apiGet<CameraInfo[]>('/cameras');

export const fetchSummary = () => apiGet<Summary>('/summary');

export const fetchStatus = (days = 30) => apiGet<SystemStatus>(`/status?days=${days}`);

export const fetchAdminSuspects = () => apiGet<AdminSuspectsResponse>('/admin/suspects');

export const fetchAdminSuspectHistory = (hours = 24) =>
  apiGet<AdminSuspectHistory>(`/admin/suspects/history?hours=${hours}`);

export const fetchAdminSuspectDetail = (id: string) =>
  apiGet<AdminSuspectDetail>(`/admin/suspects/${encodeURIComponent(id)}`);

export const fetchAdminQuality = (days = 30) =>
  apiGet<AdminQualityResponse>(`/admin/quality?days=${days}`);

export const fetchAdminLogs = (kind = 'ingest') =>
  apiGet<AdminLogsResponse>(`/admin/logs?kind=${encodeURIComponent(kind)}`);

export const fetchAdminAlerts = () => apiGet<AdminAlertsResponse>('/admin/alerts');

export const fetchAdminBackups = () => apiGet<AdminBackupsResponse>('/admin/backups');

export const fetchAdminCron = () => apiGet<AdminCronResponse>('/admin/cron');

export const fetchAdminMetrics = () => apiGet<AdminMetricsResponse>('/admin/metrics');

export const fetchQuality = (id: string, from: number, to: number) =>
  apiGet<Quality>(`/nodes/${id}/quality?from=${from}&to=${to}`);

export const fetchTimelapse = (
  hours = 24,
  metric = 't',
  signal?: AbortSignal,
  bust = false,
  to?: number
) =>
  apiGet<Timelapse>(
    `/timelapse?hours=${hours}&metric=${encodeURIComponent(metric)}${
      to != null ? `&to=${Math.round(to)}` : ''
    }${bust ? `&_=${Date.now()}` : ''}`,
    signal
  );

export const fetchNode = (id: string) => apiGet<NodeDetail>(`/nodes/${id}`);

export const fetchSeries = (
  id: string,
  metric: string,
  resolution: 'raw' | 'daily',
  from: number,
  to: number
) =>
  apiGet<SeriesResponse>(
    `/nodes/${id}/series?metric=${metric}&res=${resolution}&from=${from}&to=${to}`
  );

export const fetchClimate = (id: string) => apiGet<Climate>(`/nodes/${id}/climate`);

export const fetchAqi = (id: string, year?: number) =>
  apiGet<AqiYear>(`/nodes/${id}/aqi${year != null ? `?year=${year}` : ''}`);

export const fetchNetworkSeries = (
  metric: string,
  resolution: 'raw' | 'daily',
  from: number,
  to: number
) =>
  apiGet<SeriesResponse>(
    `/network/series?metric=${metric}&res=${resolution}&from=${from}&to=${to}`
  );
