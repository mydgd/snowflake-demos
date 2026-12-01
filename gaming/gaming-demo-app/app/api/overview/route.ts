/** Command Center history: 30-day KPIs vs prior 30, daily DAU/revenue with live-ops events, titles, countries, platform mix. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const S = 'DEMO.MOBILE_GAMING';
const ANCHOR = `(SELECT MAX(KPI_DATE) d FROM ${S}.DAILY_KPIS)`;

export async function GET() {
  try {
    const [kpis, daily, titles, countries, platforms, retention, asOf] = await Promise.all([
      rows(`SELECT IFF(k.KPI_DATE > m.d - 30, 'cur', 'prev') p, SUM(k.DAU) / 30 dau, SUM(k.TOTAL_REVENUE_USD) revenue,
              DIV0(SUM(k.TOTAL_REVENUE_USD), SUM(k.DAU)) arpdau, SUM(k.INSTALLS) installs, DIV0(SUM(k.PAYERS), SUM(k.DAU)) payer_rate,
              DIV0(SUM(k.PLAYTIME_MIN), SUM(k.SESSIONS)) session_min, DIV0(SUM(k.AD_REVENUE_USD), SUM(k.TOTAL_REVENUE_USD)) ad_share
            FROM ${S}.DAILY_KPIS k, ${ANCHOR} m WHERE k.KPI_DATE > m.d - 60 GROUP BY 1`),
      rows(`WITH d AS (SELECT KPI_DATE, SUM(DAU) dau, SUM(TOTAL_REVENUE_USD) revenue, SUM(IAP_REVENUE_USD) iap, SUM(AD_REVENUE_USD) ad, SUM(INSTALLS) installs
                     FROM ${S}.DAILY_KPIS, ${ANCHOR} m WHERE KPI_DATE > m.d - 120 GROUP BY 1),
                 e AS (SELECT CAL_DATE, LISTAGG(DISTINCT EVENT_NAME, ' + ') ev FROM ${S}.LIVEOPS_DAILY GROUP BY 1)
            SELECT TO_CHAR(d.KPI_DATE,'YYYY-MM-DD') d, d.dau, ROUND(d.revenue) revenue, ROUND(d.iap) iap, ROUND(d.ad) ad, d.installs, e.ev event, c.HOLIDAY holiday
            FROM d LEFT JOIN e ON e.CAL_DATE = d.KPI_DATE LEFT JOIN ${S}.CALENDAR c ON c.CAL_DATE = d.KPI_DATE ORDER BY 1`),
      rows(`SELECT t.TITLE_ID id, t.TITLE_NAME title, t.GENRE genre,
              SUM(IFF(k.KPI_DATE > m.d - 30, k.DAU, 0)) / 30 dau,
              SUM(IFF(k.KPI_DATE > m.d - 30, k.TOTAL_REVENUE_USD, 0)) revenue,
              DIV0(SUM(IFF(k.KPI_DATE > m.d - 30, k.TOTAL_REVENUE_USD, 0)), SUM(IFF(k.KPI_DATE > m.d - 30, k.DAU, 0))) arpdau,
              DIV0(SUM(IFF(k.KPI_DATE > m.d - 30, k.TOTAL_REVENUE_USD, 0)), NULLIF(SUM(IFF(k.KPI_DATE <= m.d - 30, k.TOTAL_REVENUE_USD, 0)), 0)) - 1 growth
            FROM ${S}.DAILY_KPIS k JOIN ${S}.TITLES t ON t.TITLE_ID = k.TITLE_ID, ${ANCHOR} m
            WHERE k.KPI_DATE > m.d - 60 GROUP BY 1, 2, 3 ORDER BY revenue DESC`),
      rows(`SELECT c.COUNTRY_CODE code, c.COUNTRY_NAME name, c.REGION region, c.LAT lat, c.LON lon,
              SUM(IFF(k.KPI_DATE > m.d - 30, k.TOTAL_REVENUE_USD, 0)) revenue, SUM(IFF(k.KPI_DATE > m.d - 30, k.DAU, 0)) / 30 dau,
              DIV0(SUM(IFF(k.KPI_DATE > m.d - 30, k.TOTAL_REVENUE_USD, 0)), NULLIF(SUM(IFF(k.KPI_DATE <= m.d - 30, k.TOTAL_REVENUE_USD, 0)), 0)) - 1 growth
            FROM ${S}.DAILY_KPIS k JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = k.COUNTRY_CODE, ${ANCHOR} m
            WHERE k.KPI_DATE > m.d - 60 GROUP BY 1, 2, 3, 4, 5 ORDER BY revenue DESC`),
      rows(`SELECT k.PLATFORM platform, SUM(k.TOTAL_REVENUE_USD) revenue, SUM(k.DAU) / 30 dau
            FROM ${S}.DAILY_KPIS k, ${ANCHOR} m WHERE k.KPI_DATE > m.d - 30 GROUP BY 1 ORDER BY 2 DESC`),
      rows(`SELECT DIV0(SUM(D1_RETENTION * COHORT_SIZE), SUM(COHORT_SIZE)) d1, DIV0(SUM(D7_RETENTION * COHORT_SIZE), SUM(COHORT_SIZE)) d7
            FROM ${S}.V_RETENTION_COHORTS WHERE COHORT_WEEK BETWEEN (SELECT MAX(COHORT_WEEK) FROM ${S}.V_RETENTION_COHORTS) - 63 AND (SELECT MAX(COHORT_WEEK) FROM ${S}.V_RETENTION_COHORTS) - 14`),
      rows(`SELECT TO_CHAR(MAX(KPI_DATE),'YYYY-MM-DD') d FROM ${S}.DAILY_KPIS`),
    ]);
    const cur = kpis.find((k) => k.p === 'cur') ?? null;
    const prev = kpis.find((k) => k.p === 'prev') ?? null;
    return Response.json({ cur, prev, daily, titles, countries, platforms, retention: retention[0] ?? null, asOf: asOf[0]?.d ?? null });
  } catch (e) {
    return errorResponse(e, 'overview');
  }
}
