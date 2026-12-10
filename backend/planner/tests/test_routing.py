"""Route-option generation with a fake OSRM client (no network)."""

from planner.services.geo import RouteTrack, destination_point, haversine_mi
from planner.services.routing import RouteOption, has_spur, overlap_ratio, plan_route_options

ORIGIN = (35.0, -100.0)
DESTINATION = destination_point(ORIGIN, 90, 300)  # 300 mi due east


def polyline(points, step_mi=2.0):
    """Densify a list of corner points into a polyline."""
    coords = [points[0]]
    for a, b in zip(points, points[1:]):
        n = max(1, int(haversine_mi(a, b) / step_mi))
        coords += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]
    return coords


def option(points, mph=55.0, source="osrm", via_miles=()):
    coords = polyline(points)
    track = RouteTrack(coords, [0.0] * len(coords))
    track = RouteTrack(coords, [m / mph * 3600 for m in track.miles])
    return RouteOption(track, track.total_seconds, "test", source, tuple(via_miles))


class FakeOsrm:
    """Returns only the direct route natively; via requests bend through the via point."""

    def __init__(self, native):
        self.native = native
        self.via_calls = 0

    def routes(self, waypoints, alternatives=0):
        if len(waypoints) == 2:
            return list(self.native)
        self.via_calls += 1
        o, v, d = waypoints
        return [option([o, v, d], source="via", via_miles=(haversine_mi(o, v),))]


def test_detours_fill_up_to_three_distinct_routes():
    client = FakeOsrm([option([ORIGIN, DESTINATION])])
    routes = plan_route_options(ORIGIN, DESTINATION, count=3, client=client)
    assert len(routes) == 3
    assert routes[0].source == "osrm"  # fastest first
    assert {r.source for r in routes[1:]} == {"via"}
    for i, a in enumerate(routes):
        for b in routes[i + 1 :]:
            assert overlap_ratio(b.track, a.track) < 0.8


def test_native_alternatives_need_no_detours():
    north = destination_point(destination_point(ORIGIN, 90, 150), 0, 60)
    south = destination_point(destination_point(ORIGIN, 90, 150), 180, 60)
    native = [option([ORIGIN, DESTINATION]), option([ORIGIN, north, DESTINATION]), option([ORIGIN, south, DESTINATION])]
    client = FakeOsrm(native)
    routes = plan_route_options(ORIGIN, DESTINATION, count=3, client=client)
    assert len(routes) == 3 and client.via_calls == 0


def test_near_duplicate_alternative_is_rejected():
    midpoint = ((ORIGIN[0] + DESTINATION[0]) / 2, (ORIGIN[1] + DESTINATION[1]) / 2)  # on the (linear) main line
    nudged = destination_point(midpoint, 0, 0.3)  # 0.3 mi off it
    client = FakeOsrm([option([ORIGIN, DESTINATION]), option([ORIGIN, nudged, DESTINATION])])
    routes = plan_route_options(ORIGIN, DESTINATION, count=3, client=client)
    assert sum(r.source == "osrm" for r in routes) == 1  # the near-copy was dropped
    assert len(routes) == 3


def test_overlap_ratio_bounds():
    straight = option([ORIGIN, DESTINATION]).track
    assert overlap_ratio(straight, straight) == 1.0
    far = option([destination_point(ORIGIN, 0, 100), destination_point(DESTINATION, 0, 100)]).track
    assert overlap_ratio(far, straight) == 0.0


def test_out_and_back_spur_is_detected():
    mid = destination_point(ORIGIN, 90, 150)
    spur_tip = destination_point(mid, 0, 10)
    spur = option([ORIGIN, mid, spur_tip, mid, DESTINATION], via_miles=(160.0,))
    clean = option([ORIGIN, spur_tip, DESTINATION], via_miles=(haversine_mi(ORIGIN, spur_tip),))
    assert has_spur(spur)
    assert not has_spur(clean)
