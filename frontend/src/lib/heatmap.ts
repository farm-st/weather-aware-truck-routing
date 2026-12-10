/**
 * Heatmap data + MapLibre style expressions.
 *
 * Performance approach: every grid cell is ONE GeoJSON point carrying all
 * 49 hourly values as flat properties (w0..w48, r0..r48, ...). Moving the
 * forecast slider only swaps the `heatmap-weight` expression to read a
 * different property, so no data is re-uploaded or re-tiled; the GPU just
 * re-renders. That keeps scrubbing/animation at display frame rate.
 */
import type { ExpressionSpecification } from 'maplibre-gl';
import type { HeatmapResponse } from '../api/types';
import { RISK_LEVELS } from './risk';

export type HeatMetric = 'risk' | 'wind' | 'rain' | 'snow';

export interface MetricConfig {
  key: HeatMetric;
  label: string;
  unit: string;
  prefix: string;
  /** Value mapped to full intensity. */
  max: number;
  /** Lower edges of Moderate, High, Severe, No Travel for this variable. */
  thresholds: [number, number, number, number];
  format: (value: number) => string;
}

export const METRICS: Record<HeatMetric, MetricConfig> = {
  risk: {
    key: 'risk', label: 'Risk', unit: 'level', prefix: 'k', max: 4, thresholds: [1, 2, 3, 4],
    format: (v) => RISK_LEVELS[Math.min(4, Math.floor(v))].label,
  },
  wind: {
    key: 'wind', label: 'Wind', unit: 'mph', prefix: 'w', max: 60, thresholds: [25, 35, 45, 55],
    format: (v) => `${v.toFixed(0)} mph`,
  },
  rain: {
    key: 'rain', label: 'Rain', unit: 'in/hr', prefix: 'r', max: 1.1, thresholds: [0.1, 0.25, 0.5, 1.0],
    format: (v) => `${v.toFixed(2)} in/hr`,
  },
  snow: {
    key: 'snow', label: 'Snow', unit: 'in/hr', prefix: 's', max: 3.3, thresholds: [0.5, 1, 2, 3],
    format: (v) => `${v.toFixed(2)} in/hr`,
  },
};

const PREFIX_FIELDS: [string, keyof Pick<HeatmapResponse, 'wind' | 'rain' | 'snow' | 'risk'>][] = [
  ['w', 'wind'],
  ['r', 'rain'],
  ['s', 'snow'],
  ['k', 'risk'],
];

export function heatmapToGeoJSON(data: HeatmapResponse): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: data.cells.map(([lat, lon], i) => {
      const properties: Record<string, number | null> = {};
      for (const [prefix, field] of PREFIX_FIELDS) {
        const row = data[field][i];
        for (let h = 0; h < data.hours; h++) properties[`${prefix}${h}`] = row[h];
      }
      return { type: 'Feature', id: i, geometry: { type: 'Point', coordinates: [lon, lat] }, properties };
    }),
  };
}

export function valueExpression(metric: HeatMetric, hour: number): ExpressionSpecification {
  return ['coalesce', ['get', `${METRICS[metric].prefix}${hour}`], 0];
}

export function weightExpression(metric: HeatMetric, hour: number): ExpressionSpecification {
  const { max } = METRICS[metric];
  return ['/', ['min', valueExpression(metric, hour), max], max];
}

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Density → colour, with colour stops placed exactly on the risk thresholds. */
export function colorExpression(metric: HeatMetric): ExpressionSpecification {
  const { max, thresholds } = METRICS[metric];
  const [low, moderate, high, severe, noTravel] = RISK_LEVELS.map((l) => l.color);
  const t = thresholds.map((v) => v / max);
  return [
    'interpolate', ['linear'], ['heatmap-density'],
    0, rgba(low, 0),
    t[0] * 0.15, rgba(low, 0.18),
    t[0] * 0.7, rgba(low, 0.38),
    t[0], rgba(moderate, 0.5),
    t[1], rgba(high, 0.58),
    t[2], rgba(severe, 0.66),
    t[3], rgba(noTravel, 0.72),
    ...(t[3] < 1 ? [1, rgba(noTravel, 0.78)] : []),
  ] as ExpressionSpecification;
}

/**
 * Kernel radius that scales with the map so the field looks the same at
 * every zoom: RADIUS_FACTOR grid cells wide.
 */
const RADIUS_FACTOR = 2.0;
const PX_PER_DEG_AT_Z0 = 512 / 360;

export function radiusExpression(gridStepDeg: number, factor = RADIUS_FACTOR): ExpressionSpecification {
  const r0 = factor * gridStepDeg * PX_PER_DEG_AT_Z0;
  return ['interpolate', ['exponential', 2], ['zoom'], 0, r0, 12, r0 * 2 ** 12];
}

/**
 * MapLibre sums Gaussian kernels (σ = radius / 3, peak 1/√(2π)). For points on
 * a regular lat/lon grid the sum is ≈ value · 2.5066 · (R/3)² / (Δx·Δy), where
 * in Web Mercator Δy = Δx / cos(lat). Dividing that out makes heatmap
 * density ≈ the cell's normalized value, so colours match the risk thresholds.
 */
export function intensityFor(data: HeatmapResponse, factor = RADIUS_FACTOR): number {
  const meanLat = data.cells.reduce((sum, [lat]) => sum + lat, 0) / Math.max(1, data.cells.length);
  const coverage = (Math.sqrt(2 * Math.PI) * factor ** 2 * Math.cos((meanLat * Math.PI) / 180)) / 9;
  return 1 / coverage;
}

export function legendStops(metric: HeatMetric): { label: string; color: string; value: string }[] {
  const cfg = METRICS[metric];
  return [
    { label: 'Low', color: RISK_LEVELS[0].color, value: `< ${cfg.key === 'risk' ? '1' : cfg.thresholds[0]}` },
    ...cfg.thresholds.map((v, i) => ({
      label: RISK_LEVELS[i + 1].label,
      color: RISK_LEVELS[i + 1].color,
      value: cfg.key === 'risk' ? `${i + 1}` : `${i === 3 && cfg.key !== 'wind' ? '>' : '≥'} ${v}`,
    })),
  ];
}
