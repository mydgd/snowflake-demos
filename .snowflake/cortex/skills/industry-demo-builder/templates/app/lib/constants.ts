/** App title — displayed in the nav header and browser tab */
export const APP_TITLE = 'Snow Mart Control Tower';

/** Path to the logo in /public (used in the header and as favicon) */
export const LOGO_SRC = '/icon.svg';

/** Fully qualified schema holding all demo objects. */
export const SCHEMA = 'DEMO.RETAIL';

/** Pages, shown in the header nav and the ⌘K palette. */
export const NAV_ITEMS: { label: string; href: string }[] = [
  { label: 'Command Center', href: '/' },
  { label: 'Sales', href: '/sales' },
  { label: 'Stock', href: '/inventory' },
  { label: 'Forecast Lab', href: '/forecast' },
  { label: 'Digital Twin', href: '/twin' },
  { label: 'CoWork', href: '/assistant' },
];

/** Kept empty: the demo prompt group in the command palette is hidden. */
export const EXAMPLE_PROMPTS: string[] = [];
