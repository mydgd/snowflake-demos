/** DXB digital twin: zones, gates with live state, latest + 30-minute sensor history, and the next departures per concourse. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [zones, gates, history, nextDeps] = await Promise.all([
      rows(`SELECT zone_id, zone_name, zone_type, terminal, x, y, w, h, capacity FROM DEMO.AIRLINE.TERMINAL_ZONES ORDER BY zone_id`),
      rows(`SELECT gate_id, concourse, zone_id, gx, gy, max_aircraft, flight_no, direction, route_code, TO_CHAR(est_ts,'HH24:MI') etd, status, pax_booked, gate_conflict, gate_state
            FROM DEMO.AIRLINE.V_GATE_STATUS ORDER BY gate_id`),
      rows(`SELECT TO_CHAR(event_ts,'HH24:MI:SS') ts, zone_id, occupancy, occupancy_pct, queue_min, belt_load_pct, alert
            FROM DEMO.AIRLINE.LIVE_ZONE_SENSORS WHERE event_ts >= DATEADD(minute,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) ORDER BY event_ts, zone_id`),
      rows(`SELECT g.zone_id, f.flight_no, f.route_code, f.dest_city, f.gate_id, TO_CHAR(f.est_ts,'HH24:MI') etd, f.status, f.delay_min, f.pax_booked
            FROM DEMO.AIRLINE.V_FLIGHT_STATUS f JOIN DEMO.AIRLINE.GATES g USING(gate_id)
            WHERE f.direction='DEP' AND f.est_ts >= DATEADD(minute,-20,f.now_ts) AND f.est_ts <= DATEADD(hour,4,f.now_ts)
            QUALIFY ROW_NUMBER() OVER (PARTITION BY g.zone_id ORDER BY f.est_ts) <= 6 ORDER BY f.est_ts`),
    ]);
    return Response.json({ zones, gates, history, nextDeps });
  } catch (e) {
    return errorResponse(e, 'twin');
  }
}
