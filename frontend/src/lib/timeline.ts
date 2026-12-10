import type { LngLat, PlannedRoute } from '../api/types';

/**
 * Truck position `seconds` after departure, interpolated along the route
 * geometry using the per-vertex truck travel times from the API.
 */
export function positionAt(route: PlannedRoute, seconds: number): { position: LngLat; arrived: boolean } {
  const times = route.vertex_seconds;
  const coords = route.geometry;
  if (seconds <= 0) return { position: coords[0], arrived: false };
  if (seconds >= times[times.length - 1]) return { position: coords[coords.length - 1], arrived: true };

  // Binary search for the segment containing `seconds`.
  let lo = 0;
  let hi = times.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= seconds) lo = mid;
    else hi = mid;
  }
  const span = times[hi] - times[lo];
  const t = span > 0 ? (seconds - times[lo]) / span : 0;
  const [x1, y1] = coords[lo];
  const [x2, y2] = coords[hi];
  return { position: [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t], arrived: false };
}
