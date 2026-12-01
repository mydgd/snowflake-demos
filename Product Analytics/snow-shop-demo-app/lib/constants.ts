/** App title — displayed in the nav header and browser tab */
export const APP_TITLE = 'Snow Shop Product Analytics';

/** Path to the logo in /public (used in the header and as favicon) */
export const LOGO_SRC = '/icon.svg';

/** Fully qualified schema holding all demo objects. */
export const SCHEMA = 'DEMO.PRODUCT_ANALYTICS';

/** Pages, shown in the header nav. */
export const NAV_ITEMS: { label: string; href: string }[] = [
  { label: 'Command Center', href: '/' },
  { label: 'Analytics', href: '/analytics' },
  { label: 'Metric Tree', href: '/tree' },
  { label: 'User Flows', href: '/flows' },
  { label: 'Operations', href: '/operations' },
  { label: 'Forecast Lab', href: '/forecast' },
  { label: 'CoWork', href: '/assistant' },
];

/** Kept empty: no command palette in this demo. */
export const EXAMPLE_PROMPTS: string[] = [];
