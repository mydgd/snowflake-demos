/** App title — displayed in the nav header and browser tab */
export const APP_TITLE = 'Falcon Airways Ops Center';

/** Path to the logo in /public (used in the header and as favicon) */
export const LOGO_SRC = '/icon.svg';

/** Fully qualified schema holding all demo objects. */
export const SCHEMA = 'DEMO.AIRLINE';

/** Pages, shown in the header nav. */
export const NAV_ITEMS: { label: string; href: string }[] = [
  { label: 'Command Center', href: '/' },
  { label: 'Network', href: '/network' },
  { label: 'Operations', href: '/ops' },
  { label: 'Forecast Lab', href: '/forecast' },
  { label: 'Digital Twin', href: '/twin' },
  { label: 'CoWork', href: '/assistant' },
];

export const EXAMPLE_PROMPTS: string[] = [];
