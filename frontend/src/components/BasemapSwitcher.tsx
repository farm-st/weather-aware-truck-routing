import { ToggleButton, ToggleButtonGroup, Tooltip } from '@mui/material';
import LightModeRoundedIcon from '@mui/icons-material/LightModeRounded';
import DarkModeRoundedIcon from '@mui/icons-material/DarkModeRounded';
import MapRoundedIcon from '@mui/icons-material/MapRounded';
import { BASEMAPS, type Basemap } from '../lib/basemaps';
import { glass } from '../theme';

const ICONS: Record<Basemap, React.ReactNode> = {
  light: <LightModeRoundedIcon fontSize="small" />,
  dark: <DarkModeRoundedIcon fontSize="small" />,
  streets: <MapRoundedIcon fontSize="small" />,
};

export function BasemapSwitcher({ value, onChange }: { value: Basemap; onChange: (b: Basemap) => void }) {
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={value}
      onChange={(_, v) => v && onChange(v)}
      aria-label="Map style"
      sx={{ ...glass, borderRadius: '12px', p: '3px' }}
    >
      {(Object.keys(BASEMAPS) as Basemap[]).map((key) => (
        <Tooltip key={key} title={`${BASEMAPS[key].label} map`}>
          <ToggleButton value={key} aria-label={`${BASEMAPS[key].label} map`} sx={{ px: 1 }}>
            {ICONS[key]}
          </ToggleButton>
        </Tooltip>
      ))}
    </ToggleButtonGroup>
  );
}
