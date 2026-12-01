/**
 * Metric tree inputs. Returns additive daily sums (so every ratio metric is computed the same way over any window),
 * the same sums per title for the selected window, and strategy cards from A/B results, the UA plan and live-ops events.
 * GET /api/tree?title=1..4|ALL&platform=iOS|Android|ALL&days=7|30|90
 */
import { errorResponse, rows } from '@/lib/data';
import { platformParam, titleParam } from '@/lib/filters';

export const dynamic = 'force-dynamic';

const S = 'DEMO.MOBILE_GAMING';
const DAYS = [7, 30, 90];

// One row per (day[, title]) with every additive input the tree needs. Cohort columns are keyed by install date;
// D7 / first-purchase columns only count cohorts at least 7 days old, so recent days are not biased low.
function sumsSql(byTitle: boolean) {
  const g = byTitle ? 'TITLE_ID' : 'NULL';
  const k = `(? = 'ALL' OR TO_VARCHAR(TITLE_ID) = ?) AND (? = 'ALL' OR PLATFORM = ?)`;
  const window = byTitle ? `BETWEEN (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - ? + 1 AND (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS)` : `> (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 400`;
  return `
    WITH k AS (SELECT ${byTitle ? 'TITLE_ID g, NULL' : 'NULL g, KPI_DATE'} d, SUM(TOTAL_REVENUE_USD) revenue, SUM(IAP_REVENUE_USD) iap, SUM(AD_REVENUE_USD) ad,
                 SUM(DAU) dau, SUM(PAYERS) payers, SUM(INSTALLS) installs, COUNT(DISTINCT KPI_DATE) days
               FROM ${S}.DAILY_KPIS WHERE ${k} AND KPI_DATE ${window} GROUP BY 1, 2),
         c AS (SELECT ${g} g, ${byTitle ? 'NULL' : 'INSTALL_DATE'} d, COUNT(*) coh, SUM(RET_D1) d1, COUNT_IF(AGE_DAYS > 7) coh7,
                 SUM(IFF(AGE_DAYS > 7, RET_D7, 0)) d7, SUM(TUTORIAL_COMPLETE) tut,
                 COUNT_IF(AGE_DAYS > 7 AND FIRST_PURCHASE_DAY_N <= 7) fp7
               FROM ${S}.PLAYER_SUMMARY WHERE ${k} AND INSTALL_DATE ${window} GROUP BY 1, 2),
         e AS (SELECT ${g} g, ${byTitle ? 'NULL' : 'ACTIVITY_DATE'} d, SUM(DAU) e_dau, SUM(MAU) e_mau
               FROM ${S}.V_ENGAGEMENT WHERE (? = 'ALL' OR TO_VARCHAR(TITLE_ID) = ?) AND ACTIVITY_DATE ${window} GROUP BY 1, 2)
    SELECT ${byTitle ? 't.TITLE_NAME title' : `TO_CHAR(k.d, 'YYYY-MM-DD') d`}, k.revenue, k.iap, k.ad, k.dau, k.payers, k.installs, k.days,
      COALESCE(c.coh, 0) coh, COALESCE(c.d1, 0) d1, COALESCE(c.coh7, 0) coh7, COALESCE(c.d7, 0) d7, COALESCE(c.tut, 0) tut, COALESCE(c.fp7, 0) fp7,
      COALESCE(e.e_dau, 0) e_dau, COALESCE(e.e_mau, 0) e_mau
    FROM k LEFT JOIN c ON c.g IS NOT DISTINCT FROM k.g AND c.d IS NOT DISTINCT FROM k.d
           LEFT JOIN e ON e.g IS NOT DISTINCT FROM k.g AND e.d IS NOT DISTINCT FROM k.d
           ${byTitle ? `JOIN ${S}.TITLES t ON t.TITLE_ID = k.g` : ''}
    ORDER BY 1`;
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const { id } = titleParam(url);
    const plat = platformParam(url);
    const days = DAYS.includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 30;
    const base = [id, id, plat, plat];
    const [daily, byTitle, ab, plan, events] = await Promise.all([
      rows(sumsSql(false), [...base, ...base, id, id]),
      rows(sumsSql(true), [...base, days, ...base, days, id, id, days]),
      rows(`SELECT EXPERIMENT_ID id, EXPERIMENT_NAME name, TITLE_NAME title, PRIMARY_METRIC metric, PRIMARY_LIFT lift, P_VALUE p, VERDICT verdict, STATUS status
            FROM ${S}.V_AB_RESULTS WHERE VARIANT = 'Treatment' ORDER BY IFF(VERDICT = 'Treatment wins', 0, 1), P_VALUE`),
      rows(`SELECT COUNT_IF(RECOMMENDATION = 'SCALE UP') scale_up, COUNT_IF(RECOMMENDATION = 'CUT') cut,
              SUM(RECOMMENDED_DAILY_SPEND_USD - CURRENT_DAILY_SPEND_USD) delta_day, SUM(CURRENT_DAILY_SPEND_USD) current_day
            FROM ${S}.UA_BUDGET_PLAN`),
      rows(`SELECT t.TITLE_NAME title, e.EVENT_NAME name, TO_CHAR(e.START_DATE, 'YYYY-MM-DD') start_date, e.ENGAGEMENT_LIFT - 1 dau_lift, e.REVENUE_LIFT - 1 rev_lift
            FROM ${S}.LIVEOPS_EVENTS e JOIN ${S}.TITLES t ON t.TITLE_ID = e.TITLE_ID
            WHERE e.START_DATE <= (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) ORDER BY e.START_DATE DESC LIMIT 3`),
    ]);
    return Response.json({ days, daily, byTitle, ab, plan: plan[0] ?? null, events });
  } catch (e) {
    return errorResponse(e, 'tree');
  }
}
