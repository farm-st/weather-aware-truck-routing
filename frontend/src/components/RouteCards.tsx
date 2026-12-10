import { Box, ButtonBase, Chip, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { motion } from 'motion/react';
import VerifiedRoundedIcon from '@mui/icons-material/VerifiedRounded';
import ScheduleRoundedIcon from '@mui/icons-material/ScheduleRounded';
import type { PlannedRoute } from '../api/types';
import { formatDuration, formatMiles, formatTime } from '../lib/format';
import { riskColor, routeColor } from '../lib/risk';
import { RiskBar } from './RiskBar';

interface Props {
  routes: PlannedRoute[];
  recommendedId: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" component="div" noWrap sx={{ color: 'text.secondary', fontSize: 11 }}>{label}</Typography>
      <Typography variant="body2" noWrap sx={{ color, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  );
}

export function RouteCards({ routes, recommendedId, selectedId, onSelect }: Props) {
  const ordered = [...routes].sort((a, b) => a.rank - b.rank);
  const fastest = Math.min(...routes.map((r) => r.duration_seconds));

  return (
    <Stack spacing={1.25}>
      {ordered.map((route, i) => {
        const selected = route.id === selectedId;
        const recommended = route.id === recommendedId;
        const color = routeColor(route.id);
        const { miles, average, worst } = route.risk;
        const severePlus = miles.severe + miles.no_travel;
        const extra = route.duration_seconds - fastest;
        return (
          <motion.div
            key={route.id}
            layout
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.08 * i, ease: [0.22, 1, 0.36, 1] }}
            whileHover={{ y: -2 }}
            style={{ position: 'relative' }}
          >
            {selected && (
              <motion.div
                layoutId="route-selection-ring"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                style={{
                  position: 'absolute', inset: -2, borderRadius: 16, border: `2px solid ${color}`,
                  boxShadow: `0 8px 26px ${alpha(color, 0.28)}`, pointerEvents: 'none', zIndex: 1,
                }}
              />
            )}
            <ButtonBase
              onClick={() => onSelect(route.id)}
              aria-pressed={selected}
              sx={{
                display: 'block', width: '100%', textAlign: 'left', p: 1.5, borderRadius: '14px',
                bgcolor: '#fff', border: '1px solid', borderColor: 'divider',
                boxShadow: '0 1px 2px rgba(8,37,51,0.05)', transition: 'box-shadow 160ms ease',
                '&:hover': { boxShadow: '0 6px 18px rgba(8,37,51,0.10)' },
              }}
            >
              <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', mb: 1.25 }}>
                <Box
                  sx={{
                    width: 32, height: 32, borderRadius: '10px', flexShrink: 0, display: 'grid', placeItems: 'center',
                    color: '#fff', fontWeight: 800, fontSize: 15,
                    background: `linear-gradient(135deg, ${color}, ${alpha(color, 0.75)})`, boxShadow: `0 4px 12px ${alpha(color, 0.35)}`,
                  }}
                >
                  {route.id}
                </Box>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="subtitle2" noWrap title={route.summary} sx={{ fontWeight: 700 }}>{route.summary}</Typography>
                  <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: 'text.secondary' }}>
                    <ScheduleRoundedIcon sx={{ fontSize: 13 }} />
                    <Typography variant="caption" noWrap>
                      {formatMiles(route.distance_miles)} · arrives {formatTime(route.arrival)}
                    </Typography>
                  </Stack>
                </Box>
                {recommended ? (
                  <Chip
                    icon={<VerifiedRoundedIcon />}
                    label="Safest"
                    size="small"
                    sx={{ flexShrink: 0, bgcolor: alpha('#16a34a', 0.12), color: '#15803d', '& .MuiChip-icon': { color: '#16a34a' } }}
                  />
                ) : (
                  <Chip label={`#${route.rank}`} size="small" variant="outlined" sx={{ flexShrink: 0, color: 'text.secondary' }} />
                )}
              </Stack>

              <RiskBar segments={route.risk_segments} totalMiles={route.distance_miles} delay={0.15 + 0.08 * i} />

              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1, mt: 1.25 }}>
                <Stat label="Drive time" value={formatDuration(route.duration_seconds)} />
                <Stat label="Severe+" value={formatMiles(severePlus)} color={severePlus > 0 ? riskColor(3) : undefined} />
                <Stat label="High" value={formatMiles(miles.high)} color={miles.high > 0 ? riskColor(2) : undefined} />
                <Stat label="Avg risk" value={average == null ? '—' : average.toFixed(2)} />
              </Box>

              <Stack direction="row" spacing={0.75} useFlexGap sx={{ mt: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
                {worst && (
                  <Chip
                    size="small"
                    label={`Worst: ${worst.label}`}
                    sx={{ height: 22, bgcolor: alpha(riskColor(worst.level), 0.14), color: worst.level === 1 ? '#7a5d00' : riskColor(worst.level) }}
                  />
                )}
                {miles.no_travel > 0 && <Chip size="small" variant="outlined" color="error" label={`${formatMiles(miles.no_travel)} No Travel`} sx={{ height: 22 }} />}
                {extra > 60 && <Typography variant="caption" sx={{ color: 'text.secondary' }}>+{formatDuration(extra)} vs fastest</Typography>}
                {miles.unknown > 0 && <Typography variant="caption" sx={{ color: 'text.secondary' }}>{formatMiles(miles.unknown)} without forecast</Typography>}
              </Stack>
            </ButtonBase>
          </motion.div>
        );
      })}
    </Stack>
  );
}
