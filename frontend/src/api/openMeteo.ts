/**
 * Browser-side Open-Meteo access, used only as a fallback.
 *
 * Open-Meteo's free tier limits requests per IP address. On shared hosting
 * the server's egress IP can exhaust that quota, in which case the API answers
 * 409 `weather_required` listing the forecast cells it needs. The browser then
 * fetches exactly those cells (using the visitor's own quota) and resends the
 * request with the data attached. All risk logic still runs on the server.
 */
import type { Place } from './types';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const BATCH_SIZE = 50;
const CONCURRENCY = 3;

/** Open-Meteo variable -> field name the API expects (mirrors backend weather.VARIABLES). */
const FIELD_NAMES: Record<string, string> = {
  wind_speed_10m: 'wind',
  wind_gusts_10m: 'gust',
  rain: 'rain',
  showers: 'showers',
  snowfall: 'snow',
  temperature_2m: 'temp',
  weather_code: 'code',
};

export interface WeatherRequest {
  cells: [number, number][];
  start_date: string;
  end_date: string;
  hourly: string[];
  units: Record<string, string>;
}

export interface SuppliedWeather {
  start_date: string;
  end_date: string;
  cells: Record<string, Record<string, (number | null)[]>>;
}

export const cellKey = (lat: number, lon: number) => `${lat.toFixed(4)},${lon.toFixed(4)}`;

async function fetchBatch(req: WeatherRequest, cells: [number, number][], signal?: AbortSignal) {
  const params = new URLSearchParams({
    latitude: cells.map(([lat]) => lat.toFixed(4)).join(','),
    longitude: cells.map(([, lon]) => lon.toFixed(4)).join(','),
    hourly: req.hourly.join(','),
    start_date: req.start_date,
    end_date: req.end_date,
    ...req.units,
  });
  const response = await fetch(`${FORECAST_URL}?${params}`, { signal });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Open-Meteo: ${body?.reason ?? response.status}`);
  return (Array.isArray(body) ? body : [body]) as { hourly: Record<string, (number | null)[]> }[];
}

/** Fetch every requested cell (batched, a few requests in parallel). */
export async function fetchRequestedWeather(req: WeatherRequest, signal?: AbortSignal): Promise<SuppliedWeather> {
  const batches: [number, number][][] = [];
  for (let i = 0; i < req.cells.length; i += BATCH_SIZE) batches.push(req.cells.slice(i, i + BATCH_SIZE));

  const result: SuppliedWeather = { start_date: req.start_date, end_date: req.end_date, cells: {} };
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      const rows = await fetchBatch(req, batch, signal);
      rows.forEach((row, i) => {
        const [lat, lon] = batch[i];
        const series: Record<string, (number | null)[]> = {};
        for (const [variable, field] of Object.entries(FIELD_NAMES)) series[field] = row.hourly[variable];
        result.cells[cellKey(lat, lon)] = series;
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batches.length) }, worker));
  return result;
}

/** Merge newly fetched cells into previously supplied data for the same date window. */
export function mergeWeather(prev: SuppliedWeather | undefined, next: SuppliedWeather): SuppliedWeather {
  if (!prev || prev.start_date !== next.start_date || prev.end_date !== next.end_date) return next;
  return { ...next, cells: { ...prev.cells, ...next.cells } };
}

/** Last-resort place search straight from the browser (Open-Meteo geocoding, CORS-enabled). */
export async function searchPlacesDirect(query: string, signal?: AbortSignal): Promise<Place[]> {
  const response = await fetch(`${GEOCODE_URL}?${new URLSearchParams({ name: query, count: '6', language: 'en' })}`, { signal });
  if (!response.ok) return [];
  const body = (await response.json()) as { results?: { name: string; admin1?: string; country_code?: string; latitude: number; longitude: number }[] };
  return (body.results ?? []).map((r) => ({
    label: [r.name, r.admin1, r.country_code].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}
