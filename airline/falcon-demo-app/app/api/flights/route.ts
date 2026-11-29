/** Today's DXB flight board with live, time-driven status (V_FLIGHT_STATUS). */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const flights = await rows(`SELECT flight_no, direction, route_code, dest_iata, dest_city, region, aircraft_type, gate_id,
        TO_CHAR(sched_ts,'HH24:MI') std, TO_CHAR(est_ts,'HH24:MI') etd, TO_CHAR(est_ts,'YYYY-MM-DD"T"HH24:MI:SS') est_iso,
        delay_min, pax_booked, seats, bags, status, ROUND(route_progress,4) progress, gate_conflict, dest_lat, dest_lon, block_hours
      FROM DEMO.AIRLINE.V_FLIGHT_STATUS ORDER BY est_ts`);
    return Response.json({ flights });
  } catch (e) {
    return errorResponse(e, 'flights');
  }
}
