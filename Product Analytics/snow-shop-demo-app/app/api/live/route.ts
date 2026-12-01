/**
 * Live shop feed.
 *   POST /api/live  — generates a fresh batch of clickstream events + service snapshots (SP_STREAM_SHOP_EVENTS), then returns the feed.
 *   GET  /api/live  — returns the feed without generating events.
 * The browser only POSTs while the app is open and live mode is on; POSTs are throttled
 * server-side so several open tabs don't multiply warehouse work.
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const MIN_TICK_MS = 4000;
const g = globalThis as typeof globalThis & { lastTick?: number; tickInFlight?: boolean };
const S = 'DEMO.PRODUCT_ANALYTICS';

async function feed() {
  const [totals, perMinute, recent, services, byEvent, byPlatform] = await Promise.all([
    rows(`SELECT COUNT(*) events, COALESCE(SUM(REVENUE_USD),0) revenue, COUNT_IF(EVENT_NAME='purchase') orders,
            COUNT_IF(EVENT_NAME='checkout_error') errors, COUNT_IF(EVENT_NAME='session_start') sessions,
            COUNT_IF(EVENT_NAME='add_to_cart') carts, COUNT_IF(EVENT_NAME='begin_checkout') checkouts,
            COUNT(DISTINCT IFF(EVENT_TS >= DATEADD(minute,-5,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), USER_ID, NULL)) active_5m,
            ROUND(AVG(LATENCY_MS)) avg_latency,
            TO_CHAR(MAX(EVENT_TS),'YYYY-MM-DD"T"HH24:MI:SS') last_event
          FROM ${S}.LIVE_SHOP_EVENTS`),
    rows(`SELECT TO_CHAR(DATE_TRUNC('minute',EVENT_TS),'HH24:MI') minute, COUNT(*) events, COALESCE(SUM(REVENUE_USD),0) revenue,
            COUNT_IF(EVENT_NAME='purchase') orders, COUNT_IF(EVENT_NAME='checkout_error') errors
          FROM ${S}.LIVE_SHOP_EVENTS WHERE EVENT_TS >= DATEADD(minute,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)
          GROUP BY 1 ORDER BY 1`),
    rows(`SELECT e.EVENT_ID event_id, TO_CHAR(e.EVENT_TS,'HH24:MI:SS') ts, e.EVENT_NAME event, e.PLATFORM platform,
            e.COUNTRY_CODE country, c.CHANNEL_NAME channel, e.CATEGORY category, p.PRODUCT_NAME product, e.REVENUE_USD revenue, e.LATENCY_MS latency
          FROM ${S}.LIVE_SHOP_EVENTS e LEFT JOIN ${S}.CHANNELS c ON c.CHANNEL_ID = e.CHANNEL_ID
            LEFT JOIN ${S}.PRODUCTS p ON p.PRODUCT_ID = e.PRODUCT_ID
          ORDER BY e.EVENT_TS DESC LIMIT 14`),
    rows(`SELECT m.SERVICE_ID service_id, s.CLUSTER_NAME cluster, m.REGION region, m.SERVICE_NAME service, m.RPS rps, m.CAPACITY_RPS capacity,
            m.UTILISATION_PCT util, m.P95_LATENCY_MS latency, s.LATENCY_SLO_MS slo, m.ERROR_RATE_PCT errors, m.CONVERSION_PCT conversion,
            m.ALERT alert, TO_CHAR(m.EVENT_TS,'HH24:MI:SS') ts
          FROM ${S}.LIVE_SERVICE_METRICS m JOIN ${S}.PLATFORM_SERVICES s ON s.SERVICE_ID = m.SERVICE_ID
          WHERE m.EVENT_TS = (SELECT MAX(EVENT_TS) FROM ${S}.LIVE_SERVICE_METRICS)
          ORDER BY IFF(m.ALERT IS NOT NULL,0,1), m.UTILISATION_PCT DESC`),
    rows(`SELECT EVENT_NAME event, COUNT(*) n FROM ${S}.LIVE_SHOP_EVENTS
          WHERE EVENT_TS >= DATEADD(minute,-15,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1 ORDER BY 2 DESC`),
    rows(`SELECT PLATFORM platform, COUNT(*) events, COUNT_IF(EVENT_NAME='purchase') orders, COALESCE(SUM(REVENUE_USD),0) revenue
          FROM ${S}.LIVE_SHOP_EVENTS GROUP BY 1 ORDER BY 4 DESC`),
  ]);
  return { totals: totals[0] ?? null, perMinute, recent, services, byEvent, byPlatform, serverTime: new Date().toISOString() };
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
      // 40–120 clickstream events per tick plus one health snapshot per service × region. The batch runs in
      // the background so the response isn't held up; its rows show on the next poll.
      const n = 40 + Math.floor(Math.random() * 81);
      snowflake
        .query('CALL DEMO.PRODUCT_ANALYTICS.SP_STREAM_SHOP_EVENTS(?)', { binds: [n] } as never)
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
