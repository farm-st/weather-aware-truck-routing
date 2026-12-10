/** Response/request shapes of the Django API (see backend/planner/services/planner.py). */

export type LngLat = [number, number];

export interface Place {
  label: string;
  lat: number;
  lon: number;
}

export type RiskKey = 'low' | 'moderate' | 'high' | 'severe' | 'no_travel';

export interface CheckpointRisk {
  level: number;
  level_key: RiskKey;
  level_label: string;
  drivers: string[];
}

export interface CheckpointWeather {
  wind_mph: number | null;
  gust_mph: number | null;
  rain_in_hr: number | null;
  snow_in_hr: number | null;
  temp_f: number | null;
  weather_code: number | null;
}

export interface Checkpoint {
  index: number;
  mile: number;
  lat: number;
  lon: number;
  eta: string;
  owned_miles: number;
  weather: CheckpointWeather | null;
  risk: CheckpointRisk | null; // null = no forecast available at this ETA
}

export interface RiskSegment {
  level: number | null;
  start_mile: number;
  end_mile: number;
  coordinates: LngLat[];
}

export interface RouteRisk {
  miles: Record<RiskKey | 'unknown', number>;
  average: number | null;
  worst: { level: number; key: RiskKey; label: string } | null;
}

export interface PlannedRoute {
  id: string;
  rank: number;
  summary: string;
  source: 'osrm' | 'via';
  distance_miles: number;
  duration_seconds: number;
  arrival: string;
  risk: RouteRisk;
  geometry: LngLat[];
  vertex_seconds: number[];
  risk_segments: RiskSegment[];
  checkpoints: Checkpoint[];
}

export interface PlanResponse {
  request: {
    origin: Place;
    destination: Place;
    departure: string;
    load_weight_lb: number;
    interval_miles: number;
  };
  recommendation: { route_id: string; headline: string; reasons: string[] };
  warnings: string[];
  routes: PlannedRoute[];
}

export interface PlanRequest {
  origin: Place;
  destination: Place;
  departure: string; // ISO 8601 with offset
  load_weight_lb: number;
  interval_miles: 10 | 25 | 50;
}

export interface HeatmapResponse {
  start: string;
  hours: number;
  grid_step_deg: number;
  cells: [number, number][]; // [lat, lon]
  wind: (number | null)[][];
  rain: (number | null)[][];
  snow: (number | null)[][];
  risk: (number | null)[][];
}
