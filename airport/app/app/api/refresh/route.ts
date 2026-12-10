import { errorResponse } from '@/lib/airport';
import { DYNAMIC_TABLES, MIN_INTERVAL_MS, REPLAY_TICK_SQL } from '@/lib/dynamic-tables';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const state = globalThis as typeof globalThis & { snwLastRefresh?: number };

export async function POST() {
  const now = Date.now();
  const last = state.snwLastRefresh ?? 0;
  if (now - last < MIN_INTERVAL_MS) {
    return Response.json({ refreshed: false, at: new Date(last).toISOString() });
  }
  // Claim the slot before awaiting so concurrent requests are throttled too.
  state.snwLastRefresh = now;
  try {
    // Owner's rights: viewers need neither OPERATE on the dynamic tables nor USAGE on the
    // procedure. Tick first so the refresh picks up the rows it reveals.
    await snowflake.query(REPLAY_TICK_SQL);
    await Promise.all(DYNAMIC_TABLES.map((dt) => snowflake.query(`ALTER DYNAMIC TABLE ${dt} REFRESH`)));
    return Response.json({ refreshed: true, at: new Date(now).toISOString() });
  } catch (e) {
    state.snwLastRefresh = last;
    return errorResponse(e, 'refresh');
  }
}
