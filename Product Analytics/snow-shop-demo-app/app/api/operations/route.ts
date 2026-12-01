/** Operations: action log (SHOP_ACTIONS), checkout capacity plan, marketing budget plan, checkout health and the campaign calendar. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const S = 'DEMO.PRODUCT_ANALYTICS';

export async function GET() {
  try {
    const [actions, capacity, budget, health, campaigns, categories] = await Promise.all([
      rows(`SELECT ACTION_ID id, TO_CHAR(CREATED_AT, 'YYYY-MM-DD HH24:MI') created, ACTION_TYPE type, TARGET target, DETAILS details,
              EXPECTED_IMPACT_USD impact, STATUS status, CREATED_BY created_by
            FROM ${S}.SHOP_ACTIONS ORDER BY CREATED_AT DESC LIMIT 60`),
      rows(`SELECT REGION region, SERVICE_NAME service, CAPACITY_RPS capacity, REQUIRED_RPS required, PEAK_UTILISATION_PCT util,
              TO_CHAR(PEAK_DATE, 'YYYY-MM-DD') peak_date, PEAK_ORDERS peak_orders, RECOMMENDATION recommendation, EXTRA_NODES extra_nodes
            FROM ${S}.CAPACITY_PLAN ORDER BY PEAK_UTILISATION_PCT DESC`),
      rows(`SELECT CHANNEL_NAME channel, COUNTRY_CODE country, CURRENT_DAILY_SPEND_USD current_spend, RECOMMENDED_DAILY_SPEND_USD new_spend,
              PREDICTED_LTV_D180_USD ltv, CAC_USD cac, MARGIN_ROAS_D180 roas, RECOMMENDATION recommendation
            FROM ${S}.MARKETING_BUDGET_PLAN ORDER BY IFF(RECOMMENDATION = 'MAINTAIN', 1, 0), ABS(RECOMMENDED_DAILY_SPEND_USD - CURRENT_DAILY_SPEND_USD) DESC`),
      rows(`SELECT PLATFORM platform, APP_VERSION version, SESSIONS sessions, CHECKOUTS checkouts, CHECKOUT_ERRORS errors,
              CHECKOUT_ERROR_PCT error_pct, AVG_LATENCY_MS avg_latency, P95_LATENCY_MS p95_latency
            FROM ${S}.V_PLATFORM_HEALTH ORDER BY CHECKOUT_ERROR_PCT DESC`),
      rows(`SELECT CAMPAIGN_ID id, CAMPAIGN_NAME name, CATEGORY category, CAMPAIGN_TYPE type, TO_CHAR(START_DATE, 'YYYY-MM-DD') start_date,
              TO_CHAR(END_DATE, 'YYYY-MM-DD') end_date, DISCOUNT_PCT discount, TRAFFIC_LIFT - 1 traffic_lift, CONVERSION_LIFT - 1 conv_lift
            FROM ${S}.CAMPAIGNS
            WHERE END_DATE >= DATEADD(day, -45, (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS))
              AND START_DATE <= DATEADD(day, 45, (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS)) ORDER BY START_DATE DESC LIMIT 12`),
      rows(`SELECT g.CATEGORY name, g.PRICE_ELASTICITY elasticity, g.MARGIN margin, SUM(d.ORDERS) orders7, SUM(d.REVENUE_USD) rev7, SUM(d.GROSS_MARGIN_USD) gm7
            FROM ${S}.CATEGORIES g LEFT JOIN ${S}.CATEGORY_DAILY d ON d.CATEGORY = g.CATEGORY
              AND d.KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.CATEGORY_DAILY) - 7
            GROUP BY 1, 2, 3, g.ORDER_SHARE ORDER BY g.ORDER_SHARE DESC`),
    ]);
    return Response.json({ actions, capacity, budget, health, campaigns, categories });
  } catch (e) {
    return errorResponse(e, 'operations');
  }
}
