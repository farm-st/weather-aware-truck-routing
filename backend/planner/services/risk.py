"""Weather risk classification for a single checkpoint.

Implements the assessment's risk table and load rules verbatim:

=========  =========  ==========  ==========  ==========  =========
Condition  Low        Moderate    High        Severe      No Travel
=========  =========  ==========  ==========  ==========  =========
Wind       <25 mph    25–34       35–44       45–54       ≥55 mph
Rain       <0.10 in/h 0.10–0.25   0.25–0.50   0.50–1.00   >1.00
Snow       <0.5 in/h  0.5–1.0     1.0–2.0     2.0–3.0     >3.0
=========  =========  ==========  ==========  ==========  =========

Load rules:
  * ≥55 mph               → No Travel for any load
  * 45–54 mph + >30,000 lb → No Travel
  * 35–44 mph + >40,000 lb → Severe

Boundary convention: shared edges (e.g. rain 0.25) belong to the *higher*
band, because the table's lower bounds are written inclusively ("25–34",
"≥55"). The only exception is the No Travel column for rain and snow,
which the table writes as strictly greater (">1.00", ">3.0"), so exactly
1.00 in/h rain or 3.0 in/h snow is still Severe.

A checkpoint's level is the worst level over all conditions.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum


class RiskLevel(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def key(self) -> str:
        return self.name.lower()

    @property
    def label(self) -> str:
        return self.name.replace("_", " ").title()


@dataclass(frozen=True)
class Band:
    """Lower edge of a risk band. ``inclusive`` means value == threshold enters the band."""

    threshold: float
    level: RiskLevel
    inclusive: bool = True

    def contains(self, value: float) -> bool:
        return value >= self.threshold if self.inclusive else value > self.threshold


# Ordered from most to least severe so the first match wins.
WIND_BANDS = (
    Band(55, RiskLevel.NO_TRAVEL),
    Band(45, RiskLevel.SEVERE),
    Band(35, RiskLevel.HIGH),
    Band(25, RiskLevel.MODERATE),
)
RAIN_BANDS = (
    Band(1.00, RiskLevel.NO_TRAVEL, inclusive=False),
    Band(0.50, RiskLevel.SEVERE),
    Band(0.25, RiskLevel.HIGH),
    Band(0.10, RiskLevel.MODERATE),
)
SNOW_BANDS = (
    Band(3.0, RiskLevel.NO_TRAVEL, inclusive=False),
    Band(2.0, RiskLevel.SEVERE),
    Band(1.0, RiskLevel.HIGH),
    Band(0.5, RiskLevel.MODERATE),
)

HEAVY_LOAD_NO_TRAVEL_LB = 30_000  # with Severe-band wind (45–54 mph)
HEAVY_LOAD_SEVERE_LB = 40_000  # with High-band wind (35–44 mph)


def classify(value: float | None, bands: tuple[Band, ...]) -> RiskLevel:
    if value is None:
        return RiskLevel.LOW
    for band in bands:
        if band.contains(value):
            return band.level
    return RiskLevel.LOW


@dataclass(frozen=True)
class RiskAssessment:
    level: RiskLevel
    wind_level: RiskLevel
    rain_level: RiskLevel
    snow_level: RiskLevel
    drivers: tuple[str, ...]  # human-readable reasons for the final level

    def as_dict(self) -> dict:
        return {
            "level": int(self.level),
            "level_key": self.level.key,
            "level_label": self.level.label,
            "drivers": list(self.drivers),
        }


def wind_level_for_load(wind_mph: float | None, load_lb: float) -> tuple[RiskLevel, str | None]:
    """Wind level after load rules, plus a note when a load rule escalated it."""
    base = classify(wind_mph, WIND_BANDS)
    if base == RiskLevel.SEVERE and load_lb > HEAVY_LOAD_NO_TRAVEL_LB:
        return RiskLevel.NO_TRAVEL, f"45–54 mph wind with load >{HEAVY_LOAD_NO_TRAVEL_LB:,} lb"
    if base == RiskLevel.HIGH and load_lb > HEAVY_LOAD_SEVERE_LB:
        return RiskLevel.SEVERE, f"35–44 mph wind with load >{HEAVY_LOAD_SEVERE_LB:,} lb"
    return base, None


def assess(wind_mph: float | None, rain_in_hr: float | None, snow_in_hr: float | None, load_lb: float) -> RiskAssessment:
    wind_level, load_note = wind_level_for_load(wind_mph, load_lb)
    rain_level = classify(rain_in_hr, RAIN_BANDS)
    snow_level = classify(snow_in_hr, SNOW_BANDS)
    level = max(wind_level, rain_level, snow_level)

    drivers: list[str] = []
    if level > RiskLevel.LOW:
        if wind_level == level:
            drivers.append(load_note or f"Wind {wind_mph:.0f} mph")
        if rain_level == level:
            drivers.append(f"Rain {rain_in_hr:.2f} in/hr")
        if snow_level == level:
            drivers.append(f"Snow {snow_in_hr:.2f} in/hr")
    return RiskAssessment(level, wind_level, rain_level, snow_level, tuple(drivers))


# --- Continuous risk index (heatmap shading only) ---------------------------
# Piecewise-linear interpolation through each band's lower edge gives a smooth
# 0–4 value whose integer part matches the discrete level (except exactly on
# the strict No Travel edges), so heatmap colours agree with checkpoint badges.
_WIND_ANCHORS = (0.0, 25.0, 35.0, 45.0, 55.0)
_RAIN_ANCHORS = (0.0, 0.10, 0.25, 0.50, 1.00)
_SNOW_ANCHORS = (0.0, 0.5, 1.0, 2.0, 3.0)


def _interp(value: float | None, anchors: tuple[float, ...]) -> float:
    if not value or value <= 0:
        return 0.0
    for i in range(1, len(anchors)):
        if value < anchors[i]:
            lo, hi = anchors[i - 1], anchors[i]
            return (i - 1) + (value - lo) / (hi - lo)
    return float(len(anchors) - 1)


def risk_index(wind_mph: float | None, rain_in_hr: float | None, snow_in_hr: float | None, load_lb: float) -> float:
    wind_idx = _interp(wind_mph, _WIND_ANCHORS)
    adjusted_level, _ = wind_level_for_load(wind_mph, load_lb)
    wind_idx = max(wind_idx, float(adjusted_level))
    return min(4.0, max(wind_idx, _interp(rain_in_hr, _RAIN_ANCHORS), _interp(snow_in_hr, _SNOW_ANCHORS)))
