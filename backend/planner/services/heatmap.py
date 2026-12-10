"""Weather grid covering the trip corridor for the 0–48 h heatmap.

The corridor is every grid cell within ``half_width`` miles of any route.
Grid resolution adapts to trip length so the number of forecast locations
stays bounded (good for API quotas and payload size) while short trips
still get a fine-grained field.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta

from .geo import LatLon, RouteTrack, haversine_mi
from .risk import risk_index
from .weather import Cell, WeatherService, snap

HEATMAP_HOURS = 49  # forecast hours 0..48 inclusive
TARGET_CELLS = 320
MAX_CELLS = 450
GRID_STEPS_DEG = (0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1.0)
MILES_PER_DEG_LAT = 69.0


def corridor_half_width(tracks: list[RouteTrack]) -> float:
    longest = max(t.total_miles for t in tracks)
    return min(60.0, max(20.0, longest * 0.06))


def _cells_for_step(tracks: list[RouteTrack], step: float, half_width: float) -> set[Cell]:
    cells: set[Cell] = set()
    sample_every = max(2.0, step * MILES_PER_DEG_LAT * 0.5)
    for track in tracks:
        mile = 0.0
        while True:
            lat, lon = track.point_at_mile(mile)
            dlat = half_width / MILES_PER_DEG_LAT
            dlon = half_width / (MILES_PER_DEG_LAT * max(0.2, math.cos(math.radians(lat))))
            for i in range(math.floor((lat - dlat) / step), math.ceil((lat + dlat) / step) + 1):
                for j in range(math.floor((lon - dlon) / step), math.ceil((lon + dlon) / step) + 1):
                    cell = snap((i * step, j * step), step)
                    if haversine_mi((lat, lon), cell) <= half_width:
                        cells.add(cell)
            if mile >= track.total_miles:
                break
            mile = min(track.total_miles, mile + sample_every)
    return cells


def corridor_cells(tracks: list[RouteTrack]) -> tuple[float, list[Cell]]:
    half_width = corridor_half_width(tracks)
    longest = max(t.total_miles for t in tracks)
    mean_lat = sum(t.coords[len(t.coords) // 2][0] for t in tracks) / len(tracks)
    # Rough corridor area (routes overlap, hence the 1.5 rather than len(tracks)).
    area = longest * 1.5 * 2 * half_width + math.pi * half_width**2
    cell_area_per_deg2 = MILES_PER_DEG_LAT**2 * math.cos(math.radians(mean_lat))
    ideal_step = math.sqrt(area / TARGET_CELLS / cell_area_per_deg2)

    candidates = [s for s in GRID_STEPS_DEG if s >= ideal_step] or [GRID_STEPS_DEG[-1]]
    for step in candidates:
        cells = _cells_for_step(tracks, step, half_width)
        if len(cells) <= MAX_CELLS or step == candidates[-1]:
            return step, sorted(cells)
    raise AssertionError("unreachable")


def _r(value: float | None, digits: int) -> float | None:
    return None if value is None else round(value, digits)


def build_heatmap(
    paths: list[list[LatLon]], departure: datetime, load_lb: float, weather: WeatherService | None = None, supplied_weather: dict | None = None
) -> dict:
    weather = weather or WeatherService()
    tracks = [RouteTrack(p, [0.0] * len(p)) for p in paths if len(p) >= 2]
    if not tracks:
        raise ValueError("At least one route path is required")

    step, cells = corridor_cells(tracks)
    first_hour = departure.replace(minute=0, second=0, microsecond=0)
    last_hour = first_hour + timedelta(hours=HEATMAP_HOURS)
    series = weather.series_for(cells, first_hour, last_hour, supplied=supplied_weather)

    wind, rain, snow, risk = [], [], [], []
    for cell in cells:
        samples = series[cell].hourly_from(first_hour, HEATMAP_HOURS)
        wind.append([_r(s and s.wind_mph, 1) for s in samples])
        rain.append([_r(s and s.rain_in_hr, 3) for s in samples])
        snow.append([_r(s and s.snow_in_hr, 2) for s in samples])
        risk.append([_r(risk_index(s.wind_mph, s.rain_in_hr, s.snow_in_hr, load_lb), 2) if s else None for s in samples])

    return {
        "start": first_hour.isoformat(),
        "hours": HEATMAP_HOURS,
        "grid_step_deg": step,
        "cells": [[lat, lon] for lat, lon in cells],
        "wind": wind,
        "rain": rain,
        "snow": snow,
        "risk": risk,
    }
