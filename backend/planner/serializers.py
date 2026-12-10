from datetime import UTC, datetime, timedelta

from rest_framework import serializers

from .services.checkpoints import ALLOWED_INTERVALS_MI
from .services.geo import haversine_mi

MAX_DEPARTURE_AHEAD = timedelta(days=5)  # keeps the 48 h heatmap inside the forecast horizon
MAX_DEPARTURE_BEHIND = timedelta(hours=3)
MAX_LOAD_LB = 120_000


def validate_departure_window(value: datetime) -> datetime:
    value = value.astimezone(UTC)
    now = datetime.now(UTC)
    if value < now - MAX_DEPARTURE_BEHIND:
        raise serializers.ValidationError("Departure cannot be in the past.")
    if value > now + MAX_DEPARTURE_AHEAD:
        raise serializers.ValidationError("Departure must be within the next 5 days (forecast horizon).")
    return value


class PlaceSerializer(serializers.Serializer):
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lon = serializers.FloatField(min_value=-180, max_value=180)
    label = serializers.CharField(required=False, allow_blank=True, max_length=300, default="")


class PlanRequestSerializer(serializers.Serializer):
    origin = PlaceSerializer()
    destination = PlaceSerializer()
    departure = serializers.DateTimeField()
    load_weight_lb = serializers.FloatField(min_value=0, max_value=MAX_LOAD_LB)
    interval_miles = serializers.ChoiceField(choices=ALLOWED_INTERVALS_MI, default=25)
    weather = serializers.JSONField(required=False, help_text="Client-fetched forecasts (see WeatherUnavailable).")

    def validate_departure(self, value: datetime) -> datetime:
        return validate_departure_window(value)

    def validate(self, attrs):
        o, d = attrs["origin"], attrs["destination"]
        if haversine_mi((o["lat"], o["lon"]), (d["lat"], d["lon"])) < 1:
            raise serializers.ValidationError("Origin and destination must be at least 1 mile apart.")
        return attrs


class HeatmapRequestSerializer(serializers.Serializer):
    paths = serializers.ListField(
        child=serializers.ListField(child=serializers.ListField(child=serializers.FloatField(), min_length=2, max_length=2), min_length=2, max_length=5000),
        min_length=1,
        max_length=5,
        help_text="Route polylines as [[lon, lat], ...] (GeoJSON order).",
    )
    departure = serializers.DateTimeField()
    load_weight_lb = serializers.FloatField(min_value=0, max_value=MAX_LOAD_LB)
    weather = serializers.JSONField(required=False, help_text="Client-fetched forecasts (see WeatherUnavailable).")

    def validate_departure(self, value: datetime) -> datetime:
        return validate_departure_window(value)
