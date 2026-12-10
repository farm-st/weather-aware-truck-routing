import { useEffect, useState } from 'react';
import { Box, Skeleton, Stack, Typography } from '@mui/material';
import { motion } from 'motion/react';
import LocalShippingRoundedIcon from '@mui/icons-material/LocalShippingRounded';
import { BRAND } from '../theme';

// The stages the backend runs for every plan (see planner.plan_trip).
const STAGES = [
  'Finding 3 route options',
  'Timing each checkpoint for a truck',
  'Fetching the forecast at every ETA',
  'Applying risk thresholds & load rules',
  'Ranking routes by safety',
];

/** Animated placeholder shown while /api/plan is running. */
export function PlanningLoader() {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), 1400);
    return () => window.clearInterval(id);
  }, []);

  return (
    <Stack spacing={1.25}>
      <Box sx={{ p: 2, borderRadius: '16px', color: '#fff', background: BRAND.gradient, overflow: 'hidden', position: 'relative' }}>
        {/* road with a driving truck */}
        <Box sx={{ position: 'relative', height: 34, mb: 1.5 }}>
          <Box sx={{ position: 'absolute', left: 0, right: 0, top: 26, borderTop: '2px dashed rgba(255,255,255,0.35)' }} />
          <motion.div
            // Full-width track moved by transform (GPU) rather than `left` (layout).
            style={{ position: 'absolute', top: 2, left: 0, width: '100%' }}
            animate={{ x: ['-4%', '90%'] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut', repeatType: 'mirror' }}
          >
            <LocalShippingRoundedIcon sx={{ fontSize: 28, filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.3))' }} />
          </motion.div>
        </Box>
        <Box sx={{ height: 24, position: 'relative' }}>
          <motion.div key={stage} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
            <Typography variant="subtitle1">{STAGES[stage]}…</Typography>
          </motion.div>
        </Box>
        <Stack direction="row" spacing={0.5} sx={{ mt: 1.25 }}>
          {STAGES.map((s, i) => (
            <Box key={s} sx={{ flex: 1, height: 4, borderRadius: 2, bgcolor: 'rgba(255,255,255,0.2)', overflow: 'hidden' }}>
              <motion.div
                style={{ height: '100%', background: '#5eead4', transformOrigin: 'left' }}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: i <= stage ? 1 : 0 }}
                transition={{ duration: 0.5 }}
              />
            </Box>
          ))}
        </Stack>
      </Box>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} variant="rounded" height={128} sx={{ borderRadius: '14px' }} />
      ))}
    </Stack>
  );
}
