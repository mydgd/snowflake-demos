/** Command Center history: 30-day KPIs vs prior 30 days (SAP AFRU), output trend vs last year, plant map, machine + stock health. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.MANUFACTURING';

export async function GET() {
  try {
    const [kpis, trend, plants, health, stock, asOf] = await Promise.all([
      rows(`WITH m AS (SELECT MAX(PROD_DATE) d FROM ${S}.V_PRODUCTION_ENRICHED),
        b AS (SELECT IFF(PROD_DATE > DATEADD(day,-30,m.d),'cur','prev') p, SUM(RUN_MIN) r, SUM(PLANNED_MIN) pl, SUM(IDEAL_MIN) i,
                SUM(GOOD_QTY) g, SUM(PRODUCED_QTY) pr, SUM(SCRAP_QTY) s, SUM(DOWNTIME_MIN) dt, SUM(OUTPUT_VALUE) v, SUM(SCRAP_COST) sc
              FROM ${S}.V_PRODUCTION_ENRICHED CROSS JOIN m WHERE PROD_DATE > DATEADD(day,-60,m.d) GROUP BY 1)
        SELECT p, DIV0(r,pl)*DIV0(i,r)*DIV0(g,pr) oee, DIV0(r,pl) availability, DIV0(i,r) performance, DIV0(g,pr) quality,
          g good, DIV0(s,pr) scrap_rate, dt/60 downtime_h, v output_value, sc scrap_cost FROM b`),
      rows(`WITH m AS (SELECT MAX(PROD_DATE) d FROM ${S}.V_PRODUCTION_ENRICHED),
        cur AS (SELECT PROD_DATE d, SUM(GOOD_QTY) good, DIV0(SUM(RUN_MIN),SUM(PLANNED_MIN))*DIV0(SUM(IDEAL_MIN),SUM(RUN_MIN))*DIV0(SUM(GOOD_QTY),SUM(PRODUCED_QTY)) oee
                FROM ${S}.V_PRODUCTION_ENRICHED CROSS JOIN m WHERE PROD_DATE > DATEADD(day,-120,m.d) GROUP BY 1),
        ly AS (SELECT DATEADD(year,1,PROD_DATE) d, SUM(GOOD_QTY) good FROM ${S}.V_PRODUCTION_ENRICHED CROSS JOIN m
               WHERE PROD_DATE > DATEADD(day,-485,m.d) AND PROD_DATE <= DATEADD(day,-365,m.d) GROUP BY 1)
        SELECT TO_CHAR(k.DATE_DAY,'YYYY-MM-DD') d, cur.good, cur.oee, ly.good good_ly, k.HOLIDAY holiday
        FROM ${S}.CALENDAR k CROSS JOIN m LEFT JOIN cur ON cur.d = k.DATE_DAY LEFT JOIN ly ON ly.d = k.DATE_DAY
        WHERE k.DATE_DAY > DATEADD(day,-120,m.d) AND k.DATE_DAY <= m.d ORDER BY 1`),
      rows(`WITH m AS (SELECT MAX(PROD_DATE) d FROM ${S}.V_PRODUCTION_ENRICHED),
        h AS (SELECT PLANT_CODE, COUNT_IF(RISK_LEVEL='Critical') critical, COUNT_IF(RISK_LEVEL='Warning') warning FROM ${S}.V_MACHINE_HEALTH GROUP BY 1)
        SELECT p.WERKS werks, p.NAME1 plant_name, p.ORT01 city, p.REGIO region, p.LAT lat, p.LON lon,
          SUM(e.GOOD_QTY) good, SUM(e.OUTPUT_VALUE) output_value,
          DIV0(SUM(e.RUN_MIN),SUM(e.PLANNED_MIN))*DIV0(SUM(e.IDEAL_MIN),SUM(e.RUN_MIN))*DIV0(SUM(e.GOOD_QTY),SUM(e.PRODUCED_QTY)) oee,
          MAX(h.critical) critical, MAX(h.warning) warning
        FROM ${S}.SAP_T001W p JOIN ${S}.V_PRODUCTION_ENRICHED e ON e.PLANT_CODE = p.WERKS CROSS JOIN m
        LEFT JOIN h ON h.PLANT_CODE = p.WERKS
        WHERE e.PROD_DATE > DATEADD(day,-30,m.d) GROUP BY 1,2,3,4,5,6 ORDER BY 1`),
      rows(`SELECT COUNT_IF(RISK_LEVEL='Critical') critical, COUNT_IF(RISK_LEVEL='Warning') warning, COUNT_IF(RISK_LEVEL='Healthy') healthy,
              ROUND(AVG(HEALTH_SCORE)) avg_health, COUNT_IF(DAYS_SINCE_PM > 60) pm_overdue FROM ${S}.V_MACHINE_HEALTH`),
      rows(`SELECT COUNT_IF(STOCK_STATUS='Out of Stock') oos, COUNT_IF(STOCK_STATUS IN ('Critical','Reorder')) low, SUM(VALUE_AT_RISK) at_risk,
              SUM(STOCK_VALUE) stock_value FROM ${S}.V_RAW_MATERIAL_STATUS`),
      rows(`SELECT TO_CHAR(MAX(BUDAT),'YYYY-MM-DD') d FROM ${S}.SAP_AFRU`),
    ]);
    return Response.json({
      cur: kpis.find((r) => r.p === 'cur') ?? null,
      prev: kpis.find((r) => r.p === 'prev') ?? null,
      trend, plants, health: health[0], stock: stock[0], asOf: asOf[0]?.d,
    });
  } catch (e) {
    return errorResponse(e, 'overview');
  }
}
