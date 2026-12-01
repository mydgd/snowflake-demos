/** Hub digital twin: zone layout + latest sensors, 30-min sensor history, hub status, recent scans at the hub. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const hub = Math.min(12, Math.max(1, Math.trunc(Number(u.searchParams.get('hub') ?? 3)) || 3));
    const [hubs, zones, history, scans, status] = await Promise.all([
      rows(`SELECT hub_id, hub_code, city, country, hub_type FROM DEMO.LOGISTICS.HUBS ORDER BY hub_id`),
      rows(`SELECT z.zone_id, z.zone_name, z.zone_type, z.x, z.y, z.w, z.h, s.utilisation_pct, s.throughput_ph, s.queue_trucks, s.temperature_c, s.alert
            FROM DEMO.LOGISTICS.HUB_ZONES z LEFT JOIN DEMO.LOGISTICS.LIVE_ZONE_SENSORS s
              ON s.hub_id=z.hub_id AND s.zone_id=z.zone_id AND s.event_ts=(SELECT MAX(event_ts) FROM DEMO.LOGISTICS.LIVE_ZONE_SENSORS WHERE hub_id=?)
            WHERE z.hub_id=? ORDER BY z.zone_id`, [hub, hub]),
      rows(`SELECT TO_CHAR(event_ts,'HH24:MI:SS') ts, zone_id, utilisation_pct, throughput_ph, queue_trucks, temperature_c, alert
            FROM DEMO.LOGISTICS.LIVE_ZONE_SENSORS WHERE hub_id=? ORDER BY event_ts`, [hub]),
      rows(`SELECT TO_CHAR(s.event_ts,'HH24:MI:SS') ts, l.lane_code, s.service_level, s.segment, s.parcels, s.scan_type
            FROM DEMO.LOGISTICS.LIVE_SCANS s JOIN DEMO.LOGISTICS.LANES l USING(lane_id) WHERE s.hub_id=? ORDER BY s.event_ts DESC LIMIT 10`, [hub]),
      rows(`SELECT capacity_status, projected_utilisation, backlog_parcels, sort_capacity_daily, parcels_expected_tomorrow, dock_doors, docks_occupied,
              trucks_available, drivers_available, truck_gap, revenue_at_risk_eur FROM DEMO.LOGISTICS.V_HUB_CAPACITY_STATUS WHERE hub_id=?`, [hub]),
    ]);
    return Response.json({ hub, hubs, zones, history, scans, status: status[0] ?? null });
  } catch (e) {
    return errorResponse(e, 'twin');
  }
}
