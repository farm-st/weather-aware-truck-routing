import { useEffect } from 'react';
import {
  Box, CircularProgress, IconButton, Paper, Slider, Stack, Switch, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import { motion } from 'motion/react';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import PauseRoundedIcon from '@mui/icons-material/PauseRounded';
import { formatDateTime } from '../lib/format';
import { METRICS, legendStops, type HeatMetric } from '../lib/heatmap';
import { BRAND, glass } from '../theme';

export const FORECAST_HOURS = 48;
const PLAY_STEP_MS = 450;

interface Props {
  start: Date;
  hour: number;
  onHourChange: (hour: number) => void;
  playing: boolean;
  onPlayingChange: (playing: boolean) => void;
  metric: HeatMetric;
  onMetricChange: (metric: HeatMetric) => void;
  visible: boolean;
  onVisibleChange: (visible: boolean) => void;
  loading: boolean;
  error: string | null;
}

const marks = Array.from({ length: FORECAST_HOURS / 6 + 1 }, (_, i) => ({ value: i * 6, label: `${i * 6}h` }));

export function ForecastControls(props: Props) {
  const { start, hour, onHourChange, playing, onPlayingChange, metric, onMetricChange, visible, onVisibleChange, loading, error } = props;

  // Playback: advance one hour per tick, looping back to departure.
  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => onHourChange((hour + 1) % (FORECAST_HOURS + 1)), PLAY_STEP_MS);
    return () => window.clearTimeout(id);
  }, [playing, hour, onHourChange]);

  const at = new Date(start.getTime() + hour * 3600e3);
  const stops = legendStops(metric);

  return (
    <Paper elevation={0} sx={{ ...glass, px: 2, pt: 1.5, pb: 1, borderRadius: '20px' }}>
      <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Box sx={{ position: 'relative', width: 40, height: 40, flexShrink: 0 }}>
          {playing && (
            <motion.div
              style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: BRAND.accent }}
              animate={{ scale: [1, 1.6], opacity: [0.45, 0] }}
              transition={{ duration: 1.2, repeat: Infinity, ease: 'easeOut' }}
            />
          )}
          <Tooltip title={playing ? 'Pause' : 'Play the 48 h forecast'}>
            <span>
              <IconButton
                onClick={() => onPlayingChange(!playing)}
                disabled={!visible}
                aria-label={playing ? 'Pause forecast animation' : 'Play forecast animation'}
                sx={{
                  width: 40, height: 40, color: '#fff', background: BRAND.gradient, boxShadow: BRAND.glow,
                  '&:hover': { background: BRAND.gradient, filter: 'brightness(1.1)' },
                  '&.Mui-disabled': { background: 'rgba(0,0,0,0.12)', boxShadow: 'none' },
                }}
              >
                {playing ? <PauseRoundedIcon /> : <PlayArrowRoundedIcon />}
              </IconButton>
            </span>
          </Tooltip>
        </Box>

        <Box sx={{ minWidth: 170 }}>
          <Typography variant="subtitle1" sx={{ lineHeight: 1.2, fontSize: 15, fontVariantNumeric: 'tabular-nums' }}>{formatDateTime(at)}</Typography>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <Box component="span" sx={{ px: 0.75, borderRadius: 1, bgcolor: 'rgba(20,184,166,0.15)', color: '#0f766e', fontSize: 11, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
              +{hour}h
            </Box>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>after departure hour</Typography>
          </Stack>
        </Box>

        <Box sx={{ flex: 1 }} />

        <ToggleButtonGroup size="small" exclusive value={metric} onChange={(_, v) => v && onMetricChange(v)} aria-label="Heatmap variable">
          {(Object.keys(METRICS) as HeatMetric[]).map((key) => (
            <ToggleButton key={key} value={key} sx={{ px: 1.4 }}>{METRICS[key].label}</ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Tooltip title={visible ? 'Hide heatmap' : 'Show heatmap'}>
          <Switch checked={visible} onChange={(e) => onVisibleChange(e.target.checked)} slotProps={{ input: { 'aria-label': 'Show weather heatmap' } }} />
        </Tooltip>
      </Stack>

      <Box sx={{ px: 1, mt: 0.5 }}>
        <Slider
          value={hour}
          min={0}
          max={FORECAST_HOURS}
          step={1}
          marks={marks}
          onChange={(_, v) => onHourChange(v as number)}
          valueLabelDisplay="auto"
          valueLabelFormat={(v) => `+${v}h`}
          aria-label="Forecast hour"
          sx={{
            height: 6,
            '& .MuiSlider-rail': { opacity: 1, background: 'linear-gradient(90deg, rgba(10,90,120,0.12), rgba(20,184,166,0.25))' },
            '& .MuiSlider-track': { border: 'none', background: BRAND.gradient, transition: 'none' },
            '& .MuiSlider-thumb': { width: 18, height: 18, bgcolor: '#fff', border: `3px solid ${BRAND.primary}`, transition: 'box-shadow 150ms', '&:hover, &.Mui-focusVisible': { boxShadow: '0 0 0 8px rgba(10,90,120,0.14)' } },
            '& .MuiSlider-mark': { display: 'none' },
            '& .MuiSlider-markLabel': { fontSize: 11, color: 'text.secondary', top: 26 },
            '& .MuiSlider-valueLabel': { bgcolor: BRAND.deep, borderRadius: 1.5, fontWeight: 700 },
          }}
        />
      </Box>

      <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', pb: 0.5 }}>
        <Box sx={{ display: 'flex', borderRadius: 1, overflow: 'hidden', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' }}>
          {stops.map((s) => (
            <Tooltip key={s.label} title={`${s.label}: ${s.value}${metric !== 'risk' ? ` ${METRICS[metric].unit}` : ''}`}>
              <Box sx={{ px: { xs: 0.75, sm: 1.25 }, py: 0.25, bgcolor: s.color, color: s.label === 'Moderate' ? '#3b2f00' : '#fff', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
                {s.label}
                <Box component="span" sx={{ opacity: 0.85, fontWeight: 500, display: { xs: 'none', sm: 'inline' } }}> {s.value}</Box>
              </Box>
            </Tooltip>
          ))}
        </Box>
        {metric !== 'risk' && <Typography variant="caption" sx={{ color: 'text.secondary' }}>{METRICS[metric].unit}</Typography>}
        <Box sx={{ flex: 1 }} />
        {loading && (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <CircularProgress size={12} />
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>Loading corridor forecast…</Typography>
          </Stack>
        )}
        {error && <Typography variant="caption" color="error">Heatmap unavailable: {error}</Typography>}
      </Stack>
    </Paper>
  );
}
