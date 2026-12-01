/** Operations: hub capacity status, forecast-driven linehaul plan, 180-day utilisation trend, recent bookings. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [hubs, plan, trend, bookings] = await Promise.all([
      rows(`SELECT hub_id, hub_code, hub_name, city, country, region, capacity_status, projected_utilisation, sort_capacity_daily,
              parcels_expected_tomorrow, backlog_parcels, dock_doors, docks_occupied, trucks_available, drivers_available, truck_gap, revenue_at_risk_eur
            FROM DEMO.LOGISTICS.V_HUB_CAPACITY_STATUS ORDER BY projected_utilisation DESC`),
      rows(`SELECT p.lane_id, p.lane_code, p.corridor, p.region, p.distance_km, p.daily_parcels_recent, p.daily_parcels_fc, p.growth_pct,
              p.departures_required, p.departures_contracted, p.extra_trucks_needed, p.est_cost_eur, p.priority,
              (SELECT COUNT(*) FROM DEMO.LOGISTICS.LINEHAUL_BOOKINGS b WHERE b.lane_id=p.lane_id
                 AND b.created_at > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)) booked
            FROM DEMO.LOGISTICS.LINEHAUL_PLAN p ORDER BY p.extra_trucks_needed DESC`),
      rows(`SELECT TO_CHAR(h.date_day,'YYYY-MM-DD') d, AVG(h.sort_utilisation) utilisation, SUM(h.backlog_parcels) backlog, SUM(h.late_linehauls) late
            FROM DEMO.LOGISTICS.HUB_CAPACITY_HISTORY h GROUP BY 1 ORDER BY 1`),
      rows(`SELECT b.booking_id, TO_CHAR(b.created_at,'YYYY-MM-DD HH24:MI') created, l.lane_code, b.action_type, b.trucks, b.est_cost_eur, b.status
            FROM DEMO.LOGISTICS.LINEHAUL_BOOKINGS b JOIN DEMO.LOGISTICS.LANES l USING(lane_id) ORDER BY b.created_at DESC LIMIT 12`),
    ]);
    return Response.json({ hubs, plan, trend, bookings });
  } catch (e) {
    return errorResponse(e, 'operations');
  }
}
