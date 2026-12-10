"""Trip planning orchestration: routes → checkpoints → weather → risk → ranking."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from .checkpoints import Checkpoint, apply_weather, build_checkpoints
from .geo import LatLon, RouteTrack
from .recommend import RiskSummary, explain, sort_key, summarize
from .risk import RiskLevel
from .routing import RouteOption, plan_route_options
from .weather import WeatherService

ROUTE_IDS = "ABCDEFGH"
DISPLAY_TOLERANCE_M = 30.0


@dataclass(frozen=True)
class TripRequest:
    origin: LatLon
    destination: LatLon
    departure: datetime
    load_lb: float
    interval_mi: int
    origin_label: str = ""
    destination_label: str = ""


@dataclass
class EvaluatedRoute:
    id: str
    option: RouteOption
    checkpoints: list[Checkpoint]
    summary: RiskSummary

    @property
    def key(self) -> tuple:
        return sort_key(self.summary, self.option.duration_s)


def risk_segments(track: RouteTrack, checkpoints: list[Checkpoint]) -> list[dict]:
    """Merge consecutive checkpoints with equal risk into coloured line segments."""
    segments: list[dict] = []
    start = 0.0
    for i, cp in enumerate(checkpoints):
        end = track.total_miles if i == len(checkpoints) - 1 else (cp.mile + checkpoints[i + 1].mile) / 2
        level = None if cp.risk is None else int(cp.risk.level)
        if segments and segments[-1]["level"] == level:
            segments[-1]["end_mile"] = end
        else:
            segments.append({"level": level, "start_mile": start, "end_mile": end})
        start = end
    for seg in segments:
        seg["coordinates"] = [[round(lon, 5), round(lat, 5)] for lat, lon in track.slice_coords(seg["start_mile"], seg["end_mile"])]
        seg["start_mile"], seg["end_mile"] = round(seg["start_mile"], 1), round(seg["end_mile"], 1)
    return segments


def _route_payload(route: EvaluatedRoute, rank: int, departure: datetime) -> dict:
    display = route.option.track.simplified(DISPLAY_TOLERANCE_M)
    return {
        "id": route.id,
        "rank": rank,
        "summary": route.option.summary or f"Route {route.id}",
        "source": route.option.source,
        "distance_miles": round(route.option.distance_mi, 1),
        "duration_seconds": round(route.option.duration_s),
        "arrival": (departure + timedelta(seconds=route.option.duration_s)).isoformat(),
        "risk": route.summary.as_dict(),
        "geometry": [[round(lon, 5), round(lat, 5)] for lat, lon in display.coords],
        "vertex_seconds": [round(s) for s in display.seconds],
        "risk_segments": risk_segments(display, route.checkpoints),
        "checkpoints": [cp.as_dict() for cp in route.checkpoints],
    }


def _recommendation(ranked: list[EvaluatedRoute]) -> dict:
    best = ranked[0]
    reasons = [explain(best.id, (best.summary, best.option.duration_s), o.id, (o.summary, o.option.duration_s)) for o in ranked[1:]]
    fastest = min(ranked, key=lambda r: r.option.duration_s)
    if fastest is not best:
        extra_min = round((best.option.duration_s - fastest.option.duration_s) / 60)
        reasons.append(f"Takes {extra_min} min longer than the fastest option (Route {fastest.id}) to avoid weather risk.")
    worst = best.summary.worst
    headline = f"Route {best.id} is the recommended route"
    if worst is not None:
        headline += f" (worst conditions: {worst.label})"
    return {"route_id": best.id, "headline": headline, "reasons": reasons}


def _warnings(ranked: list[EvaluatedRoute]) -> list[str]:
    warnings = []
    if all(r.summary.miles["no_travel"] > 0 for r in ranked):
        warnings.append("Every route crosses No Travel conditions at the planned ETA. Consider delaying departure.")
    elif ranked[0].summary.worst is not None and ranked[0].summary.worst >= RiskLevel.SEVERE:
        warnings.append("Even the recommended route has Severe conditions. Drive with extra caution.")
    unknown = max(r.summary.miles["unknown"] for r in ranked)
    if unknown > 0:
        warnings.append(f"Forecast does not cover the whole trip; up to {unknown:,.0f} mi could not be assessed.")
    return warnings


def plan_trip(req: TripRequest, weather: WeatherService | None = None, supplied_weather: dict | None = None) -> dict:
    weather = weather or WeatherService()
    options = plan_route_options(req.origin, req.destination)

    sampled = [(rid, opt, build_checkpoints(opt.track, req.departure, req.interval_mi)) for rid, opt in zip(ROUTE_IDS, options)]

    # One batched weather lookup for every checkpoint of every route.
    longest_s = max(opt.duration_s for opt in options)
    cells = [cp.cell for _, _, cps in sampled for cp in cps]
    series = weather.series_for(
        cells, req.departure - timedelta(hours=1), req.departure + timedelta(seconds=longest_s, hours=2), supplied=supplied_weather
    )

    routes = []
    for rid, option, cps in sampled:
        apply_weather(cps, series, req.load_lb)
        routes.append(EvaluatedRoute(rid, option, cps, summarize(cps)))

    ranked = sorted(routes, key=lambda r: r.key)
    rank_of = {r.id: i + 1 for i, r in enumerate(ranked)}
    return {
        "request": {
            "origin": {"lat": req.origin[0], "lon": req.origin[1], "label": req.origin_label},
            "destination": {"lat": req.destination[0], "lon": req.destination[1], "label": req.destination_label},
            "departure": req.departure.isoformat(),
            "load_weight_lb": req.load_lb,
            "interval_miles": req.interval_mi,
        },
        "recommendation": _recommendation(ranked),
        "warnings": _warnings(ranked),
        "routes": [_route_payload(r, rank_of[r.id], req.departure) for r in routes],
    }
