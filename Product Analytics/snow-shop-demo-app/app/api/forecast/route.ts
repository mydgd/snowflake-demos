/**
 * Forecast Lab inputs: 120 days of actual orders/revenue, the 90-day ML forecast (SNOWFLAKE.ML.FORECAST, from the notebook),
 * backtest WAPE, feature importance and the baselines the what-if engine needs (marketing spend, CAC, gross margin,
 * revenue-weighted price elasticity, checkout capacity headroom).
 * GET /api/forecast?platform=Web|iOS|Android|ALL&region=North America|Europe|MEA|APAC|ALL
 */
import { errorResponse, rows } from '@/lib/data';
import { platformParam, regionParam } from '@/lib/filters';

export const dynamic = 'force-dynamic';

const S = 'DEMO.PRODUCT_ANALYTICS';

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const plat = platformParam(url);
    const region = regionParam(url);
    const f = `(? = 'ALL' OR PLATFORM = ?) AND (? = 'ALL' OR REGION = ?)`;
    const fb = [plat, plat, region, region];
    const kf = `(? = 'ALL' OR k.PLATFORM = ?) AND (? = 'ALL' OR c.REGION = ?)`;
    const last30 = `> (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 30`;
    const [history, forecast, backtest, features, mkt, cat, cap, med] = await Promise.all([
      rows(`SELECT TO_CHAR(k.KPI_DATE, 'YYYY-MM-DD') d, SUM(k.ORDERS) orders, SUM(k.REVENUE_USD) revenue
            FROM ${S}.DAILY_KPIS k JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = k.COUNTRY_CODE
            WHERE ${kf} AND k.KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 120 GROUP BY 1 ORDER BY 1`, fb),
      rows(`SELECT TO_CHAR(FORECAST_DATE, 'YYYY-MM-DD') d, SUM(FORECAST_ORDERS) orders, SUM(ORDERS_LOWER) ord_lo, SUM(ORDERS_UPPER) ord_hi,
              SUM(FORECAST_REVENUE_USD) revenue, SUM(REVENUE_LOWER) rev_lo, SUM(REVENUE_UPPER) rev_hi
            FROM ${S}.FORECAST_RESULTS WHERE ${f} GROUP BY 1 ORDER BY 1`, fb),
      rows(`SELECT DIV0(SUM(ABS(b.FORECAST - b.ACTUAL)), SUM(b.ACTUAL)) wape
            FROM ${S}.FORECAST_BACKTEST b JOIN (SELECT DISTINCT SERIES, REGION, PLATFORM FROM ${S}.FORECAST_RESULTS) s ON s.SERIES = b.SERIES
            WHERE (? = 'ALL' OR s.PLATFORM = ?) AND (? = 'ALL' OR s.REGION = ?)`, fb),
      rows(`SELECT i.FEATURE_NAME feature, AVG(i.SCORE) score
            FROM ${S}.FORECAST_FEATURE_IMPORTANCE i JOIN (SELECT DISTINCT SERIES, REGION, PLATFORM FROM ${S}.FORECAST_RESULTS) s ON s.SERIES = i.SERIES
            WHERE (? = 'ALL' OR s.PLATFORM = ?) AND (? = 'ALL' OR s.REGION = ?) GROUP BY 1 ORDER BY 2 DESC`, fb),
      rows(`SELECT SUM(k.SPEND_USD) / 30 spend_day, SUM(k.SIGNUPS) / 30 paid_signups_day, DIV0(SUM(k.SPEND_USD), SUM(k.SIGNUPS)) cac
            FROM ${S}.MARKETING_DAILY k JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = k.COUNTRY_CODE
            WHERE ${kf} AND k.MKT_DATE > (SELECT MAX(MKT_DATE) FROM ${S}.MARKETING_DAILY) - 30`, fb),
      rows(`SELECT DIV0(SUM(k.GROSS_MARGIN_USD), SUM(k.REVENUE_USD)) margin_pct, DIV0(SUM(k.REVENUE_USD * g.PRICE_ELASTICITY), SUM(k.REVENUE_USD)) elasticity
            FROM ${S}.CATEGORY_DAILY k JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = k.COUNTRY_CODE JOIN ${S}.CATEGORIES g ON g.CATEGORY = k.CATEGORY
            WHERE ${kf} AND k.KPI_DATE ${last30}`, fb),
      rows(`SELECT DIV0(SUM(CAPACITY_RPS), SUM(PEAK_RPS_7D)) cap_ratio FROM ${S}.PLATFORM_SERVICES
            WHERE SERVICE_NAME = 'Checkout' AND (? = 'ALL' OR REGION = ?)`, [region, region]),
      rows(`SELECT MEDIAN(o) median_orders FROM (SELECT k.KPI_DATE, SUM(k.ORDERS) o FROM ${S}.DAILY_KPIS k JOIN ${S}.COUNTRIES c ON c.COUNTRY_CODE = k.COUNTRY_CODE
            WHERE ${kf} AND k.KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 28 GROUP BY 1)`, fb),
    ]);
    return Response.json({
      history,
      forecast,
      wape: backtest[0]?.wape ?? null,
      features,
      base: { ...(mkt[0] ?? {}), ...(cat[0] ?? {}), ...(cap[0] ?? {}), ...(med[0] ?? {}) },
    });
  } catch (e) {
    return errorResponse(e, 'forecast');
  }
}
