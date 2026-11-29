/** Forecast Lab inputs: actual + ML forecast per line, capacity baseline, calendar factors, machine risk, raw-material cover, accuracy. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.MANUFACTURING';

export async function GET(req: Request) {
  try {
    const raw = new URL(req.url).searchParams.get('line') ?? 'ALL';
    const line = /^(ALL|\d{1,2})$/.test(raw) ? raw : 'ALL';
    const b = [line, line];
    const sel = `(? = 'ALL' OR TO_VARCHAR(LINE_ID) = ?)`;
    const [history, forecast, lines, calendar, wape, features] = await Promise.all([
      rows(`SELECT TO_CHAR(t.TS,'YYYY-MM-DD') d, SUM(t.PLANNED_QTY) actual
            FROM ${S}.FCST_TRAIN t JOIN ${S}.SAP_CRHD c ON c.KTEXT = t.SERIES
            WHERE t.TS >= DATEADD(day,-90,CURRENT_DATE()) AND (? = 'ALL' OR TO_VARCHAR(c.LINE_ID) = ?) GROUP BY 1 ORDER BY 1`, b),
      rows(`SELECT TO_CHAR(FORECAST_DATE,'YYYY-MM-DD') d, SUM(FORECAST_QTY) fc, SUM(LOWER_BOUND) lo, SUM(UPPER_BOUND) hi
            FROM ${S}.FORECAST_RESULTS WHERE ${sel} GROUP BY 1 ORDER BY 1`, b),
      rows(`WITH v AS (SELECT LINE_ID, DIV0(SUM(OUTPUT_VALUE), SUM(GOOD_QTY)) unit_value FROM ${S}.V_PRODUCTION_ENRICHED
                       WHERE PROD_DATE >= DATEADD(day,-56,CURRENT_DATE()) GROUP BY 1),
            wd AS (SELECT SUM(CASE WHEN IS_SHUTDOWN THEN 0.1 WHEN HOLIDAY IS NOT NULL THEN 0.3 WHEN DOW=7 THEN 0 WHEN DOW=6 THEN 0.4 ELSE 1 END) n
                   FROM ${S}.CALENDAR WHERE DATE_DAY BETWEEN CURRENT_DATE() AND DATEADD(day,29,CURRENT_DATE())),
            cov AS (SELECT PLANT_CODE, MIN(DAYS_OF_COVER) min_cover FROM ${S}.V_RAW_MATERIAL_STATUS WHERE STOCK_STATUS <> 'Overstock' GROUP BY 1),
            h AS (SELECT LINE_ID, MAX(FAILURE_PROB_7D) max_fail FROM ${S}.V_MACHINE_HEALTH GROUP BY 1)
            SELECT a.LINE_ID line_id, a.LINE_NAME line_name, a.PLANT_CODE plant_code, a.LINE_TYPE line_type,
              DIV0(a.CAPACITY_30D_QTY, wd.n) cap_weekday, a.CAPACITY_30D_QTY capacity_30d, a.FORECAST_30D_QTY forecast_30d, a.UTILIZATION utilization,
              a.MIN_MACHINE_HEALTH min_health, h.max_fail, a.WORST_MACHINE worst_machine, a.PRIORITY priority, v.unit_value, cov.min_cover
            FROM ${S}.PRODUCTION_ACTION_PLAN a CROSS JOIN wd LEFT JOIN v ON v.LINE_ID = a.LINE_ID
            LEFT JOIN cov ON cov.PLANT_CODE = a.PLANT_CODE LEFT JOIN h ON h.LINE_ID = a.LINE_ID ORDER BY a.LINE_ID`),
      rows(`SELECT TO_CHAR(DATE_DAY,'YYYY-MM-DD') d, DOW dow, HOLIDAY holiday, IS_SHUTDOWN shutdown,
              CASE WHEN IS_SHUTDOWN THEN 0.1 WHEN HOLIDAY IS NOT NULL THEN 0.3 WHEN DOW=7 THEN 0 WHEN DOW=6 THEN 0.4 ELSE 1 END factor
            FROM ${S}.CALENDAR WHERE DATE_DAY IN (SELECT FORECAST_DATE FROM ${S}.FORECAST_RESULTS) ORDER BY 1`),
      rows(`SELECT ROUND(DIV0(SUM(ABS(b.FORECAST - b.ACTUAL)), SUM(b.ACTUAL)),4) wape
            FROM ${S}.FORECAST_BACKTEST b JOIN ${S}.SAP_CRHD c ON c.KTEXT = b.SERIES WHERE (? = 'ALL' OR TO_VARCHAR(c.LINE_ID) = ?)`, b),
      rows(`SELECT FEATURE_NAME feature, ROUND(AVG(SCORE),4) score FROM ${S}.FORECAST_FEATURE_IMPORTANCE GROUP BY 1 ORDER BY 2 DESC LIMIT 8`),
    ]);
    return Response.json({ history, forecast, lines, calendar, wape: wape[0]?.wape ?? null, features });
  } catch (e) {
    return errorResponse(e, 'forecast');
  }
}
