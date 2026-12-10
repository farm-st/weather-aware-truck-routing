import { alpha, createTheme } from '@mui/material/styles';

const ink = '#0b2533';
export const BRAND = {
  deep: '#063a4f',
  primary: '#0a5a78',
  accent: '#14b8a6',
  gradient: 'linear-gradient(135deg, #063a4f 0%, #0a5a78 55%, #0f8f8a 100%)',
  glow: '0 8px 24px rgba(10, 90, 120, 0.35)',
};

export const DISPLAY_FONT = '"Plus Jakarta Sans Variable", "Inter Variable", system-ui, sans-serif';

/** Frosted-glass surface used by the floating panels over the map. */
export const glass = {
  bgcolor: 'rgba(255, 255, 255, 0.88)',
  backdropFilter: 'blur(12px) saturate(160%)',
  WebkitBackdropFilter: 'blur(12px) saturate(160%)',
  border: '1px solid rgba(255, 255, 255, 0.65)',
  boxShadow: '0 12px 40px rgba(8, 37, 51, 0.16), 0 2px 6px rgba(8, 37, 51, 0.06)',
} as const;

export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: BRAND.primary, dark: BRAND.deep, contrastText: '#fff' },
    secondary: { main: BRAND.accent },
    success: { main: '#16a34a' },
    background: { default: '#eef2f5', paper: '#ffffff' },
    text: { primary: ink, secondary: '#5a6b78' },
    divider: alpha(ink, 0.09),
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: '"Inter Variable", "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    h1: { fontFamily: DISPLAY_FONT, fontSize: '1.2rem', fontWeight: 800, letterSpacing: '-0.02em' },
    h2: { fontFamily: DISPLAY_FONT, fontSize: '1.05rem', fontWeight: 750, letterSpacing: '-0.01em' },
    h3: { fontFamily: DISPLAY_FONT, fontSize: '1.6rem', fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.1 },
    subtitle1: { fontFamily: DISPLAY_FONT, fontWeight: 700 },
    subtitle2: { fontWeight: 650 },
    overline: { fontWeight: 700, letterSpacing: '0.1em', fontSize: '0.66rem', lineHeight: 1.6 },
    button: { textTransform: 'none', fontWeight: 650, letterSpacing: 0 },
  },
  components: {
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { borderRadius: 12 } },
    },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: '#fff',
          borderRadius: 12,
          transition: 'box-shadow 150ms ease',
          '&.Mui-focused': { boxShadow: `0 0 0 4px ${alpha(BRAND.primary, 0.12)}` },
        },
        notchedOutline: { borderColor: alpha(ink, 0.12) },
      },
    },
    MuiToggleButtonGroup: {
      styleOverrides: { root: { backgroundColor: alpha(ink, 0.05), borderRadius: 10, padding: 2, gap: 2 } },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 650,
          border: 'none',
          borderRadius: '8px !important',
          paddingTop: 4,
          paddingBottom: 4,
          color: '#5a6b78',
          '&.Mui-selected': {
            backgroundColor: '#fff',
            color: BRAND.primary,
            boxShadow: '0 1px 3px rgba(8,37,51,0.15)',
            '&:hover': { backgroundColor: '#fff' },
          },
        },
      },
    },
    MuiChip: { styleOverrides: { root: { fontWeight: 650 } } },
    MuiTooltip: {
      defaultProps: { arrow: true },
      styleOverrides: { tooltip: { backgroundColor: ink, fontSize: 12, borderRadius: 8 }, arrow: { color: ink } },
    },
    MuiAlert: { styleOverrides: { root: { borderRadius: 12 } } },
  },
});
