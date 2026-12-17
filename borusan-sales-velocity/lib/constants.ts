/** App title, used for the page title and the browser tab. */
export const APP_TITLE = 'Borusan Oto | Satış Portalı';

/**
 * Theme for a first-time visitor: 'system' follows the OS; 'light' or 'dark' sets the
 * app's designed default. The theme toggle still lets each viewer override it.
 */
export const DEFAULT_THEME: 'system' | 'light' | 'dark' = 'dark';

/** Path to the app icon in /public (favicon and the app's `icon` manifest field). */
export const LOGO_SRC = '/icon.svg';

/** Every query in this app reads this schema (owner's rights). */
export const DS = 'CUSTOM_DEMOS.BORUSAN_OTOMOTIV';

/** Last snapshot day in the dataset. */
export const AS_OF = '2026-12-15';

export const BORUSAN_BRANDS = ['BMW', 'MINI', 'LAND ROVER', 'JAGUAR'] as const;
