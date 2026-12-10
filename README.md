# Weather-Aware Truck Routing

A React + Django app that helps a truck driver pick the **safest route** between two places, based on the
**forecast weather at the truck's ETA** at each checkpoint, the **load weight** and the **travel time**.

- **Live app:** _add your hosted URL here_
- **Walkthrough (Loom):** _add your Loom link here_

| Requirement | Where it lives |
|---|---|
| Origin, destination, departure date/time, load weight | `frontend/src/components/TripForm.tsx` (autocomplete via `/api/geocode`) |
| 3 route options from a routing API | `backend/planner/services/routing.py` (OSRM + guaranteed-distinct detours) |
| Weather sampled every 10 / 25 / 50 mi at the truck's ETA | `backend/planner/services/checkpoints.py`, `weather.py` |
| Risk from the provided thresholds + load rules | `backend/planner/services/risk.py` |
| Recommendation (Severe → High → avg risk → time) | `backend/planner/services/recommend.py` |
| Routes, checkpoints, risk, ETAs, summaries on a map | `frontend/src/components/map/MapView.tsx` |
| Corridor weather heatmap with 0–48 h slider | `backend/planner/services/heatmap.py`, `frontend/src/lib/heatmap.ts` |

---

## Architecture

```
React (Vite, TS, MUI, MapLibre GL)                Django + DRF (stateless)
┌───────────────────────────────┐   POST /api/plan     ┌──────────────────────────────────────────┐
│ TripForm ──────────────────────┼────────────────────▶│ planner.plan_trip                         │
│ RouteCards / CheckpointList    │                      │  1. routing.plan_route_options ──▶ OSRM   │
│ MapView (routes, risk, trucks) │◀────────────────────┤  2. checkpoints.build_checkpoints (ETA)  │
│                                │   POST /api/heatmap  │  3. weather.series_for ─────▶ Open-Meteo  │
│ ForecastControls (0–48 h)      ├────────────────────▶│  4. risk.assess (+ load rules)            │
│   heatmap = GPU style swap     │◀────────────────────┤  5. recommend.sort_key / explain          │
└───────────────────────────────┘   GET /api/geocode   │ heatmap.build_heatmap (corridor grid)     │
                                   ───────────────────▶│ geocoding.search_places ──▶ Photon/Nominatim│
                                                       └──────────────┬───────────────────────────┘
                                                                      │ Django cache (Redis or in-memory)
```

All upstream providers are free and need **no API keys**: OSRM (routing), Open-Meteo (weather) and Photon/Nominatim
(geocoding). The business logic (`risk`, `checkpoints`, `recommend`, `geo`) is pure Python with no I/O, so it is unit
tested directly.

The plan is fetched in **two phases** so the UI is useful sooner: `/api/plan` returns routes, checkpoints, risk and the
recommendation; the browser then requests the larger `/api/heatmap` grid in the background.

## How it works

### 1. Routes: always 3, always different
OSRM's `alternatives=3` returns *up to* three routes and often fewer. When it falls short, the backend requests routes
through **via points** pushed sideways (left/right of the fastest route, at several offsets). A candidate is kept only
if it:
- overlaps every route already chosen on **less than 80%** of its length (checked on a cheap ~0.7 mi spatial grid);
- takes at most **1.6×** the fastest route's time;
- has no **U-turn spur** at the via point (going out to the via point and straight back).

**Truck travel time.** OSRM's public server only has a car profile, so every road segment's time is recomputed as
`max(osrm_time, length / 65 mph)` using OSRM's per-segment annotations (`TRUCK_MAX_SPEED_MPH`). That cumulative
time at every vertex is what all ETAs come from.

### 2. Checkpoints and ETA
Checkpoints are placed at mile `0, N, 2N, …` and at the destination (`N` = 10/25/50, chosen by the user). Each
checkpoint's ETA is `departure + truck_time(mile)`, interpolated along the route geometry. Each checkpoint **owns
the road halfway to its neighbours**, so the per-level miles of a route always add up exactly to its length.

### 3. Weather at the ETA
Open-Meteo hourly forecasts are requested in mph, in/hr and °F:
- **Wind:** `wind_speed_10m`, sustained (gusts are shown but not scored), linearly interpolated between hours.
- **Rain:** `rain + showers`. **Snow:** `snowfall`, in inches of snow, not water equivalent.
- Open-Meteo stamps precipitation at the **end** of the hour it fell in, so a checkpoint at 13:20 uses the 14:00 value.
- If an ETA is beyond the forecast horizon, the checkpoint is **unknown**: it is shown grey and excluded from the average,
  and a warning tells the user how many miles could not be assessed.

**Efficiency:** coordinates snap to a 0.1° grid (checkpoints) or an adaptive grid (heatmap). That is close to the forecast
models' own resolution, so overlapping routes share lookups. Forecasts are cached **per grid cell per UTC day** (30 min
TTL), batched 50 locations per request, and fetched with 4 parallel requests.

### 4. Risk rules (`risk.py`)

| Condition | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Wind (mph) | < 25 | 25 – <35 | 35 – <45 | 45 – <55 | ≥ 55 |
| Rain (in/hr) | < 0.10 | 0.10 – <0.25 | 0.25 – <0.50 | 0.50 – 1.00 | > 1.00 |
| Snow (in/hr) | < 0.5 | 0.5 – <1.0 | 1.0 – <2.0 | 2.0 – 3.0 | > 3.0 |

Load rules: ≥55 mph → No Travel for any load; 45–54 mph **and > 30,000 lb** → No Travel; 35–44 mph **and > 40,000 lb**
→ Severe. A checkpoint's level is the **worst** of wind (after load rules), rain and snow. The UI shows which conditions
caused it (e.g. "35–44 mph wind with load >40,000 lb").

*Boundary interpretation:* the brief's ranges share edges (for example, 0.25 appears in both Moderate and High). Lower
bounds are treated as inclusive, which matches "25–34" and "≥55". The exception is rain and snow No Travel, which the
brief writes as strictly greater (">1.00", ">3.0"). Every edge is covered by parametrized tests.

### 5. Recommendation (`recommend.py`)
Routes are sorted lexicographically by:
1. **No Travel miles.** This is stricter than Severe, so a route with any No Travel road never beats one without.
2. **Severe miles**
3. **High miles**
4. **Average risk**: distance-weighted mean level (0–4) over assessed miles.
5. **Travel time**

Miles are compared at 0.1 mi and average risk at 0.01, so float noise can't override a real time difference. The UI
explains the decision by naming the first criterion that separates the winner from each other route, for example
"Beats Route A on Severe miles: 0 mi vs 48 mi". It also shows how much extra time the safer route costs.

### 6. Heatmap and forecast slider
- **Backend:** builds a grid of cells within 20–60 mi of any route. Grid spacing adapts (0.1°–1°) to keep it to about
  320–450 cells. Each cell carries 49 hourly values (departure hour +0…+48 h) of wind, rain, snow and a continuous,
  load-aware **risk index**. The risk index is piecewise-linear between band edges, so `floor(index)` equals the discrete level.
- **Frontend smoothness:** every cell is one GeoJSON point holding *all 49 hours* as flat properties (`w0…w48`, `k0…k48`, …).
  Moving the slider only swaps the `heatmap-weight` style expression to read a different property. No data is
  re-uploaded or re-tiled, so scrubbing and playback run at display frame rate.
- **Value-faithful colours:** MapLibre's heatmap adds up Gaussian kernels. The kernel radius scales with zoom
  (`2 × grid spacing`), and `heatmap-intensity` divides out the expected kernel overlap for a regular lat/lon grid
  in Web Mercator. Rendered density therefore ≈ the cell's value, and colour stops sit exactly on the risk thresholds.
- Truck markers show where each route's truck is at the slider time. Hovering a cell shows its raw values.

### 7. UI
- **Stack:** React 19, MUI 9, MapLibre GL 6 and Motion (formerly Framer Motion).
- **Desktop layout:** a full-screen map with a collapsible frosted-glass side panel, a floating forecast dock and a
  basemap switcher (Light, Dark, Streets; free OpenFreeMap styles). Changing basemap re-adds the app's layers on top of the new style.
- **Motion:** route cards enter one after another, the selection ring glides between cards, risk strips grow in, the
  recommendation card animates in, and the planning loader steps through the backend's actual pipeline stages.
- **Map markers** use CSS animations on an inner element. MapLibre positions markers through `transform`, so animating
  the inner element never fights it. Heavy work stays off React: the slider swaps a GPU style expression, and trucks
  move by `setLngLat`.
- `prefers-reduced-motion` is respected (`MotionConfig reducedMotion="user"` plus a CSS media query).
- On mobile, the layout stacks: the map on top and a bottom sheet with the planner below.

## API

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/api/health` | `?deep=1` for upstream connectivity probes | `{status: "ok"}` |
| GET | `/api/geocode` | `?q=dallas` | `{results: [{label, lat, lon}]}` |
| POST | `/api/plan` | `{origin:{lat,lon,label}, destination, departure (ISO 8601), load_weight_lb, interval_miles: 10\|25\|50}` | routes (geometry, per-vertex time, risk segments, checkpoints with weather + risk), recommendation, warnings |
| POST | `/api/heatmap` | `{paths: [[[lon,lat],…]], departure, load_weight_lb}` | `{start, hours: 49, grid_step_deg, cells, wind, rain, snow, risk}` |

Validation: departure must be between 3 hours ago and 5 days ahead (keeps the 48 h heatmap inside the forecast),
load must be 0–120,000 lb, and origin and destination must be at least 1 mile apart. Upstream failures return `502`
(or `503` when rate limited) with a readable message. `409 weather_required` asks the client to supply forecasts
(see *Reliability on free hosting*).

## Running locally

Requirements: Python 3.12+, Node 20.19+.

```bash
# Backend (http://127.0.0.1:8000)
cd backend
python -m venv .venv
.venv/Scripts/activate          # Windows;  source .venv/bin/activate on macOS/Linux
pip install -r requirements-dev.txt
python manage.py runserver

# Frontend (http://localhost:5173, proxies /api to :8000)
cd frontend
npm install
npm run dev
```

Tests and checks:

```bash
cd backend  && python -m pytest          # 89 tests: risk table edges, load rules, ETA/miles math,
                                          # weather interpolation + caching, ranking, routing, API
cd frontend && npm run lint && npm run build
```

Configuration is environment based; see `backend/.env.example` and `frontend/.env.example`. No keys are required.

## Deployment

The root `Dockerfile` builds the React app and serves it from Django (WhiteNoise, with fingerprinted assets cached
immutably) behind Gunicorn, so it runs as **one service**.

- **Render:** create a new *Blueprint* from this repo; `render.yaml` sets up the Docker web service and health check.
- **Railway / Fly.io / Cloud Run:** deploy the Dockerfile; the container listens on `$PORT`.
- Optionally set `REDIS_URL` to share the forecast and route cache across workers and instances.

## Reliability on free hosting

Free upstream APIs and shared hosting IPs fail in ways that are easy to miss:

- **Weather quota on shared IPs.** Open-Meteo's free tier limits calls per IP. Render's free tier sends many apps through
  a few shared egress IPs, and those often exhaust the daily quota. When that happens the API returns
  `409 weather_required` with the exact forecast cells and dates it needs. The browser fetches them from Open-Meteo,
  which allows cross-origin calls, using the visitor's own quota, and resends the request with the data attached.
  Routing, ETAs, interpolation, risk and ranking still run on the server. Client-supplied forecasts are validated and
  used for that request only. They are never cached, so one client can't affect another's results.
- **Fail fast, never hang.** Connections time out after 5 s and reads after 20 s. Retries are capped and never sleep on a
  provider's `Retry-After`. The browser aborts a plan after 90 s, and users can **Cancel** a running plan or start a
  **New trip**.
- **Geocoding** uses Photon, then Nominatim on the server. If both fail, the browser queries Open-Meteo's geocoder
  directly. The quick-trip chips work without geocoding at all.
- **Diagnostics:** `GET /api/health?deep=1` reports DNS, IPv4/IPv6 reachability and a live HTTP check for every
  provider, as seen from the server. Outbound calls use IPv4 only (`HTTP_IPV4_ONLY`), because many hosts can't route IPv6.

## Assumptions and limitations

- **Car routing adjusted for trucks.** The free OSRM server has no truck profile (height, weight and hazmat restrictions).
  The provider is isolated in `routing.py`, so a truck-aware API such as HERE or PTV could replace it.
- **ETAs exclude Hours-of-Service breaks.** Adding the 30-minute and 10-hour rests would only change the time-by-vertex
  function; checkpoints, heatmap and trucks would follow automatically.
- **Sustained wind is scored.** Gusts are displayed, and switching to gusts is a one-line change.
- Public OSRM and Open-Meteo have fair-use limits. Results are cached and requests are batched, but heavy production
  use would need self-hosted OSRM and a commercial Open-Meteo key (`OPEN_METEO_API_KEY` is supported).
- Times are shown in the browser's time zone.
