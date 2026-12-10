import { useCallback, useMemo, useState } from 'react';
import { Alert, Box, Button, IconButton, LinearProgress, Stack, Tooltip, Typography, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import LocalShippingRoundedIcon from '@mui/icons-material/LocalShippingRounded';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import type { Checkpoint, PlanRequest } from './api/types';
import { BasemapSwitcher } from './components/BasemapSwitcher';
import { CheckpointList } from './components/CheckpointList';
import { EmptyState } from './components/EmptyState';
import { ForecastControls } from './components/ForecastControls';
import { MapView, type CheckpointFocus } from './components/map/MapView';
import { PlanningLoader } from './components/PlanningLoader';
import { RecommendationCard } from './components/RecommendationCard';
import { RouteCards } from './components/RouteCards';
import { TripForm } from './components/TripForm';
import { useTripPlanner } from './hooks/useTripPlanner';
import type { Basemap } from './lib/basemaps';
import type { HeatMetric } from './lib/heatmap';
import { BRAND, glass } from './theme';

const PANEL_WIDTH = 420;
const GAP = 16;
const DOCK_HEIGHT = 150; // approx. height of the forecast dock, used for map padding
const ease = [0.22, 1, 0.36, 1] as const;

function floorToHour(iso: string): Date {
  const d = new Date(iso);
  d.setUTCMinutes(0, 0, 0);
  return d;
}

function Brand() {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
      <motion.div initial={{ rotate: -12, scale: 0.8 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 16 }}>
        <Box sx={{ width: 42, height: 42, borderRadius: '13px', background: BRAND.gradient, color: '#fff', display: 'grid', placeItems: 'center', boxShadow: BRAND.glow }}>
          <LocalShippingRoundedIcon />
        </Box>
      </motion.div>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h1">Weather-Aware Truck Routing</Typography>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Box sx={{ position: 'relative', width: 8, height: 8 }}>
            <Box sx={{ position: 'absolute', inset: 0, borderRadius: '50%', bgcolor: '#22c55e' }} />
            <motion.div
              style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: '#22c55e' }}
              animate={{ scale: [1, 2.4], opacity: [0.6, 0] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
            />
          </Box>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>Live forecasts · risk at your ETA</Typography>
        </Stack>
      </Box>
    </Stack>
  );
}

export default function App() {
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const { plan, heatmap, submit, cancel, reset } = useTripPlanner();
  const [lastRequest, setLastRequest] = useState<PlanRequest | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [hour, setHour] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [metric, setMetric] = useState<HeatMetric>('risk');
  const [heatmapVisible, setHeatmapVisible] = useState(true);
  const [focus, setFocus] = useState<CheckpointFocus | null>(null);
  const [basemap, setBasemap] = useState<Basemap>('light');
  const [panelOpen, setPanelOpen] = useState(true);

  const handleSubmit = useCallback(
    async (request: PlanRequest) => {
      setPlaying(false);
      setHour(0);
      setFocus(null);
      setLastRequest(request);
      const result = await submit(request);
      if (result) setSelectedRouteId(result.recommendation.route_id);
    },
    [submit],
  );

  const startOver = useCallback(() => {
    reset();
    setPlaying(false);
    setHour(0);
    setFocus(null);
    setSelectedRouteId(null);
  }, [reset]);

  const data = plan.data;
  const selectedRoute = data?.routes.find((r) => r.id === selectedRouteId) ?? null;
  // Slider hour 0 = the departure hour (matches the heatmap grid's first hour).
  const forecastStart = useMemo(() => (data ? floorToHour(data.request.departure) : null), [data]);
  const forecastTime = useMemo(() => (forecastStart ? new Date(forecastStart.getTime() + hour * 3600e3) : null), [forecastStart, hour]);

  const focusCheckpoint = useCallback(
    (cp: Checkpoint) => selectedRouteId && setFocus({ routeId: selectedRouteId, index: cp.index, nonce: Date.now() }),
    [selectedRouteId],
  );

  const panelInset = desktop && panelOpen ? PANEL_WIDTH + GAP * 2 : desktop ? GAP : 0;
  const insets = useMemo(() => ({ left: panelInset, bottom: forecastStart ? DOCK_HEIGHT : 0 }), [panelInset, forecastStart]);

  const panelContent = (
    <Stack spacing={2.25} sx={{ p: 2.25 }}>
      <Brand />
      <TripForm loading={plan.loading} onSubmit={handleSubmit} onCancel={cancel} />

      <AnimatePresence mode="wait" initial={false}>
        {plan.error && (
          <motion.div key="error" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <Alert
              severity="error"
              action={lastRequest && <Button color="inherit" size="small" onClick={() => handleSubmit(lastRequest)}>Retry</Button>}
            >
              {plan.error}
            </Alert>
          </motion.div>
        )}
      </AnimatePresence>

      {/* No exit-wait here: results must appear the moment the API answers. */}
      {plan.loading && !data ? (
        <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <PlanningLoader />
        </motion.div>
      ) : data ? (
        <motion.div
          key={data.request.departure + data.routes.map((r) => r.id + r.distance_miles).join()}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: plan.loading ? 0.45 : 1, y: 0 }}
          transition={{ duration: 0.3 }}
          style={{ pointerEvents: plan.loading ? 'none' : 'auto' }}
        >
          <Stack spacing={2}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="overline" sx={{ color: 'text.secondary', display: 'block', lineHeight: 1.4 }}>Trip results</Typography>
                <Typography variant="body2" noWrap sx={{ fontWeight: 700 }} title={`${data.request.origin.label} → ${data.request.destination.label}`}>
                  {data.request.origin.label.split(',')[0]} → {data.request.destination.label.split(',')[0]} · {data.request.load_weight_lb.toLocaleString()} lb
                </Typography>
              </Box>
              <Tooltip title="Clear results and start over">
                <Button size="small" variant="outlined" color="inherit" startIcon={<RestartAltRoundedIcon />} onClick={startOver} sx={{ flexShrink: 0, bgcolor: '#fff', borderColor: 'divider', color: 'text.secondary' }}>
                  New trip
                </Button>
              </Tooltip>
            </Stack>
            <RecommendationCard plan={data} />
            <Box>
              <Typography variant="overline" sx={{ color: 'text.secondary', display: 'block', mb: 0.75 }}>Compare routes</Typography>
              <RouteCards routes={data.routes} recommendedId={data.recommendation.route_id} selectedId={selectedRouteId} onSelect={setSelectedRouteId} />
            </Box>
            {selectedRoute && (
              <CheckpointList route={selectedRoute} activeIndex={focus?.routeId === selectedRoute.id ? focus.index : null} onSelect={focusCheckpoint} />
            )}
          </Stack>
        </motion.div>
      ) : (
        <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <EmptyState />
        </motion.div>
      )}
    </Stack>
  );

  const forecastDock = forecastStart && (
    <ForecastControls
      start={forecastStart}
      hour={hour}
      onHourChange={setHour}
      playing={playing}
      onPlayingChange={setPlaying}
      metric={metric}
      onMetricChange={setMetric}
      visible={heatmapVisible}
      onVisibleChange={setHeatmapVisible}
      loading={heatmap.loading}
      error={heatmap.error}
    />
  );

  const map = (
    <MapView
      plan={data}
      selectedRouteId={selectedRouteId}
      onSelectRoute={setSelectedRouteId}
      heatmap={heatmap.data}
      heatmapVisible={heatmapVisible}
      metric={metric}
      hour={hour}
      forecastTime={forecastTime}
      focus={focus}
      basemap={basemap}
      insets={insets}
    />
  );

  return (
    <MotionConfig reducedMotion="user">
      {desktop ? (
        <Box sx={{ position: 'relative', height: '100dvh', overflow: 'hidden', bgcolor: 'background.default' }}>
          {map}
          {plan.loading && <LinearProgress sx={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 3, height: 3 }} />}

          {/* Floating side panel */}
          <motion.aside
            initial={{ x: -40, opacity: 0 }}
            animate={{ x: panelOpen ? 0 : -(PANEL_WIDTH + GAP), opacity: 1 }}
            transition={{ duration: 0.45, ease }}
            style={{ position: 'absolute', top: GAP, left: GAP, bottom: GAP, width: PANEL_WIDTH, zIndex: 2 }}
          >
            <Box className="thin-scroll" sx={{ ...glass, height: '100%', borderRadius: '24px', overflowY: 'auto', overflowX: 'hidden' }}>
              {panelContent}
            </Box>
            <Tooltip title={panelOpen ? 'Hide panel' : 'Show panel'} placement="right">
              <IconButton
                onClick={() => setPanelOpen((o) => !o)}
                aria-label={panelOpen ? 'Hide panel' : 'Show panel'}
                sx={{ ...glass, position: 'absolute', top: 22, right: -46, width: 36, height: 36, '&:hover': { bgcolor: '#fff' } }}
              >
                <motion.span animate={{ rotate: panelOpen ? 0 : 180 }} style={{ display: 'grid' }}>
                  <ChevronLeftRoundedIcon />
                </motion.span>
              </IconButton>
            </Tooltip>
          </motion.aside>

          {/* Map style switcher (next to the zoom controls) */}
          <Box sx={{ position: 'absolute', top: GAP, right: 60, zIndex: 2 }}>
            <BasemapSwitcher value={basemap} onChange={setBasemap} />
          </Box>

          {/* Forecast dock */}
          <AnimatePresence>
            {forecastDock && (
              <motion.div
                initial={{ y: 40, opacity: 0 }}
                animate={{ y: 0, opacity: 1, left: panelInset }}
                exit={{ y: 40, opacity: 0 }}
                transition={{ duration: 0.45, ease }}
                style={{ position: 'absolute', bottom: GAP, right: GAP, left: panelInset, zIndex: 2, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}
              >
                <Box sx={{ width: '100%', maxWidth: 780, pointerEvents: 'auto' }}>{forecastDock}</Box>
              </motion.div>
            )}
          </AnimatePresence>
        </Box>
      ) : (
        <Box sx={{ minHeight: '100dvh', bgcolor: 'background.default' }}>
          <Box sx={{ position: 'relative', height: '70vh' }}>
            {map}
            {plan.loading && <LinearProgress sx={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 3 }} />}
            <Box sx={{ position: 'absolute', top: 10, left: 10, zIndex: 2 }}>
              <BasemapSwitcher value={basemap} onChange={setBasemap} />
            </Box>
            {forecastDock && <Box sx={{ position: 'absolute', left: 8, right: 8, bottom: 28, zIndex: 2 }}>{forecastDock}</Box>}
          </Box>
          <Box sx={{ mt: -2.5, position: 'relative', zIndex: 2, borderRadius: '24px 24px 0 0', bgcolor: 'background.default', boxShadow: '0 -8px 24px rgba(8,37,51,0.12)' }}>
            {panelContent}
          </Box>
        </Box>
      )}
    </MotionConfig>
  );
}
