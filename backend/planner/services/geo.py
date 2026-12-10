"""Small, dependency-free geodesy helpers.

Coordinates are ``(lat, lon)`` tuples in degrees unless stated otherwise.
Distances are in statute miles because every business rule (sampling
interval, risk miles) is expressed in miles.
"""

from __future__ import annotations

import math
from bisect import bisect_right
from dataclasses import dataclass, field
from typing import Sequence

EARTH_RADIUS_MI = 3958.7613
METERS_PER_MILE = 1609.344

LatLon = tuple[float, float]


def haversine_mi(a: LatLon, b: LatLon) -> float:
    lat1, lon1 = map(math.radians, a)
    lat2, lon2 = map(math.radians, b)
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * EARTH_RADIUS_MI * math.asin(min(1.0, math.sqrt(h)))


def bearing_deg(a: LatLon, b: LatLon) -> float:
    lat1, lon1 = map(math.radians, a)
    lat2, lon2 = map(math.radians, b)
    dlon = lon2 - lon1
    x = math.sin(dlon) * math.cos(lat2)
    y = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(dlon)
    return (math.degrees(math.atan2(x, y)) + 360) % 360


def destination_point(origin: LatLon, bearing: float, distance_mi: float) -> LatLon:
    """Point reached by travelling ``distance_mi`` from ``origin`` on ``bearing``."""
    lat1, lon1 = map(math.radians, origin)
    brg = math.radians(bearing)
    d = distance_mi / EARTH_RADIUS_MI
    lat2 = math.asin(math.sin(lat1) * math.cos(d) + math.cos(lat1) * math.sin(d) * math.cos(brg))
    lon2 = lon1 + math.atan2(math.sin(brg) * math.sin(d) * math.cos(lat1), math.cos(d) - math.sin(lat1) * math.sin(lat2))
    return math.degrees(lat2), (math.degrees(lon2) + 540) % 360 - 180


def cumulative_miles(coords: Sequence[LatLon]) -> list[float]:
    total = 0.0
    out = [0.0]
    for prev, cur in zip(coords, coords[1:]):
        total += haversine_mi(prev, cur)
        out.append(total)
    return out


def simplify_indices(coords: Sequence[LatLon], tolerance_m: float) -> list[int]:
    """Ramer–Douglas–Peucker simplification; returns the indices to keep.

    Uses a local equirectangular projection, which is accurate enough for
    choosing which vertices to drop. Iterative to avoid recursion limits on
    long (30k+ vertex) cross-country routes.
    """
    n = len(coords)
    if n < 3:
        return list(range(n))
    mean_lat = math.radians(sum(c[0] for c in coords) / n)
    kx = math.cos(mean_lat) * 111_320.0
    ky = 110_540.0
    pts = [(c[1] * kx, c[0] * ky) for c in coords]
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    tol2 = tolerance_m * tolerance_m
    while stack:
        start, end = stack.pop()
        (x1, y1), (x2, y2) = pts[start], pts[end]
        dx, dy = x2 - x1, y2 - y1
        seg_len2 = dx * dx + dy * dy
        max_d2, max_i = -1.0, -1
        for i in range(start + 1, end):
            px, py = pts[i]
            if seg_len2 == 0:
                d2 = (px - x1) ** 2 + (py - y1) ** 2
            else:
                t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / seg_len2))
                d2 = (px - x1 - t * dx) ** 2 + (py - y1 - t * dy) ** 2
            if d2 > max_d2:
                max_d2, max_i = d2, i
        if max_d2 > tol2:
            keep[max_i] = True
            stack.append((start, max_i))
            stack.append((max_i, end))
    return [i for i, k in enumerate(keep) if k]


@dataclass
class RouteTrack:
    """A route polyline annotated with distance and truck travel time.

    ``miles[i]`` and ``seconds[i]`` are cumulative values at ``coords[i]``,
    so position and ETA at any distance can be interpolated in O(log n).
    """

    coords: list[LatLon]
    seconds: list[float]
    miles: list[float] = field(default_factory=list)

    def __post_init__(self) -> None:
        if len(self.coords) < 2:
            raise ValueError("A route needs at least two coordinates")
        if len(self.seconds) != len(self.coords):
            raise ValueError("seconds must align with coords")
        if not self.miles:
            self.miles = cumulative_miles(self.coords)

    @property
    def total_miles(self) -> float:
        return self.miles[-1]

    @property
    def total_seconds(self) -> float:
        return self.seconds[-1]

    def _locate(self, values: list[float], target: float) -> tuple[int, float]:
        """Segment index and fraction along it where ``values`` reaches ``target``."""
        target = max(values[0], min(values[-1], target))
        i = bisect_right(values, target) - 1
        i = max(0, min(i, len(values) - 2))
        span = values[i + 1] - values[i]
        frac = 0.0 if span <= 0 else (target - values[i]) / span
        return i, frac

    def _point(self, i: int, frac: float) -> LatLon:
        (lat1, lon1), (lat2, lon2) = self.coords[i], self.coords[i + 1]
        return lat1 + (lat2 - lat1) * frac, lon1 + (lon2 - lon1) * frac

    def point_at_mile(self, mile: float) -> LatLon:
        return self._point(*self._locate(self.miles, mile))

    def seconds_at_mile(self, mile: float) -> float:
        i, frac = self._locate(self.miles, mile)
        return self.seconds[i] + (self.seconds[i + 1] - self.seconds[i]) * frac

    def point_at_seconds(self, seconds: float) -> LatLon:
        return self._point(*self._locate(self.seconds, seconds))

    def heading_at_mile(self, mile: float) -> float:
        i, _ = self._locate(self.miles, mile)
        return bearing_deg(self.coords[i], self.coords[i + 1])

    def slice_coords(self, start_mile: float, end_mile: float) -> list[LatLon]:
        """Polyline between two distances, including interpolated end points."""
        i0, _ = self._locate(self.miles, start_mile)
        i1, _ = self._locate(self.miles, end_mile)
        inner = [c for c, m in zip(self.coords[i0 + 1 : i1 + 1], self.miles[i0 + 1 : i1 + 1]) if start_mile < m < end_mile]
        return [self.point_at_mile(start_mile), *inner, self.point_at_mile(end_mile)]

    def simplified(self, tolerance_m: float = 40.0) -> "RouteTrack":
        idx = simplify_indices(self.coords, tolerance_m)
        return RouteTrack(
            coords=[self.coords[i] for i in idx],
            seconds=[self.seconds[i] for i in idx],
            miles=[self.miles[i] for i in idx],
        )
