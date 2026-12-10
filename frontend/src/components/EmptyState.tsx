import { Box, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { motion } from 'motion/react';
import AltRouteRoundedIcon from '@mui/icons-material/AltRouteRounded';
import ThunderstormRoundedIcon from '@mui/icons-material/ThunderstormRounded';
import ScaleRoundedIcon from '@mui/icons-material/ScaleRounded';
import LayersRoundedIcon from '@mui/icons-material/LayersRounded';
import { BRAND } from '../theme';

const FEATURES = [
  { icon: AltRouteRoundedIcon, title: '3 route options', text: 'Distinct corridors from OSRM, timed at truck speed.' },
  { icon: ThunderstormRoundedIcon, title: 'Forecast at your ETA', text: 'Wind, rain and snow when the truck actually gets there.' },
  { icon: ScaleRoundedIcon, title: 'Load-aware risk', text: 'Heavy loads escalate risk in high winds.' },
  { icon: LayersRoundedIcon, title: '48 h corridor heatmap', text: 'Scrub or play the forecast along the trip.' },
];

export function EmptyState() {
  return (
    <Stack spacing={1}>
      <Typography variant="overline" sx={{ color: 'text.secondary' }}>How it works</Typography>
      {FEATURES.map(({ icon: Icon, title, text }, i) => (
        <motion.div key={title} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.07 }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', p: 1.25, borderRadius: '14px', bgcolor: 'rgba(255,255,255,0.7)', border: '1px solid', borderColor: 'divider' }}>
            <Box sx={{ width: 36, height: 36, borderRadius: '10px', display: 'grid', placeItems: 'center', flexShrink: 0, color: BRAND.primary, bgcolor: alpha(BRAND.accent, 0.14) }}>
              <Icon fontSize="small" />
            </Box>
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>{title}</Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>{text}</Typography>
            </Box>
          </Stack>
        </motion.div>
      ))}
    </Stack>
  );
}
