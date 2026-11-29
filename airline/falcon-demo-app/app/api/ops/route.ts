/** Operations: departures board with conflicts/delays, gate states, crew coverage (next 14 d), capacity plan queue, actions log. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [board, gates, crew, plan, actions, security] = await Promise.all([
      rows(`SELECT flight_no, direction, route_code, dest_city, aircraft_type, gate_id, TO_CHAR(sched_ts,'HH24:MI') std, TO_CHAR(est_ts,'HH24:MI') etd,
              delay_min, pax_booked, seats, status, gate_conflict
            FROM DEMO.AIRLINE.V_FLIGHT_STATUS
            WHERE est_ts >= DATEADD(minute,-30,now_ts) AND est_ts <= DATEADD(hour,8,now_ts)
            ORDER BY gate_conflict DESC, est_ts LIMIT 40`),
      rows(`SELECT concourse, gate_state, COUNT(*) n FROM DEMO.AIRLINE.V_GATE_STATUS GROUP BY 1,2 ORDER BY 1,2`),
      rows(`SELECT TO_CHAR(date_day,'YYYY-MM-DD') d, crew_rank, required, available, standby, sick, gap_before_standby, gap_after_standby, coverage_status
            FROM DEMO.AIRLINE.V_CREW_STATUS WHERE date_day >= CURRENT_DATE() ORDER BY 1,2`),
      rows(`SELECT p.route_code, p.dest_city, p.region, p.aircraft_type, p.cabin_code, p.seats_per_day, p.forecast_daily_demand, p.forecast_load_factor,
              p.spill_pax_30d, p.recommended_action, p.priority,
              a.n IS NOT NULL submitted
            FROM DEMO.AIRLINE.CAPACITY_PLAN p
            LEFT JOIN (SELECT route_code, from_value, COUNT(*) n FROM DEMO.AIRLINE.OPS_ACTIONS
                       WHERE action_type='CAPACITY' AND created_at >= DATEADD(day,-7,CURRENT_TIMESTAMP()) GROUP BY 1,2) a
              ON a.route_code=p.route_code AND a.from_value=p.cabin_code
            WHERE p.priority <> 'OK'
            ORDER BY IFF(p.priority='URGENT',0,1), p.spill_pax_30d DESC, p.forecast_load_factor DESC LIMIT 30`),
      rows(`SELECT action_type, flight_no, route_code, from_value, to_value, detail, status, TO_CHAR(created_at,'YYYY-MM-DD HH24:MI') created
            FROM DEMO.AIRLINE.OPS_ACTIONS ORDER BY created_at DESC LIMIT 12`),
      rows(`SELECT hr, AVG(IFF(terminal='T3',avg_security_wait_min,NULL)) t3, AVG(IFF(terminal='T1',avg_security_wait_min,NULL)) t1
            FROM DEMO.AIRLINE.HOURLY_TERMINAL_PAX WHERE date_day >= DATEADD(day,-7,CURRENT_DATE()) GROUP BY 1 ORDER BY 1`),
    ]);
    return Response.json({ board, gates, crew, plan, actions, security });
  } catch (e) {
    return errorResponse(e, 'ops');
  }
}
