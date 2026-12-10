import { useState } from 'react';
import {
  Box, Button, Chip, CircularProgress, InputAdornment, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import TripOriginIcon from '@mui/icons-material/TripOrigin';
import FlagIcon from '@mui/icons-material/Flag';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import RouteIcon from '@mui/icons-material/Route';
import BoltRoundedIcon from '@mui/icons-material/BoltRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { motion } from 'motion/react';
import { BRAND } from '../theme';
import type { Place, PlanRequest } from '../api/types';
import { nextQuarterHour, toLocalInputValue } from '../lib/format';
import { PlaceAutocomplete } from './PlaceAutocomplete';

const EXAMPLES: { label: string; origin: Place; destination: Place }[] = [
  {
    label: 'Dallas → Denver',
    origin: { label: 'Dallas, Texas, US', lat: 32.7763, lon: -96.7969 },
    destination: { label: 'Denver, Colorado, US', lat: 39.7392, lon: -104.9849 },
  },
  {
    label: 'Chicago → Minneapolis',
    origin: { label: 'Chicago, Illinois, US', lat: 41.8756, lon: -87.6244 },
    destination: { label: 'Minneapolis, Minnesota, US', lat: 44.9773, lon: -93.2655 },
  },
  {
    label: 'Salt Lake City → Sacramento',
    origin: { label: 'Salt Lake City, Utah, US', lat: 40.7596, lon: -111.8868 },
    destination: { label: 'Sacramento, California, US', lat: 38.5816, lon: -121.4944 },
  },
];

const MAX_LOAD = 120_000;
const MAX_DAYS_AHEAD = 5;

interface Props {
  loading: boolean;
  onSubmit: (request: PlanRequest) => void;
  onCancel: () => void;
}

export function TripForm({ loading, onSubmit, onCancel }: Props) {
  const [origin, setOrigin] = useState<Place | null>(EXAMPLES[0].origin);
  const [destination, setDestination] = useState<Place | null>(EXAMPLES[0].destination);
  const [departure, setDeparture] = useState(() => toLocalInputValue(nextQuarterHour()));
  const [load, setLoad] = useState('42000');
  const [interval, setSampleInterval] = useState<PlanRequest['interval_miles']>(25);
  const [touched, setTouched] = useState(false);

  // Captured once: validation hints only; the API re-validates against the real clock.
  const [now] = useState(() => new Date());
  const departureDate = new Date(departure);
  const loadValue = Number(load);
  const errors = {
    origin: !origin,
    destination: !destination,
    departure:
      Number.isNaN(departureDate.getTime()) ||
      departureDate.getTime() < now.getTime() - 3 * 3600e3 ||
      departureDate.getTime() > now.getTime() + MAX_DAYS_AHEAD * 86400e3,
    load: load.trim() === '' || !Number.isFinite(loadValue) || loadValue < 0 || loadValue > MAX_LOAD,
  };
  const invalid = Object.values(errors).some(Boolean);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (invalid || !origin || !destination) return;
    onSubmit({
      origin,
      destination,
      departure: departureDate.toISOString(),
      load_weight_lb: loadValue,
      interval_miles: interval,
    });
  };

  return (
    <Box component="form" onSubmit={submit} noValidate>
      <Stack spacing={1.5}>
        <Box sx={{ position: 'relative' }}>
          <Stack spacing={1.5}>
            <PlaceAutocomplete
              label="Origin"
              value={origin}
              onChange={setOrigin}
              error={touched && errors.origin}
              icon={<TripOriginIcon fontSize="small" sx={{ color: 'primary.main', ml: 0.5, mr: 0.5 }} />}
            />
            <PlaceAutocomplete
              label="Destination"
              value={destination}
              onChange={setDestination}
              error={touched && errors.destination}
              icon={<FlagIcon fontSize="small" sx={{ color: 'error.main', ml: 0.5, mr: 0.5 }} />}
            />
          </Stack>
          <Tooltip title="Swap origin and destination" placement="left">
            <Button
              aria-label="Swap origin and destination"
              onClick={() => { setOrigin(destination); setDestination(origin); }}
              size="small"
              variant="outlined"
              sx={{ position: 'absolute', right: -14, top: '50%', transform: 'translateY(-50%)', minWidth: 0, width: 28, height: 28, p: 0, borderRadius: '50%', bgcolor: 'background.paper', zIndex: 1, '&:hover': { bgcolor: 'background.paper' } }}
            >
              <SwapVertIcon fontSize="small" />
            </Button>
          </Tooltip>
        </Box>

        <Stack direction="row" spacing={1.5}>
          <TextField
            label="Departure"
            type="datetime-local"
            value={departure}
            onChange={(e) => setDeparture(e.target.value)}
            error={touched && errors.departure}
            helperText={touched && errors.departure ? `Within the next ${MAX_DAYS_AHEAD} days` : undefined}
            slotProps={{
              inputLabel: { shrink: true },
              htmlInput: { min: toLocalInputValue(now), max: toLocalInputValue(new Date(now.getTime() + MAX_DAYS_AHEAD * 86400e3)) },
            }}
            sx={{ flex: 1.4 }}
          />
          <TextField
            label="Load weight"
            value={load}
            onChange={(e) => setLoad(e.target.value.replace(/[^\d.]/g, ''))}
            error={touched && errors.load}
            helperText={touched && errors.load ? `0 – ${MAX_LOAD.toLocaleString()} lb` : undefined}
            slotProps={{
              input: { endAdornment: <InputAdornment position="end">lb</InputAdornment> },
              htmlInput: { inputMode: 'numeric' },
            }}
            sx={{ flex: 1 }}
          />
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="body2" color="text.secondary">Sample weather every</Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            color="primary"
            value={interval}
            onChange={(_, v) => v && setSampleInterval(v)}
            aria-label="Checkpoint interval"
          >
            {[10, 25, 50].map((mi) => (
              <ToggleButton key={mi} value={mi} sx={{ px: 1.5 }}>{mi} mi</ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Stack>

        <Stack direction="row" spacing={1}>
        <motion.div style={{ flex: 1 }} whileHover={loading ? undefined : { scale: 1.015 }} whileTap={loading ? undefined : { scale: 0.98 }}>
          <Button
            type="submit"
            variant="contained"
            size="large"
            fullWidth
            startIcon={loading ? <CircularProgress size={18} sx={{ color: 'rgba(255,255,255,0.85)' }} /> : <RouteIcon />}
            disabled={loading}
            sx={{
              py: 1.25, fontSize: 15, background: BRAND.gradient, boxShadow: BRAND.glow,
              '&:hover': { background: BRAND.gradient, boxShadow: '0 10px 28px rgba(10, 90, 120, 0.45)' },
              '&.Mui-disabled': { background: BRAND.gradient, color: 'rgba(255,255,255,0.75)', opacity: 0.8 },
            }}
          >
            {loading ? 'Planning routes…' : 'Find safest route'}
          </Button>
        </motion.div>
        {loading && (
          <motion.div initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: 'auto' }}>
            <Button
              variant="outlined"
              size="large"
              color="inherit"
              onClick={onCancel}
              startIcon={<CloseRoundedIcon />}
              sx={{ py: 1.25, height: '100%', bgcolor: '#fff', borderColor: 'divider', color: 'text.secondary' }}
            >
              Cancel
            </Button>
          </motion.div>
        )}
        </Stack>

        <Stack direction="row" spacing={0.75} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <BoltRoundedIcon sx={{ fontSize: 16, color: 'secondary.main' }} />
          <Typography variant="caption" color="text.secondary" sx={{ mr: 0.25 }}>Quick trips:</Typography>
          {EXAMPLES.map((ex) => (
            <Chip
              key={ex.label}
              label={ex.label}
              size="small"
              onClick={() => { setOrigin(ex.origin); setDestination(ex.destination); }}
              sx={{ bgcolor: 'rgba(10, 90, 120, 0.07)', color: 'primary.main', '&:hover': { bgcolor: 'rgba(10, 90, 120, 0.14)' } }}
            />
          ))}
        </Stack>
      </Stack>
    </Box>
  );
}
