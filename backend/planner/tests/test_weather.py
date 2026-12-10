from datetime import UTC, datetime, timedelta

import pytest
from django.core.cache import cache

from planner.services.weather import FIELDS, HourlySeries, WeatherService, snap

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
