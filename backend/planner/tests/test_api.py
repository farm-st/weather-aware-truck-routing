"""API tests with routing and weather providers stubbed out (no network)."""

from datetime import UTC, datetime, timedelta

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from planner.services import planner as planner_module
from planner.services.geo import RouteTrack, destination_point
from planner.services.routing import RouteOption
from planner.services.weather import FIELDS, OpenMeteoClient

ORIGIN = (35.0, -100.0)


def fake_route(bearing: float, miles: float, hours: float, name: str) -> RouteOption:
    coords = [destination_point(ORIGIN, bearing, miles * i / 50) for i in range(51)]
    seconds = [hours * 3600 * i / 50 for i in range(51)]
    return RouteOption(RouteTrack(coords, seconds), hours * 3600, name, "osrm")


@pytest.fixture
def stub_providers(monkeypatch):
    """Route A is fastest but windy at 40 mph; routes B/C are calm."""
    cache.clear()
    routes = [fake_route(0, 200, 4, "I 1"), fake_route(10, 220, 4.5, "I 2"), fake_route(-10, 240, 5, "I 3")]
    monkeypatch.setattr(planner_module, "plan_route_options", lambda o, d: routes)

    def fake_fetch(self, cells, start, end):
        hours = ((end - start).days + 1) * 24
        out = {}
        for lat, lon in cells:
            values = {name: [0.0] * hours for name in FIELDS}
            windy = abs(lon - ORIGIN[1]) < 0.05 and lat > ORIGIN[0] + 0.5  # due-north corridor only
            values["wind"] = [40.0 if windy else 8.0] * hours
            out[(lat, lon)] = values
        return out

    monkeypatch.setattr(OpenMeteoClient, "fetch", fake_fetch)
    return routes


def plan_body(**overrides):
    body = {
        "origin": {"lat": ORIGIN[0], "lon": ORIGIN[1], "label": "Origin"},
        "destination": {"lat": 37.9, "lon": -100.0, "label": "Destination"},
        "departure": (datetime.now(UTC) + timedelta(hours=1)).isoformat(),
        "load_weight_lb": 45_000,
        "interval_miles": 25,
    }
    body.update(overrides)
    return body


@pytest.mark.parametrize(
    "overrides, field",
    [
        ({"interval_miles": 15}, "interval_miles"),
        ({"load_weight_lb": -1}, "load_weight_lb"),
        ({"departure": (datetime.now(UTC) - timedelta(days=1)).isoformat()}, "departure"),
        ({"departure": (datetime.now(UTC) + timedelta(days=9)).isoformat()}, "departure"),
    ],
)
def test_plan_rejects_invalid_input(overrides, field):
    response = APIClient().post("/api/plan", plan_body(**overrides), format="json")
    assert response.status_code == 400
    assert field in response.json()


def test_plan_rejects_identical_endpoints():
    body = plan_body(destination={"lat": ORIGIN[0], "lon": ORIGIN[1]})
    assert APIClient().post("/api/plan", body, format="json").status_code == 400


def test_plan_recommends_the_calm_route_for_a_heavy_load(stub_providers):
    response = APIClient().post("/api/plan", plan_body(), format="json")
    assert response.status_code == 200
    data = response.json()

    routes = {r["id"]: r for r in data["routes"]}
    assert set(routes) == {"A", "B", "C"}
    # 40 mph + 45,000 lb escalates High -> Severe on Route A.
    assert routes["A"]["risk"]["miles"]["severe"] > 0
    assert data["recommendation"]["route_id"] == "B"
    assert "Beats Route A on Severe miles" in " ".join(data["recommendation"]["reasons"])
    assert routes["B"]["rank"] == 1 and routes["A"]["rank"] == 3

    cp = routes["A"]["checkpoints"][-1]
    assert cp["risk"]["level_key"] == "severe"
    assert set(cp["weather"]) >= {"wind_mph", "rain_in_hr", "snow_in_hr"}
    assert sum(seg["end_mile"] - seg["start_mile"] for seg in routes["A"]["risk_segments"]) == pytest.approx(routes["A"]["distance_miles"], abs=0.5)


def test_light_load_is_only_high_risk(stub_providers):
    data = APIClient().post("/api/plan", plan_body(load_weight_lb=20_000), format="json").json()
    route_a = next(r for r in data["routes"] if r["id"] == "A")
    assert route_a["risk"]["miles"]["severe"] == 0
    assert route_a["risk"]["miles"]["high"] > 0


def test_heatmap_returns_hourly_grid(stub_providers):
    paths = [[[lon, lat] for lat, lon in r.track.coords] for r in stub_providers]
    body = {"paths": paths, "departure": (datetime.now(UTC) + timedelta(hours=1)).isoformat(), "load_weight_lb": 45_000}
    response = APIClient().post("/api/heatmap", body, format="json")
    assert response.status_code == 200
    data = response.json()
    assert data["hours"] == 49
    assert len(data["cells"]) > 20
    assert all(len(row) == 49 for row in data["risk"])
    assert max(max(row) for row in data["risk"]) >= 3  # windy corridor + heavy load


def test_plan_falls_back_to_client_supplied_weather(monkeypatch, stub_providers):
    from planner.services.http import RateLimitedError

    def rate_limited(self, cells, start, end):
        raise RateLimitedError("api.open-meteo.com rate limit reached")

    monkeypatch.setattr(OpenMeteoClient, "fetch", rate_limited)
    client = APIClient()

    first = client.post("/api/plan", plan_body(), format="json")
    assert first.status_code == 409
    req = first.json()["weather_request"]
    hours = (datetime.fromisoformat(req["end_date"]) - datetime.fromisoformat(req["start_date"])).days * 24 + 24
    weather = {
        "start_date": req["start_date"],
        "end_date": req["end_date"],
        "cells": {f"{lat:.4f},{lon:.4f}": {name: [8.0 if name == "wind" else 0.0] * hours for name in FIELDS} for lat, lon in req["cells"]},
    }

    second = client.post("/api/plan", plan_body(weather=weather), format="json")
    assert second.status_code == 200
    assert {r["id"] for r in second.json()["routes"]} == {"A", "B", "C"}
