/**
 * The airport dynamic tables default to a 1 day target lag; the app keeps them fresh by
 * refreshing them while a user has the page open (components/snw/dt-refresher.tsx).
 * Fixed names only: no request input reaches the SQL.
 */
export const DYNAMIC_TABLES = [
  'DEMO.AIRPORT.DT_OTP',
  'DEMO.AIRPORT.DT_GATE_UTILIZATION',
  'DEMO.AIRPORT.DT_BAG_KPIS',
  'DEMO.AIRPORT.DT_ZONE_THROUGHPUT',
] as const;

/**
 * Advances the replay clock one tick and reveals the next flights / bag scans. The SNW_REPLAY
 * task stays suspended, so the replay only moves while someone has the app open.
 */
export const REPLAY_TICK_SQL = 'CALL DEMO.AIRPORT.SNW_REPLAY_TICK()';

/** Minimum gap between refreshes across all tabs and users of this server process. */
export const MIN_INTERVAL_MS = 30_000;
