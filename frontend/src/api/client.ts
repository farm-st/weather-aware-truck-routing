import { fetchRequestedWeather, mergeWeather, searchPlacesDirect, type SuppliedWeather, type WeatherRequest } from './openMeteo';
import type { HeatmapResponse, LngLat, Place, PlanRequest, PlanResponse } from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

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
    if ((err as Error).name === 'AbortError' || init.signal?.aborted) throw err;
    throw new ApiError('Network error: is the API running?', 0, null);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(describeError(body, response.status), response.status, body);
  return body as T;
}

const MAX_WEATHER_ROUNDS = 3;

/**
 * POST with automatic client-side weather fallback: if the server answers
 * 409 `weather_required`, fetch the listed forecasts in the browser and retry
 * with them attached (see api/openMeteo.ts).
 */
async function postWithWeather<T>(path: string, payload: object, signal?: AbortSignal): Promise<T> {
  let weather: SuppliedWeather | undefined;
  for (let round = 0; ; round++) {
    try {
      return await request<T>(path, { method: 'POST', body: JSON.stringify(weather ? { ...payload, weather } : payload), signal });
    } catch (err) {
      const body = err instanceof ApiError ? (err.body as { code?: string; weather_request?: WeatherRequest } | null) : null;
      if (body?.code !== 'weather_required' || !body.weather_request || round >= MAX_WEATHER_ROUNDS) throw err;
      weather = mergeWeather(weather, await fetchRequestedWeather(body.weather_request, signal));
    }
  }
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  try {
    const { results } = await request<{ results: Place[] }>(`/api/geocode?q=${encodeURIComponent(query)}`, { signal });
    if (results.length) return results;
  } catch (err) {
    if (signal?.aborted) throw err;
  }
  return searchPlacesDirect(query, signal); // geocoder unreachable from the server: ask directly
}

export function planTrip(body: PlanRequest, signal?: AbortSignal): Promise<PlanResponse> {
  return postWithWeather<PlanResponse>('/api/plan', body, signal);
}

/** Thin the route geometry: the corridor grid only needs ~1 point per mile. */
function thin(path: LngLat[], maxPoints = 1500): LngLat[] {
  if (path.length <= maxPoints) return path;
  const step = Math.ceil(path.length / maxPoints);
  return path.filter((_, i) => i % step === 0 || i === path.length - 1);
}

export function fetchHeatmap(paths: LngLat[][], departure: string, loadWeightLb: number, signal?: AbortSignal): Promise<HeatmapResponse> {
  return postWithWeather<HeatmapResponse>('/api/heatmap', { paths: paths.map((p) => thin(p)), departure, load_weight_lb: loadWeightLb }, signal);
}
