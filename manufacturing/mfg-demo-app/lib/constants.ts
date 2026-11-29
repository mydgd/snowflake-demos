/** App title — displayed in the nav header and browser tab */
export const APP_TITLE = 'Snow Factory Control Tower';

/** Path to the logo in /public (used in the header and as favicon) */
export const LOGO_SRC = '/icon.svg';

/** Fully qualified schema holding all demo objects. */
export const SCHEMA = 'DEMO.MANUFACTURING';

/** Pages, shown in the header nav. */
export const NAV_ITEMS: { label: string; href: string }[] = [
  { label: 'Command Center', href: '/' },
  { label: 'Production', href: '/production' },
  { label: 'Maintenance', href: '/maintenance' },
  { label: 'Predictive', href: '/predictive' },
  { label: 'Forecast Lab', href: '/forecast' },
  { label: 'Digital Twin', href: '/twin' },
  { label: 'CoWork', href: '/assistant' },
];

/** Kept empty: no command palette in this demo. */
export const EXAMPLE_PROMPTS: string[] = [];
