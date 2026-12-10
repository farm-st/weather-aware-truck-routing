"""Route generation via OSRM, guaranteeing a fixed number of distinct options.

OSRM's ``alternatives`` parameter returns *up to* N routes, and often fewer
(e.g. 1–2 for many city pairs). When it falls short we ask for routes that
pass through a "via" point pushed sideways from the fastest route's midpoint,
which reliably produces a meaningfully different corridor. Candidates that
mostly overlap an existing option, or that are unreasonable detours, are
discarded.

OSRM's public server only offers a car profile, so travel time is adjusted
for trucks by capping every road segment's speed (TRUCK_MAX_SPEED_MPH).
"""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

from django.conf import settings
from django.core.cache import cache

from .geo import METERS_PER_MILE, LatLon, RouteTrack, destination_point, haversine_mi
from .http import UpstreamError, get_json

logger = logging.getLogger(__name__)

MAX_OVERLAP = 0.80  # a new option must differ on at least 20% of its length
MAX_DETOUR_RATIO = 1.6  # reject options taking >60% longer than the fastest
ROUTE_CACHE_SECONDS = 6 * 3600


@dataclass
class RouteOption:
    track: RouteTrack
    osrm_duration_s: float
    summary: str
    source: str  # "osrm" (native alternative) or "via" (generated detour)
    via_miles: tuple[float, ...] = ()  # distance of each intermediate waypoint

    @property
    def distance_mi(self) -> float:
        return self.track.total_miles

    @property
    def duration_s(self) -> float:
        return self.track.total_seconds


class OsrmClient:
    def __init__(self, base_url: str | None = None, truck_max_mph: float | None = None):
        cfg = settings.ROUTING
        self.base_url = (base_url or cfg["OSRM_BASE_URL"]).rstrip("/")
        self.truck_max_mps = (truck_max_mph or cfg["TRUCK_MAX_SPEED_MPH"]) * METERS_PER_MILE / 3600

    def routes(self, waypoints: list[LatLon], alternatives: int = 0) -> list[RouteOption]:
        coords = ";".join(f"{lon:.6f},{lat:.6f}" for lat, lon in waypoints)
        params = {
            "overview": "full",
            "geometries": "geojson",
            "steps": "true",  # needed for the leg summary ("I 35, I 70")
            "annotations": "duration,distance",
            "alternatives": str(alternatives) if alternatives and len(waypoints) == 2 else "false",
        }
        url = f"{self.base_url}/route/v1/driving/{coords}"
        cache_key = f"osrm1:{coords}:{params['alternatives']}"
        data = cache.get(cache_key)
        if data is None:
            data = get_json(url, params)
            if data.get("code") != "Ok":
                raise UpstreamError(f"OSRM could not route between these points ({data.get('code')})")
            # Strip bulky per-step geometry before caching; only leg summaries are used.
            for route in data["routes"]:
                for leg in route["legs"]:
                    leg.pop("steps", None)
            cache.set(cache_key, data, ROUTE_CACHE_SECONDS)
        return [self._to_option(r, "osrm" if len(waypoints) == 2 else "via") for r in data["routes"]]

    def _to_option(self, route: dict, source: str) -> RouteOption:
        coords = [(lat, lon) for lon, lat in route["geometry"]["coordinates"]]
        durations: list[float] = []
        distances: list[float] = []
        for leg in route["legs"]:
            ann = leg.get("annotation") or {}
            durations.extend(ann.get("duration", []))
            distances.extend(ann.get("distance", []))

        if len(durations) == len(coords) - 1 and len(distances) == len(durations):
            # Truck time per segment: never faster than the truck speed cap.
            seconds = [0.0]
            for dur, dist in zip(durations, distances):
                seconds.append(seconds[-1] + max(dur, dist / self.truck_max_mps))
        else:
            # Annotation misaligned with geometry: spread the time by distance.
            logger.warning("OSRM annotation/geometry mismatch; using proportional timing")
            total = max(route["duration"], route["distance"] / self.truck_max_mps)
            track = RouteTrack(coords, [0.0] * len(coords))
            seconds = [total * m / track.total_miles for m in track.miles]

        names = [n.strip() for leg in route["legs"] for n in leg.get("summary", "").split(",")]
        summary = ", ".join(dict.fromkeys(n for n in names if n))
        return RouteOption(RouteTrack(coords, seconds), route["duration"], summary, source)


def overlap_ratio(candidate: RouteTrack, existing: RouteTrack, sample_mi: float = 2.0, tolerance_mi: float = 0.6) -> float:
    """Share of ``candidate``'s length that runs within ``tolerance_mi`` of ``existing``."""
    cell = 0.01  # ~0.7 mi grid used as a cheap spatial index
    occupied: set[tuple[int, int]] = set()
    mile = 0.0
    while mile <= existing.total_miles:
        lat, lon = existing.point_at_mile(mile)
        occupied.add((round(lat / cell), round(lon / cell)))
        mile += 0.25
    reach = max(1, round(tolerance_mi / 0.69))

    samples = hits = 0
    mile = 0.0
    while mile <= candidate.total_miles:
        lat, lon = candidate.point_at_mile(mile)
        ci, cj = round(lat / cell), round(lon / cell)
        samples += 1
        if any((ci + di, cj + dj) in occupied for di in range(-reach, reach + 1) for dj in range(-reach, reach + 1)):
            hits += 1
        mile += sample_mi
    return hits / samples if samples else 1.0


def via_candidates(primary: RouteTrack, origin: LatLon, destination: LatLon) -> list[LatLon]:
    """Detour points to the left/right of the fastest route, nearest first."""
    straight = haversine_mi(origin, destination)
    points = []
    for factor in (0.18, 0.35):
        offset = min(150.0, max(8.0, straight * factor))
        for fraction in (0.5, 0.35, 0.65):
            mile = primary.total_miles * fraction
            anchor = primary.point_at_mile(mile)
            heading = primary.heading_at_mile(mile)
            for side in (90, -90):
                points.append(destination_point(anchor, heading + side, offset))
    return points


def has_spur(option: RouteOption) -> bool:
    """True when the route drives out to a via point and straight back (a U-turn spur)."""
    track = option.track
    for via in option.via_miles:
        for d in (1.0, 3.0, 8.0):
            if via - d < 0 or via + d > track.total_miles:
                continue
            if haversine_mi(track.point_at_mile(via - d), track.point_at_mile(via + d)) < 0.35 * d:
                return True
    return False


def is_distinct(candidate: RouteOption, chosen: list[RouteOption], fastest_s: float) -> bool:
    if candidate.duration_s > fastest_s * MAX_DETOUR_RATIO or has_spur(candidate):
        return False
    return all(overlap_ratio(candidate.track, c.track) < MAX_OVERLAP for c in chosen)


def plan_route_options(origin: LatLon, destination: LatLon, count: int | None = None, client: OsrmClient | None = None) -> list[RouteOption]:
    """Return ``count`` distinct route options, fastest first."""
    count = count or settings.ROUTING["ROUTE_COUNT"]
    client = client or OsrmClient()

    native = client.routes([origin, destination], alternatives=count)
    if not native:
        raise UpstreamError("No route found between origin and destination")
    native.sort(key=lambda r: r.duration_s)
    fastest_s = native[0].duration_s

    chosen: list[RouteOption] = []
    for option in native:
        if not chosen or is_distinct(option, chosen, fastest_s):
            chosen.append(option)
        if len(chosen) == count:
            break

    if len(chosen) < count:
        vias = via_candidates(chosen[0].track, origin, destination)
        # Query detours in small parallel waves; stop as soon as we have enough.
        with ThreadPoolExecutor(max_workers=3) as pool:
            for i in range(0, len(vias), 3):
                wave = vias[i : i + 3]
                for result in pool.map(lambda v: _safe_via_route(client, origin, v, destination), wave):
                    if result and len(chosen) < count and is_distinct(result, chosen, fastest_s):
                        chosen.append(result)
                if len(chosen) >= count:
                    break

    chosen.sort(key=lambda r: r.duration_s)
    return chosen


def _safe_via_route(client: OsrmClient, origin: LatLon, via: LatLon, destination: LatLon) -> RouteOption | None:
    try:
        routes = client.routes([origin, via, destination])
        return routes[0] if routes else None
    except UpstreamError as exc:
        logger.info("Via route through %s failed: %s", via, exc)
        return None
