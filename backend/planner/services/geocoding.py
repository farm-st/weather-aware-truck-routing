"""Place search for the origin/destination autocomplete.

Photon (OSM-based, built for type-ahead) is the primary provider; Nominatim
is the fallback. Results are biased toward the continental US, where the
trucking use case lives, and cached because users type the same prefixes.
"""

from __future__ import annotations

import logging

from django.conf import settings
from django.core.cache import cache

from .http import UpstreamError, get_json

logger = logging.getLogger(__name__)

US_CENTER = (39.8, -98.6)
CACHE_SECONDS = 24 * 3600


def _photon_label(props: dict) -> str:
    parts = [props.get("name"), props.get("city") if props.get("city") != props.get("name") else None, props.get("state"), props.get("countrycode")]
    if props.get("housenumber") and props.get("street"):
        parts[0] = f"{props['housenumber']} {props['street']}"
    return ", ".join(p for p in parts if p)


def _photon(query: str, limit: int) -> list[dict]:
    data = get_json(
        settings.GEOCODING["PHOTON_URL"],
        {"q": query, "limit": limit, "lang": "en", "lat": US_CENTER[0], "lon": US_CENTER[1]},
        timeout=5,
        retry=False,  # type-ahead: fall back to Nominatim quickly instead of retrying
    )
    results = []
    for f in data.get("features", []):
        lon, lat = f["geometry"]["coordinates"]
        results.append({"label": _photon_label(f.get("properties", {})), "lat": lat, "lon": lon})
    return results


def _nominatim(query: str, limit: int) -> list[dict]:
    data = get_json(settings.GEOCODING["NOMINATIM_URL"], {"q": query, "format": "jsonv2", "limit": limit}, timeout=6, retry=False)
    return [{"label": d["display_name"], "lat": float(d["lat"]), "lon": float(d["lon"])} for d in data]


def search_places(query: str, limit: int = 6) -> list[dict]:
    query = " ".join(query.split())
    key = f"geo1:{limit}:{query.lower()}"
    cached = cache.get(key)
    if cached is not None:
        return cached
    try:
        results = _photon(query, limit)
    except UpstreamError as exc:
        logger.warning("Photon failed (%s); falling back to Nominatim", exc)
        results = _nominatim(query, limit)
    # De-duplicate identical labels (Photon returns e.g. city + boundary relation).
    unique = list({r["label"]: r for r in results if r["label"]}.values())
    cache.set(key, unique, CACHE_SECONDS)
    return unique
