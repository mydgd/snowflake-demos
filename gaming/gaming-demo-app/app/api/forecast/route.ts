/**
 * Forecast Lab inputs: 120 days of actual DAU/revenue, the 90-day ML forecast (SNOWFLAKE.ML.FORECAST, from the notebook),
 * backtest WAPE, feature importance and the baselines the what-if engine needs (UA spend, paid installs, CPI, ad share,
 * retention curve, predicted LTV). GET /api/forecast?title=1..4|ALL&region=ALL|North America|Europe|APAC|LATAM
 */
import { errorResponse, rows } from '@/lib/data';
import { titleParam } from '@/lib/filters';

export const dynamic = 'force-dynamic';

const S = 'DEMO.MOBILE_GAMING';
const REGIONS = ['North America', 'Europe', 'APAC', 'LATAM'];

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const { id, name } = titleParam(url);
    const r = url.searchParams.get('region') ?? 'ALL';
    const region = REGIONS.includes(r) ? r : 'ALL';
    const f = `(? = 'ALL' OR TITLE_NAME = ?) AND (? = 'ALL' OR REGION = ?)`;
    const fb = [name, name, region, region];
    const kf = `(? = 'ALL' OR TO_VARCHAR(k.TITLE_ID) = ?) AND (? = 'ALL' OR c.REGION = ?)`;
    const kb = [id, id, region, region];
    const [history, forecast, backtest, features, base, ua, curve, ltv] = await Promise.all([
      rows(`SELECT TO_CHAR(k.KPI_DATE, 'YYYY-MM-DD') d, SUM(k.DAU) dau, SUM(k.TOTAL_REVENUE_USD) revenue
            FROM ${S}.DAILY_KPIS k JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = k.COUNTRY_CODE
            WHERE ${kf} AND k.KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 120 GROUP BY 1 ORDER BY 1`, kb),
      rows(`SELECT TO_CHAR(FORECAST_DATE, 'YYYY-MM-DD') d, SUM(FORECAST_DAU) dau, SUM(DAU_LOWER) dau_lo, SUM(DAU_UPPER) dau_hi,
              SUM(FORECAST_REVENUE_USD) revenue, SUM(REVENUE_LOWER) rev_lo, SUM(REVENUE_UPPER) rev_hi
            FROM ${S}.FORECAST_RESULTS WHERE ${f} GROUP BY 1 ORDER BY 1`, fb),
      rows(`SELECT DIV0(SUM(ABS(b.FORECAST - b.ACTUAL)), SUM(b.ACTUAL)) wape
            FROM ${S}.FORECAST_BACKTEST b JOIN (SELECT DISTINCT SERIES, REGION, TITLE_NAME FROM ${S}.FORECAST_RESULTS) s ON s.SERIES = b.SERIES
            WHERE (? = 'ALL' OR s.TITLE_NAME = ?) AND (? = 'ALL' OR s.REGION = ?)`, fb),
      rows(`SELECT i.FEATURE_NAME feature, AVG(i.SCORE) score
            FROM ${S}.FORECAST_FEATURE_IMPORTANCE i JOIN (SELECT DISTINCT SERIES, REGION, TITLE_NAME FROM ${S}.FORECAST_RESULTS) s ON s.SERIES = i.SERIES
            WHERE (? = 'ALL' OR s.TITLE_NAME = ?) AND (? = 'ALL' OR s.REGION = ?) GROUP BY 1 ORDER BY 2 DESC`, fb),
      rows(`SELECT SUM(k.INSTALLS) / 30 installs_day, SUM(IFF(k.NETWORK_ID <> 1, k.INSTALLS, 0)) / 30 paid_installs_day,
              DIV0(SUM(k.AD_REVENUE_USD), SUM(k.TOTAL_REVENUE_USD)) ad_share, DIV0(SUM(k.TOTAL_REVENUE_USD), SUM(k.DAU)) arpdau
            FROM ${S}.DAILY_KPIS k JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = k.COUNTRY_CODE
            WHERE ${kf} AND k.KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 30`, kb),
      rows(`SELECT SUM(u.SPEND_USD) / 30 spend_day, DIV0(SUM(u.SPEND_USD), SUM(u.INSTALLS)) cpi
            FROM ${S}.UA_DAILY u JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = u.COUNTRY_CODE
            WHERE (? = 'ALL' OR TO_VARCHAR(u.TITLE_ID) = ?) AND (? = 'ALL' OR c.REGION = ?)
              AND u.UA_DATE > (SELECT MAX(UA_DATE) FROM ${S}.UA_DAILY) - 30`, kb),
      rows(`SELECT DAY_N day, DIV0(SUM(ACTIVE), SUM(COHORT_SIZE)) r, DIV0(SUM(CUM_ARPU_USD * COHORT_SIZE), SUM(COHORT_SIZE)) arpu
            FROM ${S}.RETENTION_CURVE WHERE (? = 'ALL' OR TO_VARCHAR(TITLE_ID) = ?) AND DAY_N BETWEEN 1 AND 90
              AND COHORT_MONTH >= DATEADD(month, -9, (SELECT MAX(COHORT_MONTH) FROM ${S}.RETENTION_CURVE))
            GROUP BY 1 ORDER BY 1`, [id, id]),
      rows(`SELECT DIV0(SUM(l.PREDICTED_LTV_D180_USD * l.PLAYERS), SUM(l.PLAYERS)) ltv_d180
            FROM ${S}.LTV_PREDICTIONS l JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = l.COUNTRY_CODE
            WHERE (? = 'ALL' OR TO_VARCHAR(l.TITLE_ID) = ?) AND (? = 'ALL' OR c.REGION = ?) AND l.CPI_USD > 0`, kb),
    ]);
    return Response.json({
      history,
      forecast,
      wape: backtest[0]?.wape ?? null,
      features,
      base: { ...(base[0] ?? {}), ...(ua[0] ?? {}), ltv_d180: ltv[0]?.ltv_d180 ?? null },
      curve,
    });
  } catch (e) {
    return errorResponse(e, 'forecast');
  }
}
