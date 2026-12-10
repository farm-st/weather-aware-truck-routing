import { Alert, Box, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { motion } from 'motion/react';
import ShieldRoundedIcon from '@mui/icons-material/ShieldRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import type { PlanResponse } from '../api/types';
import { formatDuration, formatMiles } from '../lib/format';
import { riskColor, routeColor } from '../lib/risk';

function HeroStat({ label, value, dot }: { label: string; value: string; dot?: string }) {
  return (
    <Box sx={{ px: 1.25, py: 0.75, borderRadius: 2, bgcolor: 'rgba(255,255,255,0.14)', minWidth: 0 }}>
      <Typography variant="caption" sx={{ opacity: 0.8, display: 'block', fontSize: 11 }}>{label}</Typography>
      <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center' }}>
        {dot && <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: dot, boxShadow: '0 0 0 2px rgba(255,255,255,0.7)' }} />}
        <Typography variant="body2" noWrap sx={{ fontWeight: 750, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
      </Stack>
    </Box>
  );
}

export function RecommendationCard({ plan }: { plan: PlanResponse }) {
  const { recommendation, warnings } = plan;
  const route = plan.routes.find((r) => r.id === recommendation.route_id)!;
  const color = routeColor(route.id);
  const worst = route.risk.worst;

  return (
    <Stack spacing={1}>
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      >
        <Box
          sx={{
            position: 'relative', overflow: 'hidden', p: 2, borderRadius: '16px', color: '#fff',
            background: `linear-gradient(140deg, ${color} 0%, ${alpha(color, 0.86)} 45%, #063a4f 130%)`,
            boxShadow: `0 12px 30px ${alpha(color, 0.35)}`,
          }}
        >
          {/* decorative glow */}
          <Box sx={{ position: 'absolute', width: 180, height: 180, right: -60, top: -70, borderRadius: '50%', background: 'radial-gradient(circle, rgba(255,255,255,0.28), transparent 65%)' }} />
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
            <ShieldRoundedIcon sx={{ fontSize: 18, opacity: 0.9 }} />
            <Typography variant="overline" sx={{ opacity: 0.85 }}>Recommended route</Typography>
          </Stack>
          <Typography variant="h3">Route {route.id}</Typography>
          <Typography variant="body2" noWrap sx={{ opacity: 0.85, mb: 1.5 }} title={route.summary}>via {route.summary}</Typography>

          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 0.75, mb: 1.5 }}>
            <HeroStat label="Drive time" value={formatDuration(route.duration_seconds)} />
            <HeroStat label="Distance" value={formatMiles(route.distance_miles)} />
            <HeroStat label="Worst risk" value={worst?.label ?? 'n/a'} dot={riskColor(worst?.level)} />
          </Box>

          <Stack spacing={0.5}>
            {recommendation.reasons.map((reason, i) => (
              <motion.div
                key={reason}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.25 + i * 0.08 }}
              >
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'flex-start' }}>
                  <CheckRoundedIcon sx={{ fontSize: 16, mt: '2px', opacity: 0.9 }} />
                  <Typography variant="body2" sx={{ opacity: 0.95 }}>{reason}</Typography>
                </Stack>
              </motion.div>
            ))}
          </Stack>
        </Box>
      </motion.div>

      <Typography variant="caption" sx={{ color: 'text.secondary', px: 0.5 }}>
        Ranked by fewest No Travel → Severe → High miles, then lowest average risk, then shortest drive time.
      </Typography>

      {warnings.map((w) => (
        <motion.div key={w} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}>
          <Alert severity="warning" sx={{ py: 0.25 }}>{w}</Alert>
        </motion.div>
      ))}
    </Stack>
  );
}
