import { memo } from 'react';
import { Box, ButtonBase, Chip, Stack, Tooltip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { motion } from 'motion/react';
import AirIcon from '@mui/icons-material/Air';
import WaterDropOutlinedIcon from '@mui/icons-material/WaterDropOutlined';
import AcUnitIcon from '@mui/icons-material/AcUnit';
import type { Checkpoint, PlannedRoute } from '../api/types';
import { formatTime } from '../lib/format';
import { riskColor, riskLabel, routeColor } from '../lib/risk';

interface Props {
  route: PlannedRoute;
  activeIndex: number | null;
  onSelect: (checkpoint: Checkpoint) => void;
}

function Metric({ icon, value, dim }: { icon: React.ReactNode; value: string; dim: boolean }) {
  return (
    <Stack direction="row" spacing={0.25} sx={{ alignItems: 'center', color: dim ? 'text.disabled' : 'text.primary', minWidth: 0 }}>
      {icon}
      <Typography variant="caption" sx={{ fontVariantNumeric: 'tabular-nums' }} noWrap>{value}</Typography>
    </Stack>
  );
}

const iconSx = { fontSize: 14 };

const Row = memo(function Row({ cp, active, onSelect, isLast }: { cp: Checkpoint; active: boolean; onSelect: (cp: Checkpoint) => void; isLast: boolean }) {
  const w = cp.weather;
  const level = cp.risk?.level ?? null;
  return (
    <ButtonBase
      onClick={() => onSelect(cp)}
      sx={{
        display: 'grid',
        gridTemplateColumns: '10px 50px 92px 1fr 0.9fr 0.9fr',
        alignItems: 'center',
        columnGap: 1,
        width: '100%',
        px: 1,
        py: 0.75,
        textAlign: 'left',
        borderRadius: 1,
        bgcolor: active ? 'action.selected' : 'transparent',
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      <Tooltip title={cp.risk ? [cp.risk.level_label, ...cp.risk.drivers].join(' · ') : 'No forecast for this ETA'} placement="left">
        <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: riskColor(level) }} />
      </Tooltip>
      <Typography variant="caption" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
        {cp.index === 0 ? 'Start' : isLast ? 'End' : `mi ${cp.mile.toFixed(0)}`}
      </Typography>
      <Typography variant="caption" color="text.secondary" noWrap>{formatTime(cp.eta)}</Typography>
      <Metric icon={<AirIcon sx={iconSx} />} value={w?.wind_mph != null ? `${w.wind_mph.toFixed(0)} mph` : '—'} dim={!w || (w.wind_mph ?? 0) < 25} />
      <Metric icon={<WaterDropOutlinedIcon sx={iconSx} />} value={w?.rain_in_hr != null ? w.rain_in_hr.toFixed(2) : '—'} dim={!w || (w.rain_in_hr ?? 0) < 0.1} />
      <Metric icon={<AcUnitIcon sx={iconSx} />} value={w?.snow_in_hr != null ? w.snow_in_hr.toFixed(2) : '—'} dim={!w || (w.snow_in_hr ?? 0) < 0.5} />
    </ButtonBase>
  );
});

export function CheckpointList({ route, activeIndex, onSelect }: Props) {
  const counts = route.checkpoints.reduce<Map<number | null, number>>((acc, cp) => {
    const level = cp.risk?.level ?? null;
    acc.set(level, (acc.get(level) ?? 0) + 1);
    return acc;
  }, new Map());
  const columns = '10px 50px 92px 1fr 0.9fr 0.9fr';
  return (
    <motion.div key={route.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <Box sx={{ bgcolor: '#fff', borderRadius: '16px', border: '1px solid', borderColor: 'divider', overflow: 'hidden' }}>
        <Box sx={{ px: 1.5, pt: 1.5, pb: 1, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'rgba(10,90,120,0.03)' }}>
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.75 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: routeColor(route.id) }} />
              <Typography variant="subtitle2" sx={{ fontWeight: 750 }}>Route {route.id} checkpoints</Typography>
            </Stack>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>{route.checkpoints.length} stops · tap to locate</Typography>
          </Stack>
          <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
            {[...counts.entries()].sort((a, b) => (a[0] ?? -1) - (b[0] ?? -1)).map(([level, n]) => (
              <Chip
                key={String(level)}
                size="small"
                label={`${n} ${riskLabel(level)}`}
                sx={{ height: 20, fontSize: 11, bgcolor: alpha(riskColor(level), 0.14), color: level === 1 ? '#7a5d00' : riskColor(level) }}
              />
            ))}
          </Stack>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: columns, columnGap: 1, px: 2, pt: 1, pb: 0.5, color: 'text.secondary' }} aria-hidden>
          <span />
          <Typography variant="caption">Where</Typography>
          <Typography variant="caption">ETA</Typography>
          <Typography variant="caption">Wind</Typography>
          <Typography variant="caption">Rain in/h</Typography>
          <Typography variant="caption">Snow in/h</Typography>
        </Box>
        <Stack spacing={0.25} sx={{ px: 1, pb: 1 }}>
          {route.checkpoints.map((cp, i) => (
            <Row key={cp.index} cp={cp} active={cp.index === activeIndex} onSelect={onSelect} isLast={i === route.checkpoints.length - 1} />
          ))}
        </Stack>
      </Box>
    </motion.div>
  );
}
