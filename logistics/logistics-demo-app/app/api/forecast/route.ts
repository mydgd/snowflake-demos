/** Forecast Lab data for a region (+ optional segment): history, ML forecast, capacity, accuracy, feature importance. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const REGIONS = ['Benelux', 'DACH', 'France', 'Italy', 'Iberia', 'CEE'];
const SEGMENTS = ['E-commerce', 'FMCG', 'Automotive', 'Pharma'];

export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const region = REGIONS.includes(u.searchParams.get('region') ?? '') ? u.searchParams.get('region')! : 'DACH';
    const segment = SEGMENTS.includes(u.searchParams.get('segment') ?? '') ? u.searchParams.get('segment')! : null;
    const b = [region, segment, segment] as unknown as (string | number)[];
    const [history, forecast, capacity, accuracy, importance, econ] = await Promise.all([
      rows(`SELECT TO_CHAR(ts,'YYYY-MM-DD') d, SUM(parcels) parcels FROM DEMO.LOGISTICS.FCST_TRAIN
            WHERE SPLIT_PART(series,' | ',1)=? AND (? IS NULL OR SPLIT_PART(series,' | ',2)=?) AND ts >= DATEADD(day,-90,CURRENT_DATE()) GROUP BY 1 ORDER BY 1`, b),
      rows(`SELECT TO_CHAR(f.forecast_date,'YYYY-MM-DD') d, SUM(f.forecast_parcels) parcels, SUM(f.lower_bound) lo, SUM(f.upper_bound) hi, MAX(c.holiday) holiday, MAX(c.weather_severity) weather
            FROM DEMO.LOGISTICS.FORECAST_RESULTS f JOIN DEMO.LOGISTICS.CALENDAR c ON c.date_day=f.forecast_date
            WHERE f.region=? AND (? IS NULL OR f.segment=?) GROUP BY 1 ORDER BY 1`, b),
      rows(`SELECT SUM(h.sort_capacity_daily) sort_capacity, SUM(c.backlog_parcels) backlog, SUM(c.trucks_available) trucks, SUM(c.drivers_available) drivers,
              (SELECT SUM(parcels)/28 FROM DEMO.LOGISTICS.V_SHIPMENTS_ENRICHED WHERE origin_region=? AND date_day >= DATEADD(day,-28,CURRENT_DATE())) region_daily
            FROM DEMO.LOGISTICS.HUBS h JOIN DEMO.LOGISTICS.HUB_CAPACITY c USING(hub_id) WHERE h.region=?`, [region, region]),
      rows(`SELECT ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) wape, COUNT(DISTINCT ts) days FROM DEMO.LOGISTICS.FORECAST_BACKTEST
            WHERE SPLIT_PART(series,' | ',1)=? AND (? IS NULL OR SPLIT_PART(series,' | ',2)=?)`, b),
      rows(`SELECT feature_name, AVG(score) score FROM DEMO.LOGISTICS.FORECAST_FEATURE_IMPORTANCE
            WHERE SPLIT_PART(series,' | ',1)=? AND (? IS NULL OR SPLIT_PART(series,' | ',2)=?) GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, b),
      rows(`SELECT DIV0(SUM(revenue_eur),SUM(parcels)) rev_pp, DIV0(SUM(cost_eur),SUM(parcels)) cost_pp, DIV0(SUM(on_time_parcels),SUM(parcels)) otp,
              DIV0(SUM(IFF(corridor IN ('Alpine','Pyrenees'),parcels,0)),SUM(parcels)) mountain_share, AVG(diesel_eur_l) diesel
            FROM DEMO.LOGISTICS.V_SHIPMENTS_ENRICHED WHERE origin_region=? AND (? IS NULL OR segment=?) AND date_day >= DATEADD(day,-56,CURRENT_DATE())`, b),
    ]);
    // Regional hub capacity is shared by all segments: scale it to this segment's share of regional volume.
    const cap = capacity[0] ?? {};
    const segShare = segment && history.length && cap.region_daily
      ? Math.min(1, history.slice(-28).reduce((s, h) => s + Number(h.parcels), 0) / 28 / Number(cap.region_daily))
      : 1;
    return Response.json({ region, segment, history, forecast, capacity: { ...cap, share: segShare }, accuracy: accuracy[0] ?? null, importance, econ: econ[0] ?? null });
  } catch (e) {
    return errorResponse(e, 'forecast');
  }
}
