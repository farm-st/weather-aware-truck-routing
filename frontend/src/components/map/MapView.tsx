import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, Popup, ScaleControl, setWorkerUrl,
  type GeoJSONSource, type LngLatBoundsLike, type MapLayerMouseEvent, type MapMouseEvent,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Box } from '@mui/material';
import type { HeatmapResponse, PlanResponse } from '../../api/types';
import {
  colorExpression, heatmapToGeoJSON, intensityFor, radiusExpression, weightExpression, type HeatMetric,
} from '../../lib/heatmap';
import { riskColor, routeColor } from '../../lib/risk';
import { positionAt } from '../../lib/timeline';
import { BASEMAPS, type Basemap } from '../../lib/basemaps';
import { endpointElement, routeLabelElement, truckElement } from './markers';
import { checkpointPopupHtml, heatPopupHtml } from './popups';

// MapLibre locates its worker relative to its own module, which breaks once
// bundled; point it at the worker file Vite emits as a hashed asset instead.
setWorkerUrl(maplibreWorkerUrl);

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const LABEL_FRACTIONS: Record<string, number> = { A: 0.5, B: 0.4, C: 0.62 };

export interface CheckpointFocus {
  routeId: string;
  index: number;
  nonce: number;
}

interface Props {
  plan: PlanResponse | null;
  selectedRouteId: string | null;
  onSelectRoute: (id: string) => void;
  heatmap: HeatmapResponse | null;
  heatmapVisible: boolean;
  metric: HeatMetric;
  hour: number;
  /** Absolute time shown by the forecast slider (moves the truck markers). */
  forecastTime: Date | null;
  focus: CheckpointFocus | null;
  basemap: Basemap;
  /** Pixels covered by floating panels, so fitted routes stay visible. */
  insets: { left: number; bottom: number };
}

/** Our sources and layers, (re)added on top of whichever basemap style is loaded. */
function addAppLayers(map: MapLibreMap) {
  const firstSymbol = map.getStyle().layers.find((layer) => layer.type === 'symbol')?.id;

  map.addSource('heat', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'heat', type: 'heatmap', source: 'heat', maxzoom: 11, paint: { 'heatmap-opacity': 0.9 } }, firstSymbol);
  map.addLayer({ id: 'heat-hit', type: 'circle', source: 'heat', maxzoom: 11, paint: { 'circle-opacity': 0, 'circle-radius': 10 } }, firstSymbol);

  map.addSource('routes', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'routes-casing', type: 'line', source: 'routes',
    layout: { 'line-join': 'round', 'line-cap': 'round', 'line-sort-key': ['get', 'sort'] },
    paint: { 'line-color': ['case', ['get', 'selected'], ['get', 'color'], '#ffffff'], 'line-width': ['case', ['get', 'selected'], 10, 7], 'line-opacity': ['case', ['get', 'selected'], 1, 0.85] },
  });
  map.addLayer({
    id: 'routes-line', type: 'line', source: 'routes',
    layout: { 'line-join': 'round', 'line-cap': 'round', 'line-sort-key': ['get', 'sort'] },
    paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'selected'], 6, 4], 'line-opacity': ['case', ['get', 'selected'], 1, 0.6] },
  });

  map.addSource('risk', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'risk-line', type: 'line', source: 'risk',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 5.5 },
  });

  map.addSource('checkpoints', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'checkpoints', type: 'circle', source: 'checkpoints',
    layout: { 'circle-sort-key': ['case', ['get', 'selected'], 1, 0] },
    paint: {
      'circle-color': ['get', 'color'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, ['case', ['get', 'selected'], 4.5, 2.5], 9, ['case', ['get', 'selected'], 8, 5]],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': ['case', ['get', 'selected'], 1.75, 1],
      'circle-opacity': ['case', ['get', 'selected'], 1, 0.7],
      'circle-stroke-opacity': ['case', ['get', 'selected'], 1, 0.7],
    },
  });
}

/**
 * Imperative MapLibre wrapper. React state flows in through props; each
 * concern (routes, heatmap data, heatmap hour, trucks) has its own effect so
 * that, e.g., moving the slider never touches the route sources.
 */
export function MapView({ plan, selectedRouteId, onSelectRoute, heatmap, heatmapVisible, metric, hour, forecastTime, focus, basemap, insets }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  // Incremented every time a style finishes loading (initial load and basemap
  // switches). Effects that own sources/layers depend on it so they re-apply
  // their data after MapLibre replaces the style.
  const [styleGen, setStyleGen] = useState(0);
  const ready = styleGen > 0;

  // Latest values for event handlers registered once at init.
  const latest = useRef({ plan, onSelectRoute, hour, metric, heatmapVisible, selectedRouteId });
  useLayoutEffect(() => {
    latest.current = { plan, onSelectRoute, hour, metric, heatmapVisible, selectedRouteId };
  });

  const initialBasemap = useRef(basemap);
  const insetsRef = useRef(insets);
  useLayoutEffect(() => {
    insetsRef.current = insets;
  });

  const [popup] = useState(() => new Popup({ closeButton: true, maxWidth: '280px', offset: 10 }));
  const [hoverPopup] = useState(
    () => new Popup({ closeButton: false, closeOnClick: false, maxWidth: '220px', offset: 12, className: 'hover-popup' }),
  );

  // --- init -------------------------------------------------------------
  useEffect(() => {
    const map = new MapLibreMap({
      container: container.current!,
      style: BASEMAPS[initialBasemap.current].url,
      center: [-98.5, 39.5],
      zoom: 3.6,
      attributionControl: { compact: true },
      fadeDuration: 0,
    });
    mapRef.current = map;
    map.addControl(new NavigationControl({ visualizePitch: false }), 'top-right');
    map.addControl(new ScaleControl({ unit: 'imperial' }), 'bottom-right');

    map.on('style.load', () => {
      addAppLayers(map);
      setStyleGen((g) => g + 1);
    });

    map.on('load', () => {

      const pointer = () => (map.getCanvas().style.cursor = 'pointer');
      const unpointer = () => (map.getCanvas().style.cursor = '');
      for (const id of ['routes-line', 'checkpoints']) {
        map.on('mouseenter', id, pointer);
        map.on('mouseleave', id, unpointer);
      }

      map.on('click', 'routes-line', (e: MapLayerMouseEvent) => {
        if (map.queryRenderedFeatures(e.point, { layers: ['checkpoints'] }).length) return;
        const id = e.features?.[0]?.properties?.id;
        if (id) latest.current.onSelectRoute(id);
      });

      map.on('click', 'checkpoints', (e: MapLayerMouseEvent) => {
        const props = e.features?.[0]?.properties;
        const route = latest.current.plan?.routes.find((r) => r.id === props?.routeId);
        const cp = route?.checkpoints[props?.index];
        if (!route || !cp) return;
        hoverPopup.remove();
        popup.setLngLat([cp.lon, cp.lat]).setHTML(checkpointPopupHtml(route, cp)).addTo(map);
        if (route.id !== latest.current.selectedRouteId) latest.current.onSelectRoute(route.id);
      });

      // Hover read-out of the heatmap cell under the cursor.
      map.on('mousemove', (e: MapMouseEvent) => {
        if (!map.getLayer('heat-hit')) return; // style is being swapped
        const { heatmapVisible: visible, hour: h, metric: m } = latest.current;
        const overInteractive = map.queryRenderedFeatures(e.point, { layers: ['checkpoints', 'routes-line'] }).length > 0;
        const cell = visible && !overInteractive ? map.queryRenderedFeatures(e.point, { layers: ['heat-hit'] })[0] : undefined;
        if (!cell || popup.isOpen()) {
          hoverPopup.remove();
          return;
        }
        hoverPopup.setLngLat(e.lngLat).setHTML(heatPopupHtml(cell.properties as Record<string, number | null>, h, m)).addTo(map);
      });
      map.getCanvas().addEventListener('mouseleave', () => hoverPopup.remove());

    });

    return () => {
      map.remove();
      mapRef.current = null;
      setStyleGen(0);
    };
  }, [popup, hoverPopup]);

  // --- basemap switching (layers are re-added on 'style.load') -------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || basemap === initialBasemap.current) return;
    initialBasemap.current = basemap;
    map.setStyle(BASEMAPS[basemap].url, { diff: false });
  }, [basemap, ready]);

  // --- routes, risk segments, checkpoints ---------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const routes = plan?.routes ?? [];
    const selected = routes.find((r) => r.id === selectedRouteId);

    (map.getSource('routes') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: routes.map((r) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: r.geometry },
        properties: { id: r.id, color: routeColor(r.id), selected: r.id === selectedRouteId, sort: r.id === selectedRouteId ? 10 : -r.rank },
      })),
    });
    (map.getSource('risk') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: (selected?.risk_segments ?? []).map((seg) => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: seg.coordinates },
        properties: { color: riskColor(seg.level) },
      })),
    });
    (map.getSource('checkpoints') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: routes.flatMap((r) =>
        r.checkpoints.map((cp) => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [cp.lon, cp.lat] },
          properties: { routeId: r.id, index: cp.index, color: riskColor(cp.risk?.level), selected: r.id === selectedRouteId },
        })),
      ),
    });
  }, [plan, selectedRouteId, ready, styleGen]);

  // --- camera: fit all routes (new plan, or the side panel opened/closed) ---
  const insetLeft = insets.left;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !plan) return;
    const bounds = new LngLatBounds();
    plan.routes.forEach((r) => r.geometry.forEach((c) => bounds.extend(c)));
    const { bottom } = insetsRef.current;
    map.fitBounds(bounds as LngLatBoundsLike, { padding: { top: 70, bottom: bottom + 40, left: insetLeft + 50, right: 70 }, duration: 1100, maxZoom: 10 });
  }, [plan, ready, insetLeft]);

  // Back to the overview when results are cleared.
  const hadPlan = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (plan) hadPlan.current = true;
    else if (hadPlan.current) {
      hadPlan.current = false;
      popup.remove();
      map.easeTo({ center: [-98.5, 39.5], zoom: 3.6, duration: 900 });
    }
  }, [plan, ready, popup]);

  // --- HTML markers (once per plan) ---------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !plan) return;
    popup.remove();

    const { origin, destination } = plan.request;
    const markers = [
      new Marker({ element: endpointElement('origin') }).setLngLat([origin.lon, origin.lat]).addTo(map),
      new Marker({ element: endpointElement('destination') }).setLngLat([destination.lon, destination.lat]).addTo(map),
      ...plan.routes.map((r, i) => {
        const target = (LABEL_FRACTIONS[r.id] ?? 0.5) * r.duration_seconds;
        const el = routeLabelElement(r, r.id === plan.recommendation.route_id, i, () => latest.current.onSelectRoute(r.id));
        return new Marker({ element: el, anchor: 'bottom', offset: [0, -6] }).setLngLat(positionAt(r, target).position).addTo(map);
      }),
    ];
    return () => markers.forEach((m) => m.remove());
  }, [plan, ready, popup]);

  // Highlight the selected route's label chip.
  useEffect(() => {
    document.querySelectorAll<HTMLElement>('.route-label').forEach((el) => {
      const id = el.dataset.routeId;
      el.classList.toggle('selected', id === selectedRouteId);
    });
  }, [selectedRouteId, plan]);

  // --- trucks at the slider time ------------------------------------------
  const trucks = useRef<Map<string, Marker>>(new Map());
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !plan) return;
    const created = new Map(plan.routes.map((r) => [r.id, new Marker({ element: truckElement(r.id) }).setLngLat(r.geometry[0]).addTo(map)]));
    trucks.current = created;
    return () => {
      created.forEach((m) => m.remove());
      trucks.current = new Map();
    };
  }, [plan, ready]);

  useEffect(() => {
    if (!plan || !forecastTime) return;
    const elapsed = (forecastTime.getTime() - new Date(plan.request.departure).getTime()) / 1000;
    for (const route of plan.routes) {
      const marker = trucks.current.get(route.id);
      if (!marker) continue;
      const { position, arrived } = positionAt(route, elapsed);
      marker.setLngLat(position);
      const el = marker.getElement();
      el.classList.toggle('selected', route.id === selectedRouteId);
      el.classList.toggle('arrived', arrived);
      el.title = arrived ? `Route ${route.id}: arrived` : `Route ${route.id}: position at slider time`;
    }
  }, [plan, forecastTime, selectedRouteId, ready]);

  // --- heatmap data (once per heatmap response) ------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource('heat') as GeoJSONSource).setData(heatmap ? heatmapToGeoJSON(heatmap) : EMPTY);
    if (heatmap) {
      map.setPaintProperty('heat', 'heatmap-radius', radiusExpression(heatmap.grid_step_deg));
      map.setPaintProperty('heat', 'heatmap-intensity', intensityFor(heatmap));
      map.setPaintProperty('heat-hit', 'circle-radius', radiusExpression(heatmap.grid_step_deg, 0.5));
    }
  }, [heatmap, ready, styleGen]);

  // --- heatmap hour / metric (cheap: style expression swap only) -------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setPaintProperty('heat', 'heatmap-weight', weightExpression(metric, hour));
    map.setPaintProperty('heat', 'heatmap-color', colorExpression(metric));
  }, [metric, hour, ready, styleGen]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const visibility = heatmapVisible ? 'visible' : 'none';
    map.setLayoutProperty('heat', 'visibility', visibility);
    map.setLayoutProperty('heat-hit', 'visibility', visibility);
    if (!heatmapVisible) hoverPopup.remove();
  }, [heatmapVisible, ready, hoverPopup, styleGen]);

  // --- focus a checkpoint picked from the list -------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !plan || !focus) return;
    const route = plan.routes.find((r) => r.id === focus.routeId);
    const cp = route?.checkpoints[focus.index];
    if (!route || !cp) return;
    map.easeTo({ center: [cp.lon, cp.lat], zoom: Math.max(map.getZoom(), 7), duration: 600 });
    popup.setLngLat([cp.lon, cp.lat]).setHTML(checkpointPopupHtml(route, cp)).addTo(map);
  }, [focus, plan, ready, popup]);

  // zIndex 0 creates a stacking context so HTML markers never cover the overlay panels.
  return <Box ref={container} sx={{ position: 'absolute', inset: 0, zIndex: 0 }} />;
}
