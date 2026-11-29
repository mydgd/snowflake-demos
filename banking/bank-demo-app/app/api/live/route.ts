/**
 * Live banking feed.
 *   POST /api/live  — generates a fresh batch of card/ATM/transfer + branch sensor events (SP_STREAM_BANKING_EVENTS), then returns the feed.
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
    rows(`SELECT COUNT(*) txns, COALESCE(SUM(amount_try),0) revenue, COUNT_IF(is_flagged) flagged,
            COALESCE(DIV0(SUM(amount_try),COUNT(*)),0) avg_ticket, COALESCE(SUM(IFF(txn_type='ATM Withdrawal',amount_try,0)),0) atm_cash,
            TO_CHAR(MAX(event_ts),'YYYY-MM-DD"T"HH24:MI:SS') last_event
          FROM DEMO.BANKING.LIVE_TRANSACTIONS WHERE event_ts >= DATEADD(hour,-24,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`),
    rows(`SELECT TO_CHAR(DATE_TRUNC('minute',event_ts),'HH24:MI') minute, SUM(amount_try) revenue, COUNT(*) txns, COUNT_IF(is_flagged) flagged
          FROM DEMO.BANKING.LIVE_TRANSACTIONS WHERE event_ts >= DATEADD(minute,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)
          GROUP BY 1 ORDER BY 1`),
    rows(`SELECT t.txn_id, TO_CHAR(t.event_ts,'HH24:MI:SS') ts, b.city, t.txn_type, t.merchant_category, t.amount_try revenue, t.channel,
            t.is_flagged, t.fraud_score
          FROM DEMO.BANKING.LIVE_TRANSACTIONS t JOIN DEMO.BANKING.BRANCHES b ON b.branch_id = t.branch_id
          ORDER BY t.event_ts DESC LIMIT 14`),
    rows(`SELECT channel, SUM(amount_try) revenue FROM DEMO.BANKING.LIVE_TRANSACTIONS
          WHERE event_ts >= DATEADD(hour,-24,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1 ORDER BY 2 DESC`),
    rows(`SELECT z.branch_id, b.city, b.branch_name, z.zone_id, zn.zone_name, z.alert, TO_CHAR(z.event_ts,'HH24:MI:SS') ts
          FROM DEMO.BANKING.LIVE_ZONE_SENSORS z JOIN DEMO.BANKING.BRANCHES b ON b.branch_id = z.branch_id
          JOIN DEMO.BANKING.BRANCH_ZONES zn ON zn.branch_id=z.branch_id AND zn.zone_id=z.zone_id
          WHERE z.event_ts = (SELECT MAX(event_ts) FROM DEMO.BANKING.LIVE_ZONE_SENSORS) AND z.alert IS NOT NULL
          ORDER BY IFF(z.alert ILIKE 'Fraud%',0,IFF(z.alert ILIKE 'ATM%',1,IFF(z.alert ILIKE 'Vault%',2,3))), b.city LIMIT 12`),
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
        .query('CALL DEMO.BANKING.SP_STREAM_BANKING_EVENTS(?)', { binds: [n] } as never)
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
