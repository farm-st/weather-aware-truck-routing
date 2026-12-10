"""Route risk summaries and the recommendation rule.

Preference order (from the brief), applied lexicographically:
  1. Fewest Severe miles
  2. Fewest High miles
  3. Lowest average risk
  4. Shortest travel time

No Travel is stricter than Severe, so it is compared first: a route that
crosses No Travel conditions never beats one that does not. Miles are
compared at 0.1 mi resolution and average risk at 0.01 so that floating
point noise cannot override a real difference in travel time.
"""

from __future__ import annotations

from dataclasses import dataclass

from .checkpoints import Checkpoint
from .risk import RiskLevel

LEVEL_KEYS = [lvl.key for lvl in RiskLevel]


@dataclass
class RiskSummary:
    miles: dict[str, float]  # per level key, plus "unknown"
    average: float | None  # distance-weighted mean level (0–4) over known miles
    worst: RiskLevel | None

    def as_dict(self) -> dict:
        return {
            "miles": {k: round(v, 1) for k, v in self.miles.items()},
            "average": None if self.average is None else round(self.average, 3),
            "worst": None if self.worst is None else {"level": int(self.worst), "key": self.worst.key, "label": self.worst.label},
        }


def summarize(checkpoints: list[Checkpoint]) -> RiskSummary:
    miles = {k: 0.0 for k in LEVEL_KEYS} | {"unknown": 0.0}
    weighted = known = 0.0
    worst: RiskLevel | None = None
    for cp in checkpoints:
        if cp.risk is None:
            miles["unknown"] += cp.owned_miles
            continue
        lvl = cp.risk.level
        miles[lvl.key] += cp.owned_miles
        weighted += int(lvl) * cp.owned_miles
        known += cp.owned_miles
        worst = lvl if worst is None else max(worst, lvl)
    average = weighted / known if known > 0 else None
    return RiskSummary(miles=miles, average=average, worst=worst)


def sort_key(summary: RiskSummary, duration_s: float) -> tuple:
    m = summary.miles
    avg = summary.average if summary.average is not None else float("inf")
    return (
        round(m["no_travel"], 1),
        round(m["severe"], 1),
        round(m["high"], 1),
        round(avg, 2),
        duration_s,
    )


CRITERIA = (
    ("No Travel miles", lambda s, d: s.miles["no_travel"], "mi"),
    ("Severe miles", lambda s, d: s.miles["severe"], "mi"),
    ("High miles", lambda s, d: s.miles["high"], "mi"),
    ("average risk", lambda s, d: s.average or 0.0, "avg"),
    ("travel time", lambda s, d: d, "time"),
)


def _fmt(value: float, unit: str) -> str:
    if unit == "mi":
        return f"{value:,.0f} mi"
    if unit == "avg":
        return f"{value:.2f}"
    hours, minutes = divmod(round(value / 60), 60)
    return f"{hours}h {minutes:02d}m"


def explain(best_id: str, best: tuple[RiskSummary, float], other_id: str, other: tuple[RiskSummary, float]) -> str:
    """One sentence naming the first criterion that separates two routes."""
    best_key, other_key = sort_key(*best), sort_key(*other)
    for i, (name, getter, unit) in enumerate(CRITERIA):
        if best_key[i] != other_key[i]:
            b, o = getter(*best), getter(*other)
            return f"Beats Route {other_id} on {name}: {_fmt(b, unit)} vs {_fmt(o, unit)}."
    return f"Ties with Route {other_id} on every criterion."
