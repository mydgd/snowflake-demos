/**
 * Live game feed.
 *   POST /api/live  — generates a fresh batch of device events + server snapshots (SP_STREAM_GAME_EVENTS), then returns the feed.
 *   GET  /api/live  — returns the feed without generating events.
 * The browser only POSTs while the app is open and live mode is on; POSTs are throttled
 * server-side so several open tabs don't multiply warehouse work.
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const MIN_TICK_MS = 4000;
const g = globalThis as typeof globalThis & { lastTick?: number; tickInFlight?: boolean };
const S = 'DEMO.MOBILE_GAMING';

async function feed() {
  const [totals, perMinute, recent, servers, byEvent] = await Promise.all([
    rows(`SELECT COUNT(*) events, COALESCE(SUM(REVENUE_USD),0) revenue, COUNT_IF(EVENT_NAME='purchase') purchases,
            COUNT_IF(EVENT_NAME='app_crash') crashes, COUNT_IF(EVENT_NAME='session_start') sessions,
            COUNT(DISTINCT IFF(EVENT_TS >= DATEADD(minute,-5,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), PLAYER_ID, NULL)) active_5m,
            ROUND(AVG(FPS)) avg_fps, ROUND(AVG(LATENCY_MS)) avg_latency,
            TO_CHAR(MAX(EVENT_TS),'YYYY-MM-DD"T"HH24:MI:SS') last_event
          FROM ${S}.LIVE_GAME_EVENTS`),
    rows(`SELECT TO_CHAR(DATE_TRUNC('minute',EVENT_TS),'HH24:MI') minute, COUNT(*) events, COALESCE(SUM(REVENUE_USD),0) revenue,
            COUNT_IF(EVENT_NAME='app_crash') crashes
          FROM ${S}.LIVE_GAME_EVENTS WHERE EVENT_TS >= DATEADD(minute,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)
          GROUP BY 1 ORDER BY 1`),
    rows(`SELECT e.EVENT_ID event_id, TO_CHAR(e.EVENT_TS,'HH24:MI:SS') ts, t.TITLE_NAME title, e.EVENT_NAME event, e.PLATFORM platform,
            e.DEVICE_MODEL device, e.COUNTRY_CODE country, e.REVENUE_USD revenue, e.FPS fps, e.LATENCY_MS latency, e.LEVEL lvl
          FROM ${S}.LIVE_GAME_EVENTS e JOIN ${S}.TITLES t ON t.TITLE_ID = e.TITLE_ID
          ORDER BY e.EVENT_TS DESC LIMIT 14`),
    rows(`SELECT m.CLUSTER_ID cluster_id, c.CLUSTER_NAME cluster, m.REGION region, t.TITLE_NAME title, m.CCU ccu, m.CAPACITY_CCU capacity,
            m.UTILISATION_PCT util, m.P95_LATENCY_MS latency, m.CRASH_RATE_PCT crash, m.PAYMENT_ERROR_PCT payerr, m.ALERT alert,
            TO_CHAR(m.EVENT_TS,'HH24:MI:SS') ts
          FROM ${S}.LIVE_SERVER_METRICS m JOIN ${S}.SERVER_CLUSTERS c ON c.CLUSTER_ID = m.CLUSTER_ID JOIN ${S}.TITLES t ON t.TITLE_ID = m.TITLE_ID
          WHERE m.EVENT_TS = (SELECT MAX(EVENT_TS) FROM ${S}.LIVE_SERVER_METRICS)
          ORDER BY IFF(m.ALERT IS NOT NULL,0,1), m.UTILISATION_PCT DESC`),
    rows(`SELECT EVENT_NAME event, COUNT(*) n FROM ${S}.LIVE_GAME_EVENTS
          WHERE EVENT_TS >= DATEADD(minute,-15,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1 ORDER BY 2 DESC`),
  ]);
  return { totals: totals[0] ?? null, perMinute, recent, servers, byEvent, serverTime: new Date().toISOString() };
}

export async function GET() {
  try {
    return Response.json(await feed());
  } catch (e) {
    return errorResponse(e, 'live');
  }
}

export async function POST() {
  try {
    const now = Date.now();
    let generated = false;
    if (!g.tickInFlight && (!g.lastTick || now - g.lastTick >= MIN_TICK_MS)) {
      g.lastTick = now;
      g.tickInFlight = true;
      generated = true;
      // 40–120 device events per tick plus one health snapshot per server cluster. The batch runs in
      // the background so the response isn't held up; its rows show on the next poll.
      const n = 40 + Math.floor(Math.random() * 81);
      snowflake
        .query('CALL DEMO.MOBILE_GAMING.SP_STREAM_GAME_EVENTS(?)', { binds: [n] } as never)
        .catch((e) => console.error('stream batch error:', e))
        .finally(() => {
          g.tickInFlight = false;
        });
    }
    return Response.json({ ...(await feed()), generated });
  } catch (e) {
    return errorResponse(e, 'live tick');
  }
}
