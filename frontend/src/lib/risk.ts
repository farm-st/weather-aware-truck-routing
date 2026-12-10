import type { RiskKey } from '../api/types';

export interface RiskLevelInfo {
  level: number;
  key: RiskKey;
  label: string;
  color: string;
}

/** Colour-blind-safer ramp: green → amber → orange → red → purple. */
export const RISK_LEVELS: RiskLevelInfo[] = [
  { level: 0, key: 'low', label: 'Low', color: '#2f9e5b' },
  { level: 1, key: 'moderate', label: 'Moderate', color: '#e3b505' },
  { level: 2, key: 'high', label: 'High', color: '#f0731b' },
  { level: 3, key: 'severe', label: 'Severe', color: '#d62839' },
  { level: 4, key: 'no_travel', label: 'No Travel', color: '#6b2fa3' },
];

export const UNKNOWN_COLOR = '#9aa3ad';

export function riskColor(level: number | null | undefined): string {
  return level == null ? UNKNOWN_COLOR : (RISK_LEVELS[level]?.color ?? UNKNOWN_COLOR);
}

export function riskLabel(level: number | null | undefined): string {
  return level == null ? 'No forecast' : (RISK_LEVELS[level]?.label ?? 'Unknown');
}

/** Distinct, risk-neutral colours used to tell routes apart. */
export const ROUTE_COLORS: Record<string, string> = { A: '#2563eb', B: '#0f766e', C: '#64748b' };

export function routeColor(id: string): string {
  return ROUTE_COLORS[id] ?? '#334155';
}
