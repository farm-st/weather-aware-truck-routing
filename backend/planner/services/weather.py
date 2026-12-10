"""Hourly weather forecasts from Open-Meteo, cached per grid cell and UTC day.

Why grid cells: forecast models have ~3–13 km resolution, so points closer
than ~0.1° share the same forecast. Snapping coordinates to a grid lets
overlapping routes (and repeated requests) reuse cached data instead of
re-querying the API for nearly identical points.

Why per UTC day: different departure times need different hour windows;
caching whole days keeps cache keys stable across requests.

Client-supplied forecasts: Open-Meteo's free tier limits requests per IP, and
shared hosting egress IPs often exhaust it. When that happens the service
raises ``WeatherUnavailable`` listing the missing cells; the browser fetches
those forecasts from Open-Meteo itself (its own quota) and resends them with
the request. Supplied data is used for that request only and never written
to the shared cache, so one client cannot poison another's results.
"""

from __future__ import annotations

import logging
import math
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Iterable

from django.conf import settings
from django.core.cache import cache

from .geo import LatLon
from .http import RateLimitedError, UpstreamError, get_json

logger = logging.getLogger(__name__)

Cell = tuple[float, float]

# Open-Meteo hourly variables -> our field names. Units are requested as
# mph / inches / °F, so values map directly onto the risk table.
VARIABLES = {
    "wind_speed_10m": "wind",
    "wind_gusts_10m": "gust",
    "rain": "rain",
    "showers": "showers",
    "snowfall": "snow",  # inches of snow (not water equivalent) per hour
    "temperature_2m": "temp",
    "weather_code": "code",
}
FIELDS = tuple(VARIABLES.values())
MAX_FORECAST_DAYS = 15
BATCH_SIZE = 50
CACHE_VERSION = "wx1"


class WeatherUnavailable(Exception):
    """The provider refused us (rate limit) and the client did not supply these cells."""

    def __init__(self, cells: list[Cell], first_day: date, last_day: date):
        super().__init__(f"Weather unavailable for {len(cells)} cells")
        self.cells = cells
        self.first_day = first_day
        self.last_day = last_day

    def as_request(self) -> dict:
        """What the client must fetch: Open-Meteo parameters plus the cells."""
        return {
            "cells": [[lat, lon] for lat, lon in self.cells],
            "start_date": self.first_day.isoformat(),
            "end_date": self.last_day.isoformat(),
            "hourly": list(VARIABLES),
            "units": {"wind_speed_unit": "mph", "precipitation_unit": "inch", "temperature_unit": "fahrenheit", "timezone": "GMT"},
        }


def cell_key(cell: Cell) -> str:
    return f"{cell[0]:.4f},{cell[1]:.4f}"


def parse_supplied(payload: dict | None, first_day: date, last_day: date) -> dict[Cell, dict[str, list]]:
    """Validate client-supplied forecasts; anything malformed is ignored (and re-requested)."""
    if not payload or payload.get("start_date") != first_day.isoformat() or payload.get("end_date") != last_day.isoformat():
        return {}
    hours = ((last_day - first_day).days + 1) * 24
    out: dict[Cell, dict[str, list]] = {}
    for key, values in (payload.get("cells") or {}).items():
        try:
            lat, lon = (float(x) for x in key.split(","))
            series = {name: values[name] for name in FIELDS}
        except (ValueError, KeyError, TypeError, AttributeError):
            continue
        if all(isinstance(v, list) and len(v) == hours and all(x is None or isinstance(x, (int, float)) for x in v) for v in series.values()):
            out[(round(lat, 4), round(lon, 4))] = series
    return out


def snap(point: LatLon, step: float) -> Cell:
    """Snap a coordinate to the centre of a ``step``-degree grid cell."""
    lat, lon = point
    return round(round(lat / step) * step, 4), round(round(lon / step) * step, 4)


def _lerp(a: float | None, b: float | None, t: float) -> float | None:
    if a is None or b is None:
        return b if a is None else a
    return a + (b - a) * t


@dataclass(frozen=True)
class WeatherSample:
    wind_mph: float | None
    gust_mph: float | None
    rain_in_hr: float | None
    snow_in_hr: float | None
    temp_f: float | None
    weather_code: int | None

    def as_dict(self) -> dict:
        def r(value, digits):
            return None if value is None else round(value, digits)

        return {
            "wind_mph": r(self.wind_mph, 1),
            "gust_mph": r(self.gust_mph, 1),
            "rain_in_hr": r(self.rain_in_hr, 3),
            "snow_in_hr": r(self.snow_in_hr, 3),
            "temp_f": r(self.temp_f, 1),
            "weather_code": self.weather_code,
        }


@dataclass
class HourlySeries:
    """Hourly values for one grid cell; index ``i`` is ``start + i hours`` (UTC)."""

    start: datetime
    values: dict[str, list[float | None]]

    def __len__(self) -> int:
        return len(self.values["wind"])

    def _get(self, name: str, i: int) -> float | None:
        arr = self.values[name]
        return arr[i] if 0 <= i < len(arr) else None

    def rain_at(self, i: int) -> float | None:
        rain, showers = self._get("rain", i), self._get("showers", i)
        if rain is None and showers is None:
            return None
        return (rain or 0.0) + (showers or 0.0)

    def sample_at(self, when: datetime) -> WeatherSample | None:
        """Weather at an arbitrary instant.

        Instantaneous fields (wind, gusts, temperature) are linearly
        interpolated between the surrounding hours. Open-Meteo reports rain
        and snowfall as the total over the *preceding* hour, so the hourly
        bucket that contains ``when`` is the one stamped at ``ceil(when)``.
        """
        h = (when - self.start).total_seconds() / 3600
        lo, hi = math.floor(h), math.ceil(h)
        if lo < 0 or hi >= len(self):
            return None
        t = h - lo
        wind = _lerp(self._get("wind", lo), self._get("wind", hi), t)
        if wind is None:
            return None  # beyond the forecast horizon
        code = self._get("code", hi)
        return WeatherSample(
            wind_mph=wind,
            gust_mph=_lerp(self._get("gust", lo), self._get("gust", hi), t),
            rain_in_hr=self.rain_at(hi),
            snow_in_hr=self._get("snow", hi),
            temp_f=_lerp(self._get("temp", lo), self._get("temp", hi), t),
            weather_code=None if code is None else int(code),
        )

    def hourly_from(self, first_hour: datetime, hours: int) -> list[WeatherSample | None]:
        """Samples at each whole hour ``first_hour + k`` for k in [0, hours)."""
        return [self.sample_at(first_hour + timedelta(hours=k)) for k in range(hours)]


class OpenMeteoClient:
    def __init__(self, url: str | None = None, api_key: str | None = None):
        cfg = settings.WEATHER
        self.url = url or cfg["OPEN_METEO_URL"]
        self.api_key = api_key if api_key is not None else cfg["OPEN_METEO_API_KEY"]

    def _fetch_batch(self, cells: list[Cell], start: date, end: date) -> list[dict[str, list]]:
        params = {
            "latitude": ",".join(f"{c[0]:.4f}" for c in cells),
            "longitude": ",".join(f"{c[1]:.4f}" for c in cells),
            "hourly": ",".join(VARIABLES),
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "temperature_unit": "fahrenheit",
            "timezone": "GMT",
            "start_date": start.isoformat(),
            "end_date": end.isoformat(),
        }
        if self.api_key:
            params["apikey"] = self.api_key
        payload = get_json(self.url, params)
        items = payload if isinstance(payload, list) else [payload]
        if len(items) != len(cells):
            raise UpstreamError("Open-Meteo returned an unexpected number of locations")
        return [{VARIABLES[k]: item["hourly"][k] for k in VARIABLES} for item in items]

    def fetch(self, cells: list[Cell], start: date, end: date) -> dict[Cell, dict[str, list]]:
        batches = [cells[i : i + BATCH_SIZE] for i in range(0, len(cells), BATCH_SIZE)]
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda b: self._fetch_batch(b, start, end), batches))
        out: dict[Cell, dict[str, list]] = {}
        for batch, rows in zip(batches, results):
            out.update(zip(batch, rows))
        return out


class WeatherService:
    def __init__(self, client: OpenMeteoClient | None = None):
        self.client = client or OpenMeteoClient()
        self.ttl = settings.WEATHER["CACHE_SECONDS"]

    @staticmethod
    def _key(cell: Cell, day: date) -> str:
        return f"{CACHE_VERSION}:{cell[0]:.4f}:{cell[1]:.4f}:{day.isoformat()}"

    def series_for(self, cells: Iterable[Cell], start: datetime, end: datetime, supplied: dict | None = None) -> dict[Cell, HourlySeries]:
        """Hourly series covering [start, end] (UTC) for every cell.

        Raises ``WeatherUnavailable`` when the provider rate-limits us and
        ``supplied`` (client-fetched forecasts) does not cover the gap.
        """
        cells = list(dict.fromkeys(cells))
        if not cells:
            return {}
        today = datetime.now(UTC).date()
        first_day = start.astimezone(UTC).date()
        last_day = min(end.astimezone(UTC).date(), today + timedelta(days=MAX_FORECAST_DAYS))
        last_day = max(last_day, first_day)
        days = [first_day + timedelta(days=d) for d in range((last_day - first_day).days + 1)]

        keys = {(cell, day): self._key(cell, day) for cell in cells for day in days}
        cached = cache.get_many(list(keys.values()))
        missing = [cell for cell in cells if any(keys[(cell, day)] not in cached for day in days)]

        if missing:
            from_client = parse_supplied(supplied, days[0], days[-1])
            for cell in [c for c in missing if c in from_client]:
                for d_idx, day in enumerate(days):
                    cached[keys[(cell, day)]] = {n: from_client[cell][n][d_idx * 24 : (d_idx + 1) * 24] for n in FIELDS}
            missing = [c for c in missing if c not in from_client]

        if missing:
            logger.info("Fetching weather for %d of %d cells (%s -> %s)", len(missing), len(cells), days[0], days[-1])
            try:
                fetched = self.client.fetch(missing, days[0], days[-1])
            except RateLimitedError as exc:
                logger.warning("Weather provider rate limited (%s); asking client for %d cells", exc, len(missing))
                raise WeatherUnavailable(missing, days[0], days[-1]) from exc
            to_store = {}
            for cell, values in fetched.items():
                for d_idx, day in enumerate(days):
                    chunk = {name: values[name][d_idx * 24 : (d_idx + 1) * 24] for name in FIELDS}
                    to_store[keys[(cell, day)]] = chunk
            cache.set_many(to_store, timeout=self.ttl)
            cached.update(to_store)

        series_start = datetime(first_day.year, first_day.month, first_day.day, tzinfo=UTC)
        result: dict[Cell, HourlySeries] = {}
        for cell in cells:
            values: dict[str, list] = {name: [] for name in FIELDS}
            for day in days:
                chunk = cached[keys[(cell, day)]]
                for name in FIELDS:
                    values[name].extend(chunk[name])
            result[cell] = HourlySeries(series_start, values)
        return result
