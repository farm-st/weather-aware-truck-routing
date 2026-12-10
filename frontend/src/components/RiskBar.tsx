import { Box, Tooltip } from '@mui/material';
import { motion } from 'motion/react';
import type { RiskSegment } from '../api/types';
import { formatMiles } from '../lib/format';
import { riskColor, riskLabel } from '../lib/risk';

/** Linear strip of the route from origin (left) to destination (right), coloured by risk. */
export function RiskBar({ segments, totalMiles, height = 8, delay = 0 }: { segments: RiskSegment[]; totalMiles: number; height?: number; delay?: number }) {
  return (
    <Box sx={{ height, borderRadius: height / 2, overflow: 'hidden', bgcolor: 'action.hover' }}>
      <motion.div
        style={{ display: 'flex', height: '100%', transformOrigin: 'left center' }}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
      >
        {segments.map((seg) => (
          <Tooltip
            key={`${seg.start_mile}-${seg.end_mile}`}
            title={`${riskLabel(seg.level)} · mi ${seg.start_mile.toFixed(0)}–${seg.end_mile.toFixed(0)} (${formatMiles(seg.end_mile - seg.start_mile)})`}
            disableInteractive
          >
            <Box sx={{ flexGrow: (seg.end_mile - seg.start_mile) / totalMiles, flexBasis: 0, bgcolor: riskColor(seg.level), minWidth: 2 }} />
          </Tooltip>
        ))}
      </motion.div>
    </Box>
  );
}
