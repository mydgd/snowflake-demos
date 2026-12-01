/**
 * Metric tree inputs. Returns additive daily sums (so every ratio metric is computed the same way over any window),
 * the same sums per platform for the selected window, and strategy cards from A/B results and the marketing budget plan.
 * GET /api/tree?platform=Web|iOS|Android|ALL&region=North America|Europe|MEA|APAC|ALL&days=7|30|90
 */
import { errorResponse, rows } from '@/lib/data';
import { daysParam, platformParam, regionParam } from '@/lib/filters';

export const dynamic = 'force-dynamic';

const S = 'DEMO.PRODUCT_ANALYTICS';

// One row per (day | platform) with every additive input the tree needs. Cohort columns are keyed by signup date;
// D7 columns only count cohorts at least 7 days old, so recent days are not biased low.
function sumsSql(byPlatform: boolean) {
  const g = byPlatform ? 'PLATFORM' : 'NULL';
  const k = `(? = 'ALL' OR PLATFORM = ?) AND (? = 'ALL' OR COUNTRY_CODE IN (SELECT COUNTRY_CODE FROM ${S}.COUNTRIES WHERE REGION = ?))`;
  const window = byPlatform
    ? `BETWEEN (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - ? + 1 AND (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS)`
    : `> (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 400`;
  return `
    WITH k AS (SELECT ${byPlatform ? 'PLATFORM g, NULL' : 'NULL g, KPI_DATE'} d, SUM(REVENUE_USD) revenue, SUM(ORDERS) orders, SUM(SESSIONS) sessions,
                 SUM(DAU) dau, SUM(SIGNUPS) signups, SUM(CART_USERS) carts, SUM(CHECKOUT_USERS) checkouts, SUM(ITEMS) items,
                 COUNT(DISTINCT KPI_DATE) days
               FROM ${S}.DAILY_KPIS WHERE ${k} AND KPI_DATE ${window} GROUP BY 1, 2),
         c AS (SELECT ${g} g, ${byPlatform ? 'NULL' : 'SIGNUP_DATE'} d, COUNT_IF(AGE_DAYS > 7) coh7, SUM(IFF(AGE_DAYS > 7, RET_D7, 0)) d7
               FROM ${S}.USER_SUMMARY WHERE ${k} AND SIGNUP_DATE ${window} GROUP BY 1, 2)
    SELECT ${byPlatform ? 'k.g platform' : `TO_CHAR(k.d, 'YYYY-MM-DD') d`}, k.revenue, k.orders, k.sessions, k.dau, k.signups, k.carts, k.checkouts, k.items, k.days,
      COALESCE(c.coh7, 0) coh7, COALESCE(c.d7, 0) d7
    FROM k LEFT JOIN c ON c.g IS NOT DISTINCT FROM k.g AND c.d IS NOT DISTINCT FROM k.d
    ORDER BY 1`;
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const plat = platformParam(url);
    const region = regionParam(url);
    const days = daysParam(url, [7, 30, 90], 30);
    const base = [plat, plat, region, region];
    const [daily, byPlatform, ab, plan] = await Promise.all([
      rows(sumsSql(false), [...base, ...base]),
      rows(sumsSql(true), [...base, days, ...base, days]),
      rows(`SELECT EXPERIMENT_ID id, EXPERIMENT_NAME name, PLATFORM platform, PRIMARY_METRIC metric, PRIMARY_LIFT lift, P_VALUE p, VERDICT verdict, STATUS status
            FROM ${S}.V_AB_RESULTS WHERE VARIANT = 'Treatment' ORDER BY IFF(VERDICT = 'Treatment wins', 0, 1), P_VALUE`),
      rows(`SELECT COUNT_IF(RECOMMENDATION = 'SCALE UP') scale_up, COUNT_IF(RECOMMENDATION = 'CUT') cut,
              SUM(RECOMMENDED_DAILY_SPEND_USD - CURRENT_DAILY_SPEND_USD) delta_day, SUM(CURRENT_DAILY_SPEND_USD) current_day
            FROM ${S}.MARKETING_BUDGET_PLAN`),
    ]);
    return Response.json({ days, daily, byPlatform, ab, plan: plan[0] ?? null });
  } catch (e) {
    return errorResponse(e, 'tree');
  }
}
