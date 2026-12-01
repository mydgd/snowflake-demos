/**
 * Forecast Lab data. GET /api/forecast?city=&line=
 * History (120 days), the 90-day ML forecast with its interval, the capacity baseline for the selection,
 * backtest WAPE and feature importance. Filter values are allow-listed and bound.
 */
import { CITY_LIST, LINE_LIST } from '@/lib/lists';
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.HEALTHCARE';

export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    const city = CITY_LIST.includes(q.get('city') ?? '') ? q.get('city')! : 'ALL';
    const line = LINE_LIST.includes(q.get('line') ?? '') ? q.get('line')! : 'ALL';
    const b = [city, city, line, line];
    const f = (c: string, l: string) => `(? = 'ALL' OR ${c} = ?) AND (? = 'ALL' OR ${l} = ?)`;

    const [history, forecast, base, wape, importance] = await Promise.all([
      rows(`SELECT TO_CHAR(DATE_DAY,'YYYY-MM-DD') d, SUM(ADMISSIONS) actual FROM ${S}.V_ACTIVITY_ENRICHED
            WHERE ${f('CITY', 'SERVICE_LINE')} AND DATE_DAY >= DATEADD(day,-120,CURRENT_DATE()) GROUP BY 1 ORDER BY 1`, b),
      rows(`SELECT TO_CHAR(FORECAST_DATE,'YYYY-MM-DD') d, SUM(FORECAST_ADMISSIONS) forecast, SUM(LOWER_BOUND) lower, SUM(UPPER_BOUND) upper
            FROM ${S}.FORECAST_RESULTS WHERE ${f('CITY', 'SERVICE_LINE')} GROUP BY 1 ORDER BY 1`, b),
      rows(`WITH a AS (SELECT SUM(ADMISSIONS) adm, SUM(IFF(DEPT_ID<>1,OCCUPIED_BEDS,0)) bed_days, SUM(IFF(DEPT_ID<>1,ADMISSIONS,0)) inpatient_adm,
                SUM(REVENUE_TRY) rev, SUM(REVENUE_TRY-COST_TRY) margin,
                SUM(IFF(DATE_DAY >= DATEADD(day,-14,CURRENT_DATE()),ADMISSIONS,0))/14 recent_daily,
                SUM(IFF(SERVICE_LINE IN ('Medical','Acute') ,ADMISSIONS,0)) flu_adm, SUM(IFF(IS_ELECTIVE,ADMISSIONS,0)) elective_adm,
                SUM(IFF(DEPT_NAME IN ('Emergency','Geriatrics','Cardiology'),ADMISSIONS,0)) heat_adm
              FROM ${S}.V_ACTIVITY_ENRICHED WHERE ${f('CITY', 'SERVICE_LINE')} AND DATE_DAY >= DATEADD(day,-56,CURRENT_DATE())),
            s AS (SELECT SUM(BED_CAPACITY+OVERFLOW_BEDS_OPEN) capacity, SUM(OCCUPIED_BEDS) occupied, SUM(NURSES_ON_SHIFT) nurses
              FROM ${S}.V_BED_STATUS WHERE ${f('CITY', 'SERVICE_LINE')})
            SELECT s.capacity, s.occupied, s.nurses, a.recent_daily, DIV0(a.bed_days,a.inpatient_adm) los, DIV0(a.rev,a.adm) rev_per_case,
              DIV0(a.margin,a.rev) margin_pct, DIV0(a.flu_adm,a.adm) flu_share, DIV0(a.elective_adm,a.adm) elective_share, DIV0(a.heat_adm,a.adm) heat_share
            FROM a CROSS JOIN s`, [...b, ...b]),
      rows(`SELECT ROUND(100*SUM(ABS(FORECAST-ACTUAL))/NULLIF(SUM(ACTUAL),0),1) wape FROM ${S}.FORECAST_BACKTEST
            WHERE ${f("SPLIT_PART(SERIES,' | ',1)", "SPLIT_PART(SERIES,' | ',2)")}`, b),
      rows(`SELECT FEATURE_NAME feature, AVG(SCORE) score FROM ${S}.FORECAST_FEATURE_IMPORTANCE
            WHERE ${f("SPLIT_PART(SERIES,' | ',1)", "SPLIT_PART(SERIES,' | ',2)")} GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, b),
    ]);
    return Response.json({ history, forecast, base: base[0] ?? null, wape: wape[0]?.wape ?? null, importance, filters: { city, line } });
  } catch (e) {
    return errorResponse(e, 'forecast');
  }
}
