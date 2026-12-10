"""Shared HTTP sessions for upstream APIs (retries, timeouts, User-Agent).

Timeouts are split into a short *connect* timeout and a longer *read*
timeout, so an unreachable address fails in seconds instead of stalling a
request for minutes (the browser would otherwise just keep spinning).
"""

from __future__ import annotations

import socket
from functools import lru_cache

import requests
import urllib3.util.connection
from django.conf import settings
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

if settings.HTTP_IPV4_ONLY:
    # Some hosts advertise IPv6 routes that silently drop packets; resolving
    # IPv4 only avoids a connect timeout per request on such platforms.
    urllib3.util.connection.allowed_gai_family = lambda: socket.AF_INET


class UpstreamError(Exception):
    """An upstream provider (routing, geocoding, weather) failed or returned nonsense."""


class RateLimitedError(UpstreamError):
    """The provider refused the request because its usage quota was exceeded (HTTP 429)."""


def _session(retries: int) -> requests.Session:
    retry = Retry(
        total=retries,
        connect=retries,
        read=1 if retries else 0,
        backoff_factor=0.5,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=frozenset({"GET"}),
        # Never sleep for a provider's Retry-After (Open-Meteo sends long ones when
        # rate limited); fail fast with a clear message instead of hanging.
        respect_retry_after_header=False,
        backoff_max=3,
    )
    session = requests.Session()
    adapter = HTTPAdapter(max_retries=retry, pool_connections=8, pool_maxsize=16)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    session.headers["User-Agent"] = settings.HTTP_USER_AGENT
    return session


@lru_cache(maxsize=2)
def get_session(retry: bool = True) -> requests.Session:
    return _session(2 if retry else 0)


def get_json(url: str, params: dict | None = None, timeout: float | None = None, retry: bool = True):
    """GET JSON with (connect, read) timeouts. ``retry=False`` for latency-sensitive calls."""
    timeouts = (settings.HTTP_CONNECT_TIMEOUT_SECONDS, timeout or settings.HTTP_TIMEOUT_SECONDS)
    host = url.split("/")[2]
    try:
        response = get_session(retry).get(url, params=params, timeout=timeouts)
        if response.status_code == 429:
            raise RateLimitedError(f"{host} rate limit reached: {_reason(response)}")
        response.raise_for_status()
        return response.json()
    except requests.exceptions.RetryError as exc:  # retries exhausted on 429/5xx
        raise RateLimitedError(f"{host} is rate limiting or unavailable; please try again shortly") from exc
    except (requests.RequestException, ValueError) as exc:
        raise UpstreamError(f"Request to {url.split('?')[0]} failed: {exc}") from exc


def _reason(response: requests.Response) -> str:
    try:
        return str(response.json().get("reason", "")) or response.text[:200]
    except ValueError:
        return response.text[:200]
