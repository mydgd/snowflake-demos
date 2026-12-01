/**
 * Live store feed.
 *   POST /api/live  — generates a fresh batch of POS + sensor events (SP_STREAM_RETAIL_EVENTS), then returns the feed.
 *   GET  /api/live  — returns the feed without generating events.
 * The browser only POSTs while the app is open and live mode is on; POSTs are throttled
 * server-side so several open tabs don't multiply warehouse work.
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const MIN_TICK_MS = 4000;
const g = globalThis as typeof globalThis & { lastTick?: number; tickInFlight?: boolean };

async function feed() {
  const [totals, perMinute, recent, channels, alerts] = await Promise.all([
    rows(`SELECT COUNT(*) txns, COALESCE(SUM(revenue),0) revenue, COALESCE(SUM(units),0) units,
            COALESCE(DIV0(SUM(revenue),COUNT(*)),0) avg_basket, TO_CHAR(MAX(event_ts),'YYYY-MM-DD"T"HH24:MI:SS') last_event
          FROM DEMO.RETAIL.LIVE_TRANSACTIONS WHERE event_ts >= DATEADD(hour,-24,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`),
    rows(`SELECT TO_CHAR(DATE_TRUNC('minute',event_ts),'HH24:MI') minute, SUM(revenue) revenue, COUNT(*) txns
          FROM DEMO.RETAIL.LIVE_TRANSACTIONS WHERE event_ts >= DATEADD(minute,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)
          GROUP BY 1 ORDER BY 1`),
    rows(`SELECT t.txn_id, TO_CHAR(t.event_ts,'HH24:MI:SS') ts, s.city, p.product_name, p.category, t.units, t.revenue, t.channel, t.payment_type
          FROM DEMO.RETAIL.LIVE_TRANSACTIONS t JOIN DEMO.RETAIL.STORES s USING(store_id) JOIN DEMO.RETAIL.PRODUCTS p USING(product_id)
          ORDER BY t.event_ts DESC LIMIT 14`),
    rows(`SELECT channel, SUM(revenue) revenue FROM DEMO.RETAIL.LIVE_TRANSACTIONS
          WHERE event_ts >= DATEADD(hour,-24,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1 ORDER BY 2 DESC`),
    rows(`SELECT z.store_id, s.city, z.zone_id, zn.zone_name, z.alert, TO_CHAR(z.event_ts,'HH24:MI:SS') ts
          FROM DEMO.RETAIL.LIVE_ZONE_SENSORS z JOIN DEMO.RETAIL.STORES s USING(store_id)
          JOIN DEMO.RETAIL.STORE_ZONES zn ON zn.store_id=z.store_id AND zn.zone_id=z.zone_id
          WHERE z.event_ts = (SELECT MAX(event_ts) FROM DEMO.RETAIL.LIVE_ZONE_SENSORS) AND z.alert IS NOT NULL
          ORDER BY IFF(z.alert ILIKE 'Cooler%',0,IFF(z.alert ILIKE 'Long%',1,2)), s.city LIMIT 12`),
  ]);
  return { totals: totals[0] ?? null, perMinute, recent, channels, alerts, serverTime: new Date().toISOString() };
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
      // 15–35 transactions per tick keeps the feed lively without flooding it. The batch runs in
      // the background so the response isn't held up; its rows show on the next poll.
      const n = 15 + Math.floor(Math.random() * 21);
      snowflake
        .query('CALL DEMO.RETAIL.SP_STREAM_RETAIL_EVENTS(?)', { binds: [n] } as never)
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
