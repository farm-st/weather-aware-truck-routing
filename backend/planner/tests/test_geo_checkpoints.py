from datetime import UTC, datetime, timedelta

import pytest

from planner.services.checkpoints import build_checkpoints, checkpoint_miles
from planner.services.geo import RouteTrack, destination_point, haversine_mi, simplify_indices

DALLAS = (32.7767, -96.7970)
DENVER = (39.7392, -104.9903)


def straight_track(miles: float, mph: float = 50.0) -> RouteTrack:
    """A due-north route of the given length, driven at constant speed."""
    start = (35.0, -100.0)
    coords = [destination_point(start, 0, miles * i / 100) for i in range(101)]
    track = RouteTrack(coords, [0.0] * len(coords))
    return RouteTrack(coords, [m / mph * 3600 for m in track.miles])


def test_haversine_known_distance():
    assert haversine_mi(DALLAS, DENVER) == pytest.approx(663, rel=0.01)


def test_track_interpolates_position_and_time():
    track = straight_track(100, mph=50)
    assert track.total_miles == pytest.approx(100, rel=1e-3)
    assert track.seconds_at_mile(50) == pytest.approx(3600, rel=1e-3)
    assert haversine_mi(track.point_at_mile(25), track.coords[0]) == pytest.approx(25, rel=1e-3)
    assert haversine_mi(track.point_at_seconds(1800), track.coords[0]) == pytest.approx(25, rel=1e-3)


def test_track_clamps_out_of_range_queries():
    track = straight_track(10)
    assert track.point_at_mile(-5) == track.coords[0]
    assert track.point_at_mile(999) == pytest.approx(track.coords[-1])


def test_simplify_keeps_endpoints_and_drops_collinear_points():
    track = straight_track(100)
    idx = simplify_indices(track.coords, tolerance_m=10)
    assert idx[0] == 0 and idx[-1] == len(track.coords) - 1
    assert len(idx) < 10


def test_slice_coords_spans_requested_range():
    track = straight_track(100)
    part = track.slice_coords(20, 30)
    assert haversine_mi(part[0], part[-1]) == pytest.approx(10, rel=1e-3)


@pytest.mark.parametrize("interval", [10, 25, 50])
def test_checkpoint_miles_include_both_ends(interval):
    miles = checkpoint_miles(112.0, interval)
    assert miles[0] == 0 and miles[-1] == 112.0
    assert all(b - a <= interval + 1e-9 for a, b in zip(miles, miles[1:]))


@pytest.mark.parametrize("interval", [10, 25, 50])
def test_owned_miles_sum_to_route_length(interval):
    track = straight_track(137)
    cps = build_checkpoints(track, datetime(2026, 1, 1, tzinfo=UTC), interval)
    assert sum(cp.owned_miles for cp in cps) == pytest.approx(track.total_miles)


def test_checkpoint_eta_uses_truck_travel_time():
    departure = datetime(2026, 1, 1, 8, tzinfo=UTC)
    track = straight_track(100, mph=50)
    cps = build_checkpoints(track, departure, 25)
    assert [round(cp.mile) for cp in cps] == [0, 25, 50, 75, 100]
    assert cps[2].eta == pytest.approx(departure + timedelta(hours=1), abs=timedelta(seconds=5))
