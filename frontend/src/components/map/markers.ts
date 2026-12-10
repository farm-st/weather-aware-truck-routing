import type { PlannedRoute } from '../../api/types';
import { formatDuration } from '../../lib/format';
import { riskColor, routeColor } from '../../lib/risk';

/**
 * DOM elements for MapLibre HTML markers (cheap to move; no React re-render).
 *
 * MapLibre positions a marker by writing `transform` on the OUTER element, so
 * all visuals and CSS animations live on an inner element to avoid fighting it.
 */

function shell(className: string, inner: string): { outer: HTMLElement; innerEl: HTMLElement } {
  const outer = document.createElement('div');
  outer.className = className;
  const innerEl = document.createElement('div');
  innerEl.className = `${className}-inner`;
  innerEl.innerHTML = inner;
  outer.appendChild(innerEl);
  return { outer, innerEl };
}

export function endpointElement(kind: 'origin' | 'destination'): HTMLElement {
  const { outer } = shell(`endpoint-marker endpoint-${kind}`, '');
  outer.setAttribute('aria-label', kind);
  return outer;
}

export function routeLabelElement(route: PlannedRoute, recommended: boolean, index: number, onClick: () => void): HTMLElement {
  const worst = route.risk.worst;
  const { outer, innerEl } = shell(
    'route-label',
    `<span class="route-label-id">${route.id}</span>
     <span class="route-label-text">${formatDuration(route.duration_seconds)} · ${Math.round(route.distance_miles)} mi</span>
     <span class="route-label-dot" style="background:${riskColor(worst?.level)}" title="Worst: ${worst?.label ?? 'n/a'}"></span>
     ${recommended ? '<span class="route-label-star" title="Recommended">★</span>' : ''}`,
  );
  outer.dataset.routeId = route.id;
  outer.style.setProperty('--route-color', routeColor(route.id));
  innerEl.style.animationDelay = `${250 + index * 90}ms`;
  innerEl.setAttribute('role', 'button');
  innerEl.tabIndex = 0;
  const activate = (e: Event) => {
    e.stopPropagation();
    onClick();
  };
  innerEl.addEventListener('click', activate);
  innerEl.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && activate(e));
  return outer;
}

const TRUCK_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M20 8h-3V4H3c-1.1 0-2 .9-2 2v11h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-5l-3-4zM6 18.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm13.5-9 1.96 2.5H17V9.5h2.5zM18 18.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/></svg>';

export function truckElement(routeId: string): HTMLElement {
  const { outer } = shell('truck-marker', `${TRUCK_SVG}<span>${routeId}</span>`);
  outer.style.setProperty('--route-color', routeColor(routeId));
  return outer;
}
