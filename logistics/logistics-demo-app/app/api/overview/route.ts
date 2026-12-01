/** Control Tower: 30-day KPIs vs prior 30, daily parcels vs last year, hubs and lanes for the map. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const E = 'DEMO.LOGISTICS.V_SHIPMENTS_ENRICHED';
const MAXD = `(SELECT MAX(date_day) FROM DEMO.LOGISTICS.DAILY_SHIPMENTS)`;

export async function GET() {
  try {
    const [kpis, daily, hubs, lanes, services] = await Promise.all([
      rows(`SELECT IFF(date_day > DATEADD(day,-30,${MAXD}),'cur','prev') p,
              SUM(parcels) parcels, SUM(revenue_eur) revenue, SUM(revenue_eur-cost_eur) margin,
              DIV0(SUM(on_time_parcels),SUM(parcels)) otp, DIV0(SUM(cost_eur),SUM(parcels)) cpp, SUM(co2_kg) co2
            FROM ${E} WHERE date_day > DATEADD(day,-60,${MAXD}) GROUP BY 1`),
      rows(`WITH d AS (SELECT date_day, SUM(parcels) parcels FROM DEMO.LOGISTICS.DAILY_SHIPMENTS GROUP BY 1)
            SELECT TO_CHAR(c.date_day,'YYYY-MM-DD') d, c.parcels, ly.parcels parcels_ly, cal.holiday
            FROM d c LEFT JOIN d ly ON ly.date_day = DATEADD(day,-364,c.date_day)
            JOIN DEMO.LOGISTICS.CALENDAR cal ON cal.date_day=c.date_day
            WHERE c.date_day > DATEADD(day,-120,${MAXD}) ORDER BY 1`),
      rows(`WITH v AS (SELECT origin_hub_id hub_id, SUM(IFF(date_day > DATEADD(day,-30,${MAXD}),parcels,0)) cur,
                       SUM(IFF(date_day <= DATEADD(day,-30,${MAXD}),parcels,0)) prev,
                       DIV0(SUM(IFF(date_day > DATEADD(day,-30,${MAXD}),on_time_parcels,0)),SUM(IFF(date_day > DATEADD(day,-30,${MAXD}),parcels,0))) otp
                     FROM ${E} WHERE date_day > DATEADD(day,-60,${MAXD}) GROUP BY 1)
            SELECT s.hub_id, s.hub_code, s.hub_name, s.city, s.country, s.region, s.lat, s.lon, s.capacity_status, s.projected_utilisation,
              s.backlog_parcels, s.revenue_at_risk_eur, v.cur parcels_30d, DIV0(v.cur,v.prev)-1 growth, v.otp
            FROM DEMO.LOGISTICS.V_HUB_CAPACITY_STATUS s JOIN v USING(hub_id) ORDER BY s.hub_id`),
      rows(`SELECT l.lane_id, l.lane_code, l.corridor, o.lat olat, o.lon olon, t.lat dlat, t.lon dlon,
              SUM(d.parcels) parcels_30d, DIV0(SUM(d.on_time_parcels),SUM(d.parcels)) otp, p.priority, p.extra_trucks_needed
            FROM DEMO.LOGISTICS.LANES l JOIN DEMO.LOGISTICS.HUBS o ON o.hub_id=l.origin_hub_id JOIN DEMO.LOGISTICS.HUBS t ON t.hub_id=l.dest_hub_id
            JOIN DEMO.LOGISTICS.DAILY_SHIPMENTS d ON d.lane_id=l.lane_id AND d.date_day > DATEADD(day,-30,${MAXD})
            LEFT JOIN DEMO.LOGISTICS.LINEHAUL_PLAN p ON p.lane_id=l.lane_id
            GROUP BY 1,2,3,4,5,6,7,10,11 ORDER BY 1`),
      rows(`SELECT service_level, SUM(parcels) parcels, DIV0(SUM(on_time_parcels),SUM(parcels)) otp
            FROM ${E} WHERE date_day > DATEADD(day,-30,${MAXD}) GROUP BY 1 ORDER BY 2 DESC`),
    ]);
    const cur = kpis.find((k) => k.p === 'cur') ?? null;
    const prev = kpis.find((k) => k.p === 'prev') ?? null;
    return Response.json({ cur, prev, daily, hubs, lanes, services });
  } catch (e) {
    return errorResponse(e, 'overview');
  }
}
