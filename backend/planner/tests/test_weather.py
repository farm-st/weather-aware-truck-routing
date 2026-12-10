from datetime import UTC, datetime, timedelta

import pytest
from django.core.cache import cache

from planner.services.http import RateLimitedError
from planner.services.weather import FIELDS, HourlySeries, WeatherService, WeatherUnavailable, cell_key, snap

START = datetime(2026, 1, 1, tzinfo=UTC)


def series(**overrides) -> HourlySeries:
    values = {name: [0.0] * 48 for name in FIELDS}
    values.update(overrides)
    return HourlySeries(START, values)


def test_snap_to_grid():
    assert snap((32.7767, -96.797), 0.1) == (32.8, -96.8)
    assert snap((32.7767, -96.797), 0.25) == (32.75, -96.75)


def test_wind_is_interpolated_between_hours():
    s = series(wind=[10.0, 20.0] + [0.0] * 46)
    sample = s.sample_at(START + timedelta(minutes=30))
    assert sample.wind_mph == pytest.approx(15.0)


def test_precipitation_uses_the_hour_bucket_containing_the_eta():
    # Open-Meteo stamps precipitation at the END of the hour it fell in.
    rain = [0.0] * 48
    rain[3] = 0.4  # fell between 02:00 and 03:00
    s = series(rain=rain)
    assert s.sample_at(START + timedelta(hours=2, minutes=10)).rain_in_hr == pytest.approx(0.4)
    assert s.sample_at(START + timedelta(hours=3, minutes=10)).rain_in_hr == 0.0


def test_rain_includes_showers():
    s = series(rain=[0.1] * 48, showers=[0.2] * 48)
    assert s.sample_at(START + timedelta(hours=5)).rain_in_hr == pytest.approx(0.3)


def test_beyond_forecast_horizon_returns_none():
    s = series(wind=[5.0] * 10 + [None] * 38)
    assert s.sample_at(START + timedelta(hours=20)) is None
    assert s.sample_at(START - timedelta(hours=1)) is None


class FakeClient:
    def __init__(self):
        self.calls = []

    def fetch(self, cells, start, end):
        self.calls.append(list(cells))
        hours = ((end - start).days + 1) * 24
        return {c: {name: [float(c[0])] * hours for name in FIELDS} for c in cells}


def test_weather_service_caches_per_cell_and_day():
    cache.clear()
    client = FakeClient()
    service = WeatherService(client)
    start = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    end = start + timedelta(hours=30)

    first = service.series_for([(1.0, 1.0), (2.0, 2.0), (1.0, 1.0)], start, end)
    assert len(client.calls) == 1 and len(client.calls[0]) == 2  # duplicates collapsed
    assert first[(2.0, 2.0)].sample_at(start).wind_mph == 2.0

    service.series_for([(1.0, 1.0), (3.0, 3.0)], start, end)
    assert client.calls[1] == [(3.0, 3.0)]  # only the new cell is fetched


# --- client-supplied forecasts when the provider rate-limits the server -----

class RateLimitedClient:
    def fetch(self, cells, start, end):
        raise RateLimitedError("api.open-meteo.com rate limit reached")


def _window():
    start = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    return start, start + timedelta(hours=10)


def _supplied(cells, first, last, wind=30.0):
    hours = ((last - first).days + 1) * 24
    return {
        "start_date": first.isoformat(),
        "end_date": last.isoformat(),
        "cells": {cell_key(c): {name: [wind if name == "wind" else 0.0] * hours for name in FIELDS} for c in cells},
    }


def test_rate_limit_asks_client_for_missing_cells():
    cache.clear()
    start, end = _window()
    with pytest.raises(WeatherUnavailable) as info:
        WeatherService(RateLimitedClient()).series_for([(1.0, 1.0), (2.0, 2.0)], start, end)
    request = info.value.as_request()
    assert request["cells"] == [[1.0, 1.0], [2.0, 2.0]]
    assert request["units"]["wind_speed_unit"] == "mph"


def test_supplied_forecasts_fill_the_gap_without_touching_the_cache():
    cache.clear()
    start, end = _window()
    cells = [(1.0, 1.0)]
    probe = None
    try:
        WeatherService(RateLimitedClient()).series_for(cells, start, end)
    except WeatherUnavailable as exc:
        probe = exc
    supplied = _supplied(cells, probe.first_day, probe.last_day, wind=30.0)

    series = WeatherService(RateLimitedClient()).series_for(cells, start, end, supplied=supplied)
    assert series[(1.0, 1.0)].sample_at(start).wind_mph == 30.0
    # Not cached: a later request without supplied data must ask again.
    with pytest.raises(WeatherUnavailable):
        WeatherService(RateLimitedClient()).series_for(cells, start, end)


def test_malformed_supplied_forecasts_are_ignored():
    cache.clear()
    start, end = _window()
    first, last = start.date(), end.date()
    bad = _supplied([(1.0, 1.0)], first, last)
    bad["cells"]["1.0000,1.0000"]["wind"] = ["fast"] * len(bad["cells"]["1.0000,1.0000"]["wind"])
    with pytest.raises(WeatherUnavailable):
        WeatherService(RateLimitedClient()).series_for([(1.0, 1.0)], start, end, supplied=bad)
