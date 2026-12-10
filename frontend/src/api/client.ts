import type { HeatmapResponse, LngLat, Place, PlanRequest, PlanResponse } from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {}

/** Turn DRF validation errors ({field: [msg]}) or {detail} into one readable message. */
function describeError(body: unknown, status: number): string {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    if (typeof record.detail === 'string') return record.detail;
    const parts = Object.entries(record).map(([field, value]) => {
      const msg = Array.isArray(value) ? value.join(' ') : typeof value === 'object' ? describeError(value, status) : String(value);
      return field === 'non_field_errors' ? msg : `${field.replace(/_/g, ' ')}: ${msg}`;
    });
    if (parts.length) return parts.join(' ');
  }
  return `Request failed (${status})`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init.headers },
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError('Network error: is the API running?');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(describeError(body, response.status));
  return body as T;
}

export function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  return request<{ results: Place[] }>(`/api/geocode?q=${encodeURIComponent(query)}`, { signal }).then((r) => r.results);
}

export function planTrip(body: PlanRequest, signal?: AbortSignal): Promise<PlanResponse> {
  return request<PlanResponse>('/api/plan', { method: 'POST', body: JSON.stringify(body), signal });
}

/** Thin the route geometry: the corridor grid only needs ~1 point per mile. */
function thin(path: LngLat[], maxPoints = 1500): LngLat[] {
  if (path.length <= maxPoints) return path;
  const step = Math.ceil(path.length / maxPoints);
  return path.filter((_, i) => i % step === 0 || i === path.length - 1);
}

export function fetchHeatmap(paths: LngLat[][], departure: string, loadWeightLb: number, signal?: AbortSignal): Promise<HeatmapResponse> {
  return request<HeatmapResponse>('/api/heatmap', {
    method: 'POST',
    body: JSON.stringify({ paths: paths.map((p) => thin(p)), departure, load_weight_lb: loadWeightLb }),
    signal,
  });
}
