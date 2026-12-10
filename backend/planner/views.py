import logging

from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.request import Request
from rest_framework.response import Response

from .serializers import HeatmapRequestSerializer, PlanRequestSerializer
from .services.diagnostics import probe_upstreams
from .services.geocoding import search_places
from .services.heatmap import build_heatmap
from .services.http import RateLimitedError, UpstreamError
from .services.planner import TripRequest, plan_trip
from .services.weather import WeatherUnavailable

logger = logging.getLogger(__name__)


def upstream_error(exc: UpstreamError) -> Response:
    logger.warning("Upstream failure: %s", exc)
    if isinstance(exc, RateLimitedError):
        return Response({"detail": f"A data provider is temporarily rate limiting this server ({exc}). Please retry in a minute."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)


def weather_required(exc: WeatherUnavailable) -> Response:
    """409: the client should fetch these forecasts itself and resend them as `weather`."""
    return Response(
        {"code": "weather_required", "detail": "Weather provider rate-limited this server; client-side fetch required.", "weather_request": exc.as_request()},
        status=status.HTTP_409_CONFLICT,
    )


@api_view(["GET"])
def health(request: Request) -> Response:
    """Liveness check; `?deep=1` also probes connectivity to every upstream provider."""
    if request.query_params.get("deep") == "1":
        return Response({"status": "ok", "upstreams": probe_upstreams()})
    return Response({"status": "ok"})


@api_view(["GET"])
def geocode(request: Request) -> Response:
    query = request.query_params.get("q", "").strip()
    if len(query) < 2:
        return Response({"results": []})
    try:
        return Response({"results": search_places(query[:200])})
    except UpstreamError as exc:
        return upstream_error(exc)


@api_view(["POST"])
def plan(request: Request) -> Response:
    serializer = PlanRequestSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    trip = TripRequest(
        origin=(data["origin"]["lat"], data["origin"]["lon"]),
        destination=(data["destination"]["lat"], data["destination"]["lon"]),
        origin_label=data["origin"]["label"],
        destination_label=data["destination"]["label"],
        departure=data["departure"],
        load_lb=data["load_weight_lb"],
        interval_mi=int(data["interval_miles"]),
    )
    try:
        return Response(plan_trip(trip, supplied_weather=data.get("weather")))
    except WeatherUnavailable as exc:
        return weather_required(exc)
    except UpstreamError as exc:
        return upstream_error(exc)


@api_view(["POST"])
def heatmap(request: Request) -> Response:
    serializer = HeatmapRequestSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    paths = [[(lat, lon) for lon, lat in path] for path in data["paths"]]
    try:
        return Response(build_heatmap(paths, data["departure"], data["load_weight_lb"], supplied_weather=data.get("weather")))
    except WeatherUnavailable as exc:
        return weather_required(exc)
    except UpstreamError as exc:
        return upstream_error(exc)
