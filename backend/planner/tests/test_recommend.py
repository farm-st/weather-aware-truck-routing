from planner.services.recommend import RiskSummary, explain, sort_key
from planner.services.risk import RiskLevel


def summary(no_travel=0.0, severe=0.0, high=0.0, moderate=0.0, low=100.0, average=None):
    miles = {"low": low, "moderate": moderate, "high": high, "severe": severe, "no_travel": no_travel, "unknown": 0.0}
    known = sum(miles.values())
    if average is None:
        average = (moderate + 2 * high + 3 * severe + 4 * no_travel) / known
    return RiskSummary(miles=miles, average=average, worst=RiskLevel.LOW)


def best_of(candidates: dict[str, tuple[RiskSummary, float]]) -> str:
    return min(candidates, key=lambda k: sort_key(*candidates[k]))


def test_fewest_severe_miles_beats_everything_below_it():
    routes = {
        "A": (summary(severe=10, low=90), 3600),  # fast but severe
        "B": (summary(high=80, low=20), 9000),  # slow, lots of high, no severe
    }
    assert best_of(routes) == "B"


def test_no_travel_is_worse_than_any_severe():
    routes = {"A": (summary(no_travel=5, low=95), 3600), "B": (summary(severe=60, low=40), 3600)}
    assert best_of(routes) == "B"


def test_high_miles_break_severe_ties():
    routes = {"A": (summary(high=30, low=70), 3600), "B": (summary(high=10, low=90), 7200)}
    assert best_of(routes) == "B"


def test_average_risk_breaks_high_ties():
    routes = {"A": (summary(moderate=50, low=50), 3600), "B": (summary(moderate=10, low=90), 7200)}
    assert best_of(routes) == "B"


def test_travel_time_is_the_final_tiebreaker():
    routes = {"A": (summary(), 7200), "B": (summary(), 3600)}
    assert best_of(routes) == "B"


def test_floating_point_noise_does_not_override_travel_time():
    routes = {"A": (summary(average=0.1000001), 3600), "B": (summary(average=0.1), 7200)}
    assert best_of(routes) == "A"


def test_explanation_names_the_deciding_criterion():
    best = (summary(high=10, low=90), 7200)
    other = (summary(high=30, low=70), 3600)
    assert explain("B", best, "A", other) == "Beats Route A on High miles: 10 mi vs 30 mi."
