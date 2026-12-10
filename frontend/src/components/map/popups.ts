import type { Checkpoint, PlannedRoute } from '../../api/types';
import { formatDateTime, formatMiles, weatherDescription } from '../../lib/format';
import { METRICS, type HeatMetric } from '../../lib/heatmap';
import { riskColor, riskLabel } from '../../lib/risk';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const fmt = (v: number | null | undefined, digits: number, unit: string) => (v == null ? '—' : `${v.toFixed(digits)} ${unit}`);

function badge(level: number | null): string {
  const color = riskColor(level);
  const text = level === 1 ? '#3b2f00' : '#fff';
  return `<span class="risk-badge" style="background:${color};color:${text}">${escapeHtml(riskLabel(level))}</span>`;
}

export function checkpointPopupHtml(route: PlannedRoute, cp: Checkpoint): string {
  const w = cp.weather;
  const isEnd = cp.index === route.checkpoints.length - 1;
  const where = cp.index === 0 ? 'Departure' : isEnd ? 'Arrival' : `Mile ${cp.mile.toFixed(0)}`;
  const drivers = cp.risk?.drivers.length ? `<div class="popup-drivers">${cp.risk.drivers.map(escapeHtml).join('<br/>')}</div>` : '';
  return `
    <div class="popup">
      <div class="popup-head">
        <span class="popup-title">Route ${escapeHtml(route.id)} · ${where}</span>
        ${badge(cp.risk?.level ?? null)}
      </div>
      <div class="popup-sub">ETA ${escapeHtml(formatDateTime(cp.eta))}</div>
      ${drivers}
      ${
        w
          ? `<table class="popup-table">
              <tr><td>Wind</td><td>${fmt(w.wind_mph, 0, 'mph')} <span class="muted">gust ${fmt(w.gust_mph, 0, 'mph')}</span></td></tr>
              <tr><td>Rain</td><td>${fmt(w.rain_in_hr, 2, 'in/hr')}</td></tr>
              <tr><td>Snow</td><td>${fmt(w.snow_in_hr, 2, 'in/hr')}</td></tr>
              <tr><td>Sky</td><td>${escapeHtml(weatherDescription(w.weather_code))}, ${fmt(w.temp_f, 0, '°F')}</td></tr>
            </table>`
          : '<div class="popup-sub">Forecast does not reach this ETA.</div>'
      }
      <div class="popup-foot">Represents ${formatMiles(cp.owned_miles, 1)} of road</div>
    </div>`;
}

export function heatPopupHtml(props: Record<string, number | null>, hour: number, metric: HeatMetric): string {
  const get = (prefix: string) => props[`${prefix}${hour}`];
  const risk = get('k');
  return `
    <div class="popup popup-compact">
      <div class="popup-head">
        <span class="popup-title">Forecast cell</span>
        ${badge(risk == null ? null : Math.min(4, Math.floor(risk)))}
      </div>
      <table class="popup-table">
        <tr class="${metric === 'wind' ? 'hl' : ''}"><td>Wind</td><td>${fmt(get('w'), 0, 'mph')}</td></tr>
        <tr class="${metric === 'rain' ? 'hl' : ''}"><td>Rain</td><td>${fmt(get('r'), 2, 'in/hr')}</td></tr>
        <tr class="${metric === 'snow' ? 'hl' : ''}"><td>Snow</td><td>${fmt(get('s'), 2, 'in/hr')}</td></tr>
      </table>
      <div class="popup-foot">${metric === 'risk' ? 'Risk includes load rules' : `Showing ${escapeHtml(METRICS[metric].label.toLowerCase())}`}</div>
    </div>`;
}
