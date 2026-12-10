"""Shared HTTP session for upstream APIs (retries, timeouts, User-Agent)."""

from __future__ import annotations

from functools import lru_cache

import requests
from django.conf import settings
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry


class UpstreamError(Exception):
    """An upstream provider (routing, geocoding, weather) failed or returned nonsense."""


@lru_cache(maxsize=1)
def get_session() -> requests.Session:
    retry = Retry(
        total=3,
        backoff_factor=0.6,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=frozenset({"GET"}),
        respect_retry_after_header=True,
    )
    session = requests.Session()
    adapter = HTTPAdapter(max_retries=retry, pool_connections=8, pool_maxsize=16)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    session.headers["User-Agent"] = settings.HTTP_USER_AGENT
    return session


def get_json(url: str, params: dict | None = None, timeout: float | None = None):
    try:
        response = get_session().get(url, params=params, timeout=timeout or settings.HTTP_TIMEOUT_SECONDS)
        response.raise_for_status()
        return response.json()
    except (requests.RequestException, ValueError) as exc:
        raise UpstreamError(f"Request to {url.split('?')[0]} failed: {exc}") from exc
