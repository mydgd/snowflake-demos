/**
 * Live network feed.
 *   POST /api/live  — generates a fresh batch of parcel scans, truck GPS moves and hub sensor readings
 *                     (SP_STREAM_LOGISTICS_EVENTS), then returns the feed.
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
  const [totals, perMinute, recent, scanTypes, alerts, trucks, fleet] = await Promise.all([
    rows(`SELECT COUNT(*) scans, COALESCE(SUM(parcels),0) parcels, COALESCE(SUM(revenue_eur),0) revenue,
            COUNT_IF(scan_type='Exception') exceptions, TO_CHAR(MAX(event_ts),'YYYY-MM-DD"T"HH24:MI:SS') last_event
          FROM DEMO.LOGISTICS.LIVE_SCANS WHERE event_ts >= DATEADD(hour,-24,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`),
    rows(`SELECT TO_CHAR(DATE_TRUNC('minute',event_ts),'HH24:MI') minute, SUM(parcels) parcels, SUM(revenue_eur) revenue
          FROM DEMO.LOGISTICS.LIVE_SCANS WHERE event_ts >= DATEADD(minute,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)
          GROUP BY 1 ORDER BY 1`),
    rows(`SELECT s.scan_id, TO_CHAR(s.event_ts,'HH24:MI:SS') ts, h.city, l.lane_code, s.service_level, s.segment, s.parcels, s.revenue_eur, s.scan_type
          FROM DEMO.LOGISTICS.LIVE_SCANS s JOIN DEMO.LOGISTICS.HUBS h USING(hub_id) JOIN DEMO.LOGISTICS.LANES l USING(lane_id)
          ORDER BY s.event_ts DESC LIMIT 14`),
    rows(`SELECT scan_type, SUM(parcels) parcels FROM DEMO.LOGISTICS.LIVE_SCANS
          WHERE event_ts >= DATEADD(hour,-24,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1 ORDER BY 2 DESC`),
    rows(`SELECT z.hub_id, h.city, z.zone_id, zn.zone_name, z.alert, TO_CHAR(z.event_ts,'HH24:MI:SS') ts
          FROM DEMO.LOGISTICS.LIVE_ZONE_SENSORS z JOIN DEMO.LOGISTICS.HUBS h USING(hub_id)
          JOIN DEMO.LOGISTICS.HUB_ZONES zn ON zn.hub_id=z.hub_id AND zn.zone_id=z.zone_id
          WHERE z.event_ts = (SELECT MAX(event_ts) FROM DEMO.LOGISTICS.LIVE_ZONE_SENSORS) AND z.alert IS NOT NULL
          ORDER BY IFF(z.alert ILIKE 'Cold%',0,IFF(z.alert ILIKE 'Sorter%',1,2)), h.city LIMIT 12`),
    rows(`SELECT truck_id, plate, truck_type, status, delay_min, lane_code, origin_city, dest_city, lat, lon, ROUND(progress,3) progress
          FROM DEMO.LOGISTICS.V_FLEET_POSITIONS`),
    rows(`SELECT COUNT(*) trucks, COUNT_IF(status='En route') en_route, COUNT_IF(status='Delayed') delayed,
            COUNT_IF(status IN ('Loading','Unloading')) at_dock FROM DEMO.LOGISTICS.FLEET`),
  ]);
  return { totals: totals[0] ?? null, perMinute, recent, scanTypes, alerts, trucks, fleet: fleet[0] ?? null, serverTime: new Date().toISOString() };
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
      // 15–35 scan events per tick. The batch runs in the background so the response isn't held up;
      // its rows show on the next poll.
      const n = 15 + Math.floor(Math.random() * 21);
      snowflake
        .query('CALL DEMO.LOGISTICS.SP_STREAM_LOGISTICS_EVENTS(?)', { binds: [n] } as never)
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
