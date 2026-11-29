/** Network analytics: YoY monthly revenue, region/cabin mix, event lift, terminal heat strip, routes and fleet. Filters are allow-listed and bound. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const REGIONS = ['Europe', 'Americas', 'South Asia', 'Asia Pacific', 'Middle East', 'Africa'];
const V = 'DEMO.AIRLINE.V_FLIGHTS_ENRICHED';

export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    const region = REGIONS.includes(q.get('region') ?? '') ? q.get('region')! : 'ALL';
    const cabin = ['F', 'J', 'Y'].includes(q.get('cabin') ?? '') ? q.get('cabin')! : 'ALL';
    const days = [30, 90, 365].includes(Number(q.get('days'))) ? Number(q.get('days')) : 90;
    const F = `(? = 'ALL' OR region = ?) AND (? = 'ALL' OR cabin_code = ?)`;
    const b = [region, region, cabin, cabin];
    const P = `date_day >= DATEADD(day,-${days},CURRENT_DATE())`;
    const [monthly, regions, cabins, events, heat, routes, fleet] = await Promise.all([
      rows(`SELECT YEAR(date_day) yr, MONTH(date_day) mon, SUM(revenue_usd) rev, SUM(pax) pax, DIV0(SUM(pax),SUM(seats)) lf
            FROM ${V} WHERE ${F} GROUP BY 1,2 ORDER BY 1,2`, b),
      rows(`SELECT region, SUM(revenue_usd) rev, SUM(operating_profit_usd) profit, DIV0(SUM(operating_profit_usd),SUM(revenue_usd)) margin,
              DIV0(SUM(pax),SUM(seats)) lf, SUM(spilled_pax) spill FROM ${V} WHERE ${P} AND (? = 'ALL' OR cabin_code = ?) GROUP BY 1 ORDER BY 2 DESC`, [cabin, cabin]),
      rows(`SELECT cabin_code, SUM(revenue_usd) rev, SUM(pax) pax, DIV0(SUM(revenue_usd),SUM(pax)) avg_fare, DIV0(SUM(pax),SUM(seats)) lf
            FROM ${V} WHERE ${P} AND (? = 'ALL' OR region = ?) GROUP BY 1 ORDER BY 1`, [region, region]),
      rows(`WITH base AS (SELECT DIV0(SUM(demand_pax),SUM(seats)) d FROM ${V} WHERE event_name IS NULL AND ${F})
            SELECT event_name, DIV0(SUM(demand_pax),SUM(seats)) demand_ratio, DIV0(SUM(demand_pax),SUM(seats)) / (SELECT d FROM base) - 1 lift,
              AVG(avg_delay_min) delay FROM ${V} WHERE event_name IS NOT NULL AND ${F} GROUP BY 1 ORDER BY 3 DESC`, [...b, ...b]),
      rows(`SELECT DAYOFWEEKISO(date_day) dow, hr, AVG(pax) pax, AVG(avg_security_wait_min) wait
            FROM DEMO.AIRLINE.HOURLY_TERMINAL_PAX WHERE date_day >= DATEADD(day,-${Math.min(days, 365)},CURRENT_DATE()) GROUP BY 1,2 ORDER BY 1,2`),
      rows(`SELECT route_code, dest_city, region, aircraft_type, SUM(revenue_usd) rev, SUM(pax) pax, DIV0(SUM(pax),SUM(seats)) lf,
              SUM(spilled_pax) spill, DIV0(SUM(revenue_usd),SUM(rpk))*100 yield_c, AVG(otp_pct) otp, DIV0(SUM(operating_profit_usd),SUM(revenue_usd)) margin
            FROM ${V} WHERE ${P} AND ${F} GROUP BY 1,2,3,4 ORDER BY rev DESC LIMIT 12`, b),
      rows(`SELECT aircraft_type, COUNT(DISTINCT route_code) routes, SUM(pax) pax, DIV0(SUM(pax),SUM(seats)) lf, AVG(otp_pct) otp, AVG(avg_delay_min) delay,
              DIV0(SUM(operating_profit_usd),SUM(revenue_usd)) margin FROM ${V} WHERE ${P} AND ${F} GROUP BY 1 ORDER BY pax DESC`, b),
    ]);
    return Response.json({ monthly, regions, cabins, events, heat, routes, fleet, filters: { region, cabin, days } });
  } catch (e) {
    return errorResponse(e, 'network');
  }
}
