/** Command Center history: 30-day KPIs vs prior 30, daily orders/revenue with campaigns + events, platforms, markets, categories. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const S = 'DEMO.PRODUCT_ANALYTICS';
const ANCHOR = `(SELECT MAX(KPI_DATE) d FROM ${S}.DAILY_KPIS)`;

export async function GET() {
  try {
    const [kpis, daily, platforms, countries, categories, retention, asOf] = await Promise.all([
      rows(`SELECT IFF(k.KPI_DATE > m.d - 30, 'cur', 'prev') p, SUM(k.DAU) / 30 dau, SUM(k.REVENUE_USD) revenue, SUM(k.ORDERS) orders,
              DIV0(SUM(k.ORDERS), SUM(k.SESSIONS)) conversion, DIV0(SUM(k.REVENUE_USD), SUM(k.ORDERS)) aov, SUM(k.SIGNUPS) signups,
              DIV0(SUM(k.BUYERS), SUM(k.DAU)) buyer_rate, SUM(k.SESSIONS) sessions
            FROM ${S}.DAILY_KPIS k, ${ANCHOR} m WHERE k.KPI_DATE > m.d - 60 GROUP BY 1`),
      rows(`WITH d AS (SELECT KPI_DATE, SUM(DAU) dau, SUM(REVENUE_USD) revenue, SUM(ORDERS) orders, SUM(SESSIONS) sessions
                     FROM ${S}.DAILY_KPIS, ${ANCHOR} m WHERE KPI_DATE > m.d - 120 GROUP BY 1)
            SELECT TO_CHAR(d.KPI_DATE,'YYYY-MM-DD') d, d.dau, ROUND(d.revenue) revenue, d.orders, ROUND(DIV0(d.orders, d.sessions), 4) conversion,
              cd.CAMPAIGN_NAME campaign, c.HOLIDAY holiday
            FROM d LEFT JOIN ${S}.CAMPAIGN_DAILY cd ON cd.CAL_DATE = d.KPI_DATE LEFT JOIN ${S}.CALENDAR c ON c.CAL_DATE = d.KPI_DATE ORDER BY 1`),
      rows(`SELECT k.PLATFORM platform, SUM(IFF(k.KPI_DATE > m.d - 30, k.REVENUE_USD, 0)) revenue, SUM(IFF(k.KPI_DATE > m.d - 30, k.ORDERS, 0)) orders,
              SUM(IFF(k.KPI_DATE > m.d - 30, k.DAU, 0)) / 30 dau,
              DIV0(SUM(IFF(k.KPI_DATE > m.d - 30, k.ORDERS, 0)), SUM(IFF(k.KPI_DATE > m.d - 30, k.SESSIONS, 0))) conversion,
              DIV0(SUM(IFF(k.KPI_DATE > m.d - 30, k.REVENUE_USD, 0)), NULLIF(SUM(IFF(k.KPI_DATE <= m.d - 30, k.REVENUE_USD, 0)), 0)) - 1 growth
            FROM ${S}.DAILY_KPIS k, ${ANCHOR} m WHERE k.KPI_DATE > m.d - 60 GROUP BY 1 ORDER BY 2 DESC`),
      rows(`SELECT c.COUNTRY_CODE code, c.COUNTRY_NAME name, c.REGION region, c.LAT lat, c.LON lon,
              SUM(IFF(k.KPI_DATE > m.d - 30, k.REVENUE_USD, 0)) revenue, SUM(IFF(k.KPI_DATE > m.d - 30, k.ORDERS, 0)) orders,
              DIV0(SUM(IFF(k.KPI_DATE > m.d - 30, k.REVENUE_USD, 0)), NULLIF(SUM(IFF(k.KPI_DATE <= m.d - 30, k.REVENUE_USD, 0)), 0)) - 1 growth
            FROM ${S}.DAILY_KPIS k JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = k.COUNTRY_CODE, ${ANCHOR} m
            WHERE k.KPI_DATE > m.d - 60 GROUP BY 1, 2, 3, 4, 5 ORDER BY revenue DESC`),
      rows(`SELECT k.CATEGORY category, SUM(IFF(k.KPI_DATE > m.d - 30, k.REVENUE_USD, 0)) revenue, SUM(IFF(k.KPI_DATE > m.d - 30, k.ORDERS, 0)) orders,
              DIV0(SUM(IFF(k.KPI_DATE > m.d - 30, k.GROSS_MARGIN_USD, 0)), SUM(IFF(k.KPI_DATE > m.d - 30, k.REVENUE_USD, 0))) margin,
              DIV0(SUM(IFF(k.KPI_DATE > m.d - 30, k.REVENUE_USD, 0)), NULLIF(SUM(IFF(k.KPI_DATE <= m.d - 30, k.REVENUE_USD, 0)), 0)) - 1 growth
            FROM ${S}.CATEGORY_DAILY k, ${ANCHOR} m WHERE k.KPI_DATE > m.d - 60 GROUP BY 1 ORDER BY 2 DESC`),
      rows(`SELECT DIV0(SUM(D1_RETENTION * COHORT_SIZE), SUM(COHORT_SIZE)) d1, DIV0(SUM(D7_RETENTION * COHORT_SIZE), SUM(COHORT_SIZE)) d7
            FROM ${S}.V_RETENTION_COHORTS WHERE COHORT_WEEK BETWEEN (SELECT MAX(COHORT_WEEK) FROM ${S}.V_RETENTION_COHORTS) - 63 AND (SELECT MAX(COHORT_WEEK) FROM ${S}.V_RETENTION_COHORTS) - 14`),
      rows(`SELECT TO_CHAR(MAX(KPI_DATE),'YYYY-MM-DD') d FROM ${S}.DAILY_KPIS`),
    ]);
    const cur = kpis.find((k) => k.p === 'cur') ?? null;
    const prev = kpis.find((k) => k.p === 'prev') ?? null;
    return Response.json({ cur, prev, daily, platforms, countries, categories, retention: retention[0] ?? null, asOf: asOf[0]?.d ?? null });
  } catch (e) {
    return errorResponse(e, 'overview');
  }
}
