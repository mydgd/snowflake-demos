/** Network analytics with allow-listed filters: region, segment, days (30/90/365). */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const REGIONS = ['Benelux', 'DACH', 'France', 'Italy', 'Iberia', 'CEE'];
const SEGMENTS = ['E-commerce', 'FMCG', 'Automotive', 'Pharma'];
const E = 'DEMO.LOGISTICS.V_SHIPMENTS_ENRICHED';
const MAXD = `(SELECT MAX(date_day) FROM DEMO.LOGISTICS.DAILY_SHIPMENTS)`;

export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const region = REGIONS.includes(u.searchParams.get('region') ?? '') ? u.searchParams.get('region')! : null;
    const segment = SEGMENTS.includes(u.searchParams.get('segment') ?? '') ? u.searchParams.get('segment')! : null;
    const days = [30, 90, 365].includes(Number(u.searchParams.get('days'))) ? Number(u.searchParams.get('days')) : 90;
    const where = `date_day > DATEADD(day,-${days},${MAXD}) AND (? IS NULL OR origin_region = ?) AND (? IS NULL OR segment = ?)`;
    const fb = [region, region, segment, segment] as unknown as (string | number)[];
    const [monthly, corridors, segments, services, topLanes, hubs, heat] = await Promise.all([
      rows(`SELECT YEAR(date_day) yr, MONTH(date_day) mon, SUM(parcels) parcels, SUM(revenue_eur) revenue
            FROM ${E} WHERE (? IS NULL OR origin_region = ?) AND (? IS NULL OR segment = ?) GROUP BY 1,2 ORDER BY 1,2`, fb),
      rows(`SELECT corridor, SUM(parcels) parcels, DIV0(SUM(on_time_parcels),SUM(parcels)) otp, DIV0(SUM(cost_eur),SUM(parcels)) cpp, AVG(weather_severity) weather
            FROM ${E} WHERE ${where} GROUP BY 1 ORDER BY otp`, fb),
      rows(`SELECT segment, SUM(parcels) parcels, SUM(revenue_eur) revenue, DIV0(SUM(revenue_eur-cost_eur),SUM(revenue_eur)) margin_pct
            FROM ${E} WHERE ${where} GROUP BY 1 ORDER BY 2 DESC`, fb),
      rows(`SELECT service_level, SUM(parcels) parcels, DIV0(SUM(on_time_parcels),SUM(parcels)) otp, SUM(revenue_eur) revenue
            FROM ${E} WHERE ${where} GROUP BY 1 ORDER BY 2 DESC`, fb),
      rows(`SELECT lane_code, corridor, origin_city, dest_city, MAX(distance_km) km, SUM(parcels) parcels, SUM(revenue_eur) revenue,
              DIV0(SUM(revenue_eur-cost_eur),SUM(revenue_eur)) margin_pct, DIV0(SUM(on_time_parcels),SUM(parcels)) otp, SUM(co2_kg) co2
            FROM ${E} WHERE ${where} GROUP BY 1,2,3,4 ORDER BY revenue DESC LIMIT 10`, fb),
      rows(`SELECT origin_hub hub_code, origin_city city, origin_country country, SUM(parcels) parcels, SUM(revenue_eur) revenue,
              DIV0(SUM(on_time_parcels),SUM(parcels)) otp, DIV0(SUM(cost_eur),SUM(parcels)) cpp
            FROM ${E} WHERE ${where} GROUP BY 1,2,3 ORDER BY parcels DESC`, fb),
      rows(`SELECT DAYOFWEEKISO(t.date_day) dow, t.hr, AVG(t.parcels_sorted) parcels
            FROM DEMO.LOGISTICS.HUB_HOURLY_THROUGHPUT t JOIN DEMO.LOGISTICS.HUBS h USING(hub_id)
            WHERE t.date_day > DATEADD(day,-${Math.min(days, 365)},${MAXD}) AND (? IS NULL OR h.region = ?)
            GROUP BY 1,2 ORDER BY 1,2`, [region, region] as unknown as (string | number)[]),
    ]);
    return Response.json({ region, segment, days, monthly, corridors, segments, services, topLanes, hubs, heat });
  } catch (e) {
    return errorResponse(e, 'network');
  }
}
