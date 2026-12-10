"""Checkpoint sampling along a route at a fixed mile interval.

Checkpoints sit at mile 0, N, 2N, … and at the destination. Each checkpoint's
weather is read at the truck's ETA there, and it "owns" the stretch of road
closer to it than to its neighbours (half the gap on each side). Those owned
miles are what the recommender sums into Severe/High miles, so the per-level
miles of a route always add up to the route's total distance.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from .geo import LatLon, RouteTrack
from .risk import RiskAssessment, assess
from .weather import Cell, HourlySeries, WeatherSample, snap

ALLOWED_INTERVALS_MI = (10, 25, 50)
CHECKPOINT_GRID_DEG = 0.1  # ~7 mi: finer than the smallest sampling interval


@dataclass
class Checkpoint:
    index: int
    mile: float
    point: LatLon
    eta: datetime
    owned_miles: float
    cell: Cell
    weather: WeatherSample | None = None
    risk: RiskAssessment | None = None  # None when no forecast covers the ETA

    def as_dict(self) -> dict:
        return {
            "index": self.index,
            "mile": round(self.mile, 1),
            "lat": round(self.point[0], 5),
            "lon": round(self.point[1], 5),
            "eta": self.eta.isoformat(),
            "owned_miles": round(self.owned_miles, 2),
            "weather": self.weather.as_dict() if self.weather else None,
            "risk": self.risk.as_dict() if self.risk else None,
        }


def checkpoint_miles(total_miles: float, interval: float) -> list[float]:
    miles = []
    m = 0.0
    while m < total_miles - 1e-6:
        miles.append(m)
        m += interval
    miles.append(total_miles)
    return miles


def build_checkpoints(track: RouteTrack, departure: datetime, interval: float) -> list[Checkpoint]:
    miles = checkpoint_miles(track.total_miles, interval)
    checkpoints = []
    for i, mile in enumerate(miles):
        left = (mile - miles[i - 1]) / 2 if i > 0 else 0.0
        right = (miles[i + 1] - mile) / 2 if i < len(miles) - 1 else 0.0
        point = track.point_at_mile(mile)
        checkpoints.append(
            Checkpoint(
                index=i,
                mile=mile,
                point=point,
                eta=departure + timedelta(seconds=track.seconds_at_mile(mile)),
                owned_miles=left + right,
                cell=snap(point, CHECKPOINT_GRID_DEG),
            )
        )
    return checkpoints


def apply_weather(checkpoints: list[Checkpoint], series: dict[Cell, HourlySeries], load_lb: float) -> None:
    for cp in checkpoints:
        s = series.get(cp.cell)
        cp.weather = s.sample_at(cp.eta) if s else None
        if cp.weather is not None:
            w = cp.weather
            cp.risk = assess(w.wind_mph, w.rain_in_hr, w.snow_in_hr, load_lb)
