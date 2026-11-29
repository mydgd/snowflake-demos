/**
 * Live DXB feed.
 *   POST /api/live  — generates a fresh batch of passenger scans + terminal sensor readings (SP_STREAM_FALCON_EVENTS), then returns the feed.
 *   GET  /api/live  — returns the feed without generating events.
 * The browser only POSTs while the app is open and live mode is on; POSTs are throttled
 * server-side so several open tabs don't multiply warehouse work.
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const MIN_TICK_MS = 4000;
const g = globalThis as typeof globalThis & { lastTick?: number; tickInFlight?: boolean };
const NOW = 'CURRENT_TIMESTAMP()::TIMESTAMP_NTZ';

async function feed() {
  const [totals, perMinute, recent, scanMix, alerts, zones] = await Promise.all([
    rows(`SELECT COUNT_IF(scan_type='BOOKING') bookings, COALESCE(SUM(revenue_usd),0) revenue,
            COALESCE(SUM(IFF(scan_type='BOOKING',pax,0)),0) booked_pax, COUNT_IF(scan_type='BOARDING') boarded,
            COUNT_IF(scan_type='BAG') bags, COUNT_IF(scan_type='SECURITY') security, COUNT(*) scans,
            TO_CHAR(MAX(event_ts),'YYYY-MM-DD"T"HH24:MI:SS') last_event
          FROM DEMO.AIRLINE.LIVE_SCANS WHERE event_ts >= DATEADD(hour,-24,${NOW})`),
    rows(`SELECT TO_CHAR(DATE_TRUNC('minute',event_ts),'HH24:MI') minute, SUM(revenue_usd) revenue, COUNT(*) scans
          FROM DEMO.AIRLINE.LIVE_SCANS WHERE event_ts >= DATEADD(minute,-30,${NOW}) GROUP BY 1 ORDER BY 1`),
    rows(`SELECT s.scan_id, TO_CHAR(s.event_ts,'HH24:MI:SS') ts, s.flight_no, f.route_code, r.dest_city, s.gate_id, s.scan_type, s.cabin_code, s.pax, s.revenue_usd
          FROM DEMO.AIRLINE.LIVE_SCANS s JOIN DEMO.AIRLINE.FLIGHT_SCHEDULE f USING(flight_no) JOIN DEMO.AIRLINE.ROUTES r ON r.route_id=f.route_id
          ORDER BY s.event_ts DESC LIMIT 14`),
    rows(`SELECT scan_type, COUNT(*) n FROM DEMO.AIRLINE.LIVE_SCANS WHERE event_ts >= DATEADD(hour,-24,${NOW}) GROUP BY 1 ORDER BY 2 DESC`),
    rows(`SELECT s.zone_id, z.zone_name, s.alert, TO_CHAR(s.event_ts,'HH24:MI:SS') ts
          FROM DEMO.AIRLINE.LIVE_ZONE_SENSORS s JOIN DEMO.AIRLINE.TERMINAL_ZONES z USING(zone_id)
          WHERE s.event_ts >= DATEADD(minute,-10,${NOW}) AND s.alert IS NOT NULL
          QUALIFY ROW_NUMBER() OVER (PARTITION BY s.zone_id, s.alert ORDER BY s.event_ts DESC)=1
          ORDER BY s.event_ts DESC LIMIT 10`),
    rows(`SELECT zone_id, occupancy, occupancy_pct, queue_min, belt_load_pct, alert FROM DEMO.AIRLINE.LIVE_ZONE_SENSORS
          WHERE event_ts = (SELECT MAX(event_ts) FROM DEMO.AIRLINE.LIVE_ZONE_SENSORS)`),
  ]);
  return { totals: totals[0] ?? null, perMinute, recent, scanMix, alerts, zones, serverTime: new Date().toISOString() };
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
      // 20–45 scans per tick; the batch runs in the background so the response isn't held up.
      const n = 20 + Math.floor(Math.random() * 26);
      snowflake
        .query('CALL DEMO.AIRLINE.SP_STREAM_FALCON_EVENTS(?)', { binds: [n] } as never)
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
