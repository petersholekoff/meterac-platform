import type { ApiNode, CameraInfo, NodeDetail, Quality, SeriesResponse, Summary, Timelapse } from './types';

async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api' + path, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export const fetchNodes = () => apiGet<ApiNode[]>('/nodes');

export const fetchCameras = () => apiGet<CameraInfo[]>('/cameras');

export const fetchSummary = () => apiGet<Summary>('/summary');

export const fetchQuality = (id: string, from: number, to: number) =>
  apiGet<Quality>(`/nodes/${id}/quality?from=${from}&to=${to}`);

export const fetchTimelapse = (hours = 24, metric = 't', signal?: AbortSignal, bust = false) =>
  apiGet<Timelapse>(
    `/timelapse?hours=${hours}&metric=${encodeURIComponent(metric)}${bust ? `&_=${Date.now()}` : ''}`,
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
