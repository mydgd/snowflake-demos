/** Command Center: 30-day KPIs vs prior 30 days, daily revenue vs last year, per-route map data and today's hub summary. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const V = 'DEMO.AIRLINE.V_FLIGHTS_ENRICHED';

export async function GET() {
  try {
    const [kpis, trend, routes, today] = await Promise.all([
      rows(`SELECT
          SUM(IFF(date_day >= DATEADD(day,-30,CURRENT_DATE()), revenue_usd, 0)) rev,
          SUM(IFF(date_day <  DATEADD(day,-30,CURRENT_DATE()), revenue_usd, 0)) rev_prev,
          SUM(IFF(date_day >= DATEADD(day,-30,CURRENT_DATE()), pax, 0)) pax,
          SUM(IFF(date_day <  DATEADD(day,-30,CURRENT_DATE()), pax, 0)) pax_prev,
          DIV0(SUM(IFF(date_day >= DATEADD(day,-30,CURRENT_DATE()), pax, 0)), SUM(IFF(date_day >= DATEADD(day,-30,CURRENT_DATE()), seats, 0))) lf,
          DIV0(SUM(IFF(date_day <  DATEADD(day,-30,CURRENT_DATE()), pax, 0)), SUM(IFF(date_day <  DATEADD(day,-30,CURRENT_DATE()), seats, 0))) lf_prev,
          AVG(IFF(date_day >= DATEADD(day,-30,CURRENT_DATE()), otp_pct, NULL)) otp,
          AVG(IFF(date_day <  DATEADD(day,-30,CURRENT_DATE()), otp_pct, NULL)) otp_prev,
          SUM(IFF(date_day >= DATEADD(day,-30,CURRENT_DATE()), operating_profit_usd, 0)) profit,
          SUM(IFF(date_day <  DATEADD(day,-30,CURRENT_DATE()), operating_profit_usd, 0)) profit_prev,
          SUM(IFF(date_day >= DATEADD(day,-30,CURRENT_DATE()), spilled_pax, 0)) spill
        FROM ${V} WHERE date_day >= DATEADD(day,-60,CURRENT_DATE())`),
      rows(`WITH d AS (SELECT date_day, SUM(revenue_usd) rev, SUM(pax) pax, MAX(event_name) event_name FROM ${V} GROUP BY 1)
        SELECT TO_CHAR(c.date_day,'YYYY-MM-DD') d, c.rev, c.pax, ly.rev rev_ly, c.event_name
        FROM d c LEFT JOIN d ly ON ly.date_day = DATEADD(year,-1,c.date_day)
        WHERE c.date_day >= DATEADD(day,-120,CURRENT_DATE()) ORDER BY 1`),
      rows(`SELECT r.route_id, r.route_code, r.dest_iata, a.city, r.region, a.lat, a.lon, r.aircraft_type, r.daily_freq,
          SUM(IFF(f.date_day >= DATEADD(day,-30,CURRENT_DATE()), f.revenue_usd, 0)) rev,
          DIV0(SUM(IFF(f.date_day >= DATEADD(day,-30,CURRENT_DATE()), f.pax, 0)), SUM(IFF(f.date_day >= DATEADD(day,-30,CURRENT_DATE()), f.seats, 0))) lf,
          AVG(IFF(f.date_day >= DATEADD(day,-30,CURRENT_DATE()), f.otp_pct, NULL)) otp,
          DIV0(SUM(IFF(f.date_day >= DATEADD(day,-30,CURRENT_DATE()), f.revenue_usd, 0)), SUM(IFF(f.date_day < DATEADD(day,-30,CURRENT_DATE()), f.revenue_usd, 0))) - 1 growth
        FROM DEMO.AIRLINE.ROUTES r JOIN DEMO.AIRLINE.AIRPORTS a ON a.airport_id=r.route_id
        JOIN DEMO.AIRLINE.DAILY_FLIGHTS f ON f.route_id=r.route_id AND f.date_day >= DATEADD(day,-60,CURRENT_DATE())
        GROUP BY 1,2,3,4,5,6,7,8,9 ORDER BY rev DESC`),
      rows(`SELECT COUNT(*) flights, COUNT_IF(direction='DEP') deps, COUNT_IF(delay_min >= 15) delayed, COUNT_IF(gate_conflict AND status NOT IN ('Arrived','Airborne','At Gate')) conflicts,
          COUNT_IF(status='Airborne') airborne, SUM(IFF(direction='DEP',pax_booked,0)) dep_pax,
          ROUND(100*COUNT_IF(delay_min < 15)/NULLIF(COUNT(*),0),1) otp_today
        FROM DEMO.AIRLINE.V_FLIGHT_STATUS`),
    ]);
    return Response.json({ kpis: kpis[0], trend, routes, today: today[0] });
  } catch (e) {
    return errorResponse(e, 'overview');
  }
}
