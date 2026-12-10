export type Basemap = 'light' | 'dark' | 'streets';

/** Free vector basemaps (no API key). */
export const BASEMAPS: Record<Basemap, { label: string; url: string }> = {
  light: { label: 'Light', url: import.meta.env.VITE_MAP_STYLE_URL ?? 'https://tiles.openfreemap.org/styles/positron' },
  dark: { label: 'Dark', url: 'https://tiles.openfreemap.org/styles/dark' },
  streets: { label: 'Streets', url: 'https://tiles.openfreemap.org/styles/liberty' },
};
