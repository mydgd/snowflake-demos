/**
 * Server-only helpers for the SnowPort routes: a typed query wrapper, the replay clock,
 * and error mapping that keeps Snowflake's message in the server log only.
 */
import { isSarError } from '@snowflake/sar-sdk';
import { snowflake } from '@/lib/snowflake';

export type Row = Record<string, string | null>;

export async function q<T = Row>(sql: string, binds: (string | number | null)[] = []): Promise<T[]> {
  const { rows } = await snowflake.query<T>(sql, binds.length ? { binds } : undefined);
  return rows;
}

/** Current replay time (SIM_TS) as "YYYY-MM-DDTHH:MI:SS", plus speed. */
export async function getClock(): Promise<{ simTs: string; speed: number; lastTick: string | null }> {
  const rows = await q<{ SIM_TS: string; SPEED_X: string; LAST_TICK: string | null }>(
    `SELECT TO_CHAR(SIM_TS, 'YYYY-MM-DD"T"HH24:MI:SS') AS SIM_TS, SPEED_X,
            TO_CHAR(LAST_TICK, 'YYYY-MM-DD"T"HH24:MI:SS') AS LAST_TICK
     FROM DEMO.AIRPORT.REPLAY_CLOCK LIMIT 1`,
  );
  const r = rows[0];
  if (!r) throw new Error('Replay clock is empty: CALL DEMO.AIRPORT.SNW_RESET_REPLAY()');
  return { simTs: r.SIM_TS, speed: Number(r.SPEED_X), lastTick: r.LAST_TICK };
}

/**
 * Resolve a requested scrub time (?t=) against the clock: never later than the clock
 * (future events are not revealed) and never before 05:00 of the replay day.
 */
export function clampToClock(requested: string | null, simTs: string): string {
  if (!requested || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(requested)) return simTs;
  const day = simTs.slice(0, 10);
  const min = `${day}T05:00:00`;
  const t = requested.length === 16 ? `${requested}:00` : requested;
  if (t > simTs) return simTs;
  if (t < min) return min;
  return t;
}

/** Snowflake BOOLEAN as returned by the SDK (true, 'true', 'TRUE' or 1). */
export const bool = (v: unknown): boolean => v === true || v === 1 || (typeof v === 'string' && ['true', '1'].includes(v.toLowerCase()));
export const n = (v: unknown): number => (v === null || v === undefined || v === '' ? 0 : Number(v));
export const nn = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

export function errorResponse(e: unknown, what: string): Response {
  console.error(new Date().toISOString(), `[${what}]`, e);
  const code = isSarError(e) ? e.details.errorCode : undefined;
  const message =
    code === '002003'
      ? 'A DEMO.AIRPORT object is missing or not visible to the app role.'
      : code === '003001'
        ? 'The app role does not have access to DEMO.AIRPORT.'
        : 'The query failed. Check the app log for details.';
  return Response.json({ error: message, code }, { status: 500 });
}
