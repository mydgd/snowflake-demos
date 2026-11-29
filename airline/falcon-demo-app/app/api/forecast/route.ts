/** Forecast Lab baseline: demand history, ML forecast with bounds, seats, fare/elasticity, cost per seat, feature importance and backtest WAPE. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const REGIONS = ['Europe', 'Americas', 'South Asia', 'Asia Pacific', 'Middle East', 'Africa'];
const V = 'DEMO.AIRLINE.V_FLIGHTS_ENRICHED';

export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    const region = REGIONS.includes(q.get('region') ?? '') ? q.get('region')! : 'ALL';
    const cabin = ['F', 'J', 'Y'].includes(q.get('cabin') ?? '') ? q.get('cabin')! : 'ALL';
    const F = `(? = 'ALL' OR region = ?) AND (? = 'ALL' OR cabin_code = ?)`;
    const b = [region, region, cabin, cabin];
    const [history, forecast, base, importance, backtest] = await Promise.all([
      rows(`SELECT TO_CHAR(date_day,'YYYY-MM-DD') d, SUM(demand_pax) demand, SUM(pax) pax, SUM(seats) seats
            FROM ${V} WHERE date_day >= DATEADD(day,-120,CURRENT_DATE()) AND ${F} GROUP BY 1 ORDER BY 1`, b),
      rows(`SELECT TO_CHAR(forecast_date,'YYYY-MM-DD') d, SUM(forecast_pax) fc, SUM(lower_bound) lo, SUM(upper_bound) hi, MAX(c.event_name) event_name
            FROM DEMO.AIRLINE.FORECAST_RESULTS f JOIN DEMO.AIRLINE.CALENDAR c ON c.date_day=f.forecast_date
            WHERE ${F} GROUP BY 1 ORDER BY 1`, b),
      rows(`SELECT SUM(seats)/28 seats_per_day, DIV0(SUM(revenue_usd),SUM(pax)) avg_fare, DIV0(SUM(total_cost_usd),SUM(seats)) cost_per_seat,
              DIV0(SUM(fuel_cost_usd),SUM(total_cost_usd)) fuel_share,
              DIV0(SUM(pax * IFF(cabin_code='F',-0.5,IFF(cabin_code='J',-0.8,-1.6))), SUM(pax)) elasticity,
              SUM(flights)/28/3 flights_per_day
            FROM ${V} WHERE date_day >= DATEADD(day,-28,CURRENT_DATE()) AND ${F}`, b),
      rows(`SELECT feature_name, AVG(score) score FROM DEMO.AIRLINE.FORECAST_FEATURE_IMPORTANCE
            WHERE (? = 'ALL' OR SPLIT_PART(series,' | ',1) = ?) AND (? = 'ALL' OR SPLIT_PART(series,' | ',2) = ?) GROUP BY 1 ORDER BY 2 DESC`, b),
      rows(`SELECT DIV0(SUM(ABS(forecast-actual)),SUM(actual)) wape FROM DEMO.AIRLINE.FORECAST_BACKTEST
            WHERE (? = 'ALL' OR SPLIT_PART(series,' | ',1) = ?) AND (? = 'ALL' OR SPLIT_PART(series,' | ',2) = ?)`, b),
    ]);
    return Response.json({ history, forecast, base: base[0], importance, wape: backtest[0]?.wape ?? null, filters: { region, cabin } });
  } catch (e) {
    return errorResponse(e, 'forecast');
  }
}
