"""Connectivity probes for the upstream providers (exposed via /api/health?deep=1).

Hosting platforms differ in outbound networking (e.g. IPv6 routes that
black-hole traffic, blocked datacenter IP ranges). These probes report, per
provider, DNS results, raw TCP reachability per address family, and one real
HTTP request, each with short timeouts, so failures can be pinpointed quickly.
"""

from __future__ import annotations

import socket
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

import requests
from django.conf import settings

TCP_TIMEOUT_S = 3
HTTP_TIMEOUT_S = 8


def _targets() -> dict[str, str]:
    return {
        "osrm": f"{settings.ROUTING['OSRM_BASE_URL'].rstrip('/')}/route/v1/driving/-96.80,32.78;-97.33,32.75?overview=false",
        "open_meteo": f"{settings.WEATHER['OPEN_METEO_URL']}?latitude=32.8&longitude=-96.8&hourly=wind_speed_10m&forecast_days=1",
        "photon": f"{settings.GEOCODING['PHOTON_URL']}?q=dallas&limit=1",
    }


def _tcp(addr: tuple, family: int) -> dict:
    start = time.perf_counter()
    try:
        with socket.socket(family, socket.SOCK_STREAM) as sock:
            sock.settimeout(TCP_TIMEOUT_S)
            sock.connect(addr)
        return {"ok": True, "ms": round((time.perf_counter() - start) * 1000)}
    except OSError as exc:
        return {"ok": False, "error": f"{type(exc).__name__}: {exc}"}


def _probe(url: str) -> dict:
    host = urlparse(url).hostname
    result: dict = {"host": host}
    try:
        infos = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
        result["dns_order"] = ["ipv6" if i[0] == socket.AF_INET6 else "ipv4" for i in infos]
        for name, family in (("ipv4", socket.AF_INET), ("ipv6", socket.AF_INET6)):
            addr = next((i[4] for i in infos if i[0] == family), None)
            result[f"tcp_{name}"] = _tcp(addr, family) if addr else "no address"
    except OSError as exc:
        result["dns_error"] = str(exc)

    start = time.perf_counter()
    try:
        response = requests.get(url, timeout=HTTP_TIMEOUT_S, headers={"User-Agent": settings.HTTP_USER_AGENT})
        result["http"] = {"status": response.status_code, "ms": round((time.perf_counter() - start) * 1000)}
        if response.status_code != 200:
            result["http"]["body"] = response.text[:300]
    except requests.RequestException as exc:
        result["http"] = {"error": f"{type(exc).__name__}: {exc}"[:300]}
    return result


def probe_upstreams() -> dict:
    targets = _targets()
    with ThreadPoolExecutor(max_workers=len(targets)) as pool:
        results = pool.map(_probe, targets.values())
    return dict(zip(targets, results))
