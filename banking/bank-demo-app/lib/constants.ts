/** App title — displayed in the nav header and browser tab */
export const APP_TITLE = 'Snow Bank Control Tower';

/** Path to the logo in /public (used in the header and as favicon) */
export const LOGO_SRC = '/icon.svg';

/** Fully qualified schema holding all demo objects. */
export const SCHEMA = 'DEMO.BANKING';

/** Pages, shown in the header nav. */
export const NAV_ITEMS: { label: string; href: string }[] = [
  { label: 'Command Center', href: '/' },
  { label: 'Performance', href: '/performance' },
  { label: 'ATM Cash', href: '/cash' },
  { label: 'Forecast Lab', href: '/forecast' },
  { label: 'ATM Map', href: '/twin' },
  { label: 'CoWork', href: '/assistant' },
];

/** Kept empty: no command palette in this demo. */
export const EXAMPLE_PROMPTS: string[] = [];
