import pytest

from planner.services.risk import RiskLevel, assess, classify, RAIN_BANDS, SNOW_BANDS, WIND_BANDS, risk_index

L, M, H, S, N = RiskLevel


@pytest.mark.parametrize(
    "mph, expected",
    [(0, L), (24.9, L), (25, M), (34.9, M), (35, H), (44.9, H), (45, S), (54.9, S), (55, N), (80, N)],
)
def test_wind_bands(mph, expected):
    assert classify(mph, WIND_BANDS) == expected


@pytest.mark.parametrize(
    "inches, expected",
    [(0, L), (0.099, L), (0.10, M), (0.24, M), (0.25, H), (0.49, H), (0.50, S), (1.00, S), (1.01, N)],
)
def test_rain_bands(inches, expected):
    assert classify(inches, RAIN_BANDS) == expected


@pytest.mark.parametrize(
    "inches, expected",
    [(0, L), (0.49, L), (0.5, M), (0.99, M), (1.0, H), (1.99, H), (2.0, S), (3.0, S), (3.01, N)],
)
def test_snow_bands(inches, expected):
    assert classify(inches, SNOW_BANDS) == expected


@pytest.mark.parametrize(
    "mph, load, expected",
    [
        (55, 0, N),  # >=55 mph is No Travel for any load
        (50, 30_000, S),  # exactly 30,000 lb is not ">30,000"
        (50, 30_001, N),  # 45–54 mph + >30,000 lb
        (40, 40_000, H),
        (40, 40_001, S),  # 35–44 mph + >40,000 lb
        (40, 35_000, H),  # heavy but below the 40k threshold
        (30, 80_000, M),  # load rules don't touch moderate wind
    ],
)
def test_load_rules(mph, load, expected):
    assert assess(mph, 0, 0, load).level == expected


def test_worst_condition_wins_and_drivers_explain_it():
    result = assess(wind_mph=20, rain_in_hr=0.3, snow_in_hr=1.5, load_lb=10_000)
    assert result.level == H
    assert result.drivers == ("Rain 0.30 in/hr", "Snow 1.50 in/hr")


def test_load_rule_driver_is_reported():
    result = assess(wind_mph=48, rain_in_hr=0, snow_in_hr=0, load_lb=35_000)
    assert result.level == N
    assert "load >30,000 lb" in result.drivers[0]


def test_low_risk_has_no_drivers():
    assert assess(5, 0, 0, 40_000).drivers == ()


def test_missing_values_are_treated_as_calm():
    assert assess(None, None, None, 0).level == L


@pytest.mark.parametrize(
    "wind, rain, snow, load",
    [(10, 0, 0, 0), (27, 0, 0, 0), (38, 0.05, 0, 0), (38, 0, 0, 45_000), (47, 0, 0, 35_000), (5, 0.3, 0, 0), (5, 0, 2.5, 0), (60, 0, 0, 0)],
)
def test_risk_index_floor_matches_discrete_level(wind, rain, snow, load):
    assert int(risk_index(wind, rain, snow, load)) == assess(wind, rain, snow, load).level
