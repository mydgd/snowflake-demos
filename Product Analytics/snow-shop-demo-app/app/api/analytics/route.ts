/**
 * Product analytics (Amplitude / Mixpanel style): event segmentation over raw clickstream, ordered lifecycle funnel,
 * session funnel, weekly retention cohorts, retention curve, DAU/WAU/MAU + stickiness and A/B test results.
 * GET /api/analytics?platform=Web|iOS|Android|ALL&region=North America|Europe|MEA|APAC|ALL
 */
import { errorResponse, rows } from '@/lib/data';
import { platformParam, regionParam } from '@/lib/filters';

export const dynamic = 'force-dynamic';

const S = 'DEMO.PRODUCT_ANALYTICS';
const COHORT_WEEKS = 16;
const COHORT_DAYS = [1, 2, 3, 4, 5, 6, 7, 14, 21, 30, 45, 60, 90];

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const plat = platformParam(url);
    const region = regionParam(url);
    // Platform + region filter on any table with PLATFORM and COUNTRY_CODE columns (alias x).
    const f = `(? = 'ALL' OR x.PLATFORM = ?) AND (? = 'ALL' OR x.COUNTRY_CODE IN (SELECT COUNTRY_CODE FROM ${S}.COUNTRIES WHERE REGION = ?))`;
    const fb = [plat, plat, region, region];
    const [events, hourly, funnel, byChannel, session, cohorts, curve, engagement, ab] = await Promise.all([
      rows(`SELECT x.EVENT_NAME event, COUNT(*) total, COUNT(DISTINCT x.USER_ID) users,
              ROUND(DIV0(COUNT(*), COUNT(DISTINCT x.USER_ID)), 2) per_user
            FROM ${S}.SHOP_EVENTS x WHERE ${f} GROUP BY 1 ORDER BY 2 DESC`, fb),
      rows(`SELECT TO_CHAR(DATE_TRUNC('hour', x.EVENT_TS), 'YYYY-MM-DD"T"HH24') h, x.EVENT_NAME event, COUNT(*) n
            FROM ${S}.SHOP_EVENTS x WHERE ${f} GROUP BY 1, 2 ORDER BY 1`, fb),
      rows(`SELECT SUM(SIGNUPS) signups, SUM(ONBOARDING_COMPLETE) onboarding, SUM(FIRST_CART) first_cart,
              SUM(FIRST_ORDER) first_order, SUM(REPEAT_BUYER) repeat_buyer
            FROM ${S}.V_FUNNEL x WHERE ${f} AND SIGNUP_MONTH >= DATEADD(month, -6, (SELECT MAX(SIGNUP_MONTH) FROM ${S}.V_FUNNEL))
              AND SIGNUP_MONTH < (SELECT MAX(SIGNUP_MONTH) FROM ${S}.V_FUNNEL)`, fb),
      rows(`SELECT CHANNEL_NAME channel, SUM(SIGNUPS) signups, DIV0(SUM(ONBOARDING_COMPLETE), SUM(SIGNUPS)) onboarding,
              DIV0(SUM(FIRST_ORDER), SUM(SIGNUPS)) first_order, DIV0(SUM(REPEAT_BUYER), SUM(FIRST_ORDER)) repeat_rate
            FROM ${S}.V_FUNNEL x WHERE ${f} AND SIGNUP_MONTH >= DATEADD(month, -6, (SELECT MAX(SIGNUP_MONTH) FROM ${S}.V_FUNNEL))
              AND SIGNUP_MONTH < (SELECT MAX(SIGNUP_MONTH) FROM ${S}.V_FUNNEL)
            GROUP BY 1 ORDER BY first_order DESC`, fb),
      rows(`SELECT x.PLATFORM platform, SUM(SESSIONS) sessions, SUM(VIEWED_ITEM) viewed, SUM(ADDED_TO_CART) carted,
              SUM(BEGAN_CHECKOUT) checkout, SUM(PURCHASED) purchased, SUM(CHECKOUT_ERRORS) errors
            FROM ${S}.V_SESSION_FUNNEL x WHERE ${f} GROUP BY 1 ORDER BY 1 DESC`, fb),
      // Weekly signup cohorts × day N from raw user activity. Only fully observed cells are returned
      // (the whole signup week must be at least N days old).
      rows(`WITH m AS (SELECT MAX(KPI_DATE) d FROM ${S}.DAILY_KPIS),
            p AS (SELECT x.USER_ID, DATE_TRUNC('week', x.SIGNUP_DATE) wk FROM ${S}.USERS x, m
                  WHERE x.SIGNUP_DATE >= DATE_TRUNC('week', m.d) - 7 * ${COHORT_WEEKS - 1} AND ${f}),
            c AS (SELECT wk, COUNT(*) n FROM p GROUP BY 1),
            a AS (SELECT p.wk, a.DAY_N day_n, COUNT(DISTINCT a.USER_ID) active
                  FROM ${S}.USER_ACTIVITY a JOIN p ON p.USER_ID = a.USER_ID
                  WHERE a.DAY_N IN (${COHORT_DAYS.join(', ')}) GROUP BY 1, 2)
            SELECT TO_CHAR(c.wk, 'YYYY-MM-DD') week, c.n size, a.day_n day, a.active / c.n r
            FROM c JOIN a USING (wk), m WHERE c.wk + 6 + a.day_n <= m.d ORDER BY 1 DESC, 3`, fb),
      rows(`SELECT DAY_N day, DIV0(SUM(ACTIVE), SUM(COHORT_SIZE)) retention, DIV0(SUM(CUM_REV_PER_USER_USD * COHORT_SIZE), SUM(COHORT_SIZE)) rev
            FROM ${S}.RETENTION_CURVE WHERE (? = 'ALL' OR PLATFORM = ?) AND DAY_N <= 90 AND DAY_N > 0
              AND COHORT_MONTH >= DATEADD(month, -9, (SELECT MAX(COHORT_MONTH) FROM ${S}.RETENTION_CURVE))
            GROUP BY 1 ORDER BY 1`, [plat, plat]),
      rows(`SELECT TO_CHAR(ACTIVITY_DATE, 'YYYY-MM-DD') d, SUM(DAU) dau, SUM(WAU) wau, SUM(MAU) mau, DIV0(SUM(DAU), SUM(MAU)) stickiness
            FROM ${S}.V_ENGAGEMENT WHERE (? = 'ALL' OR PLATFORM = ?)
              AND ACTIVITY_DATE > (SELECT MAX(ACTIVITY_DATE) FROM ${S}.V_ENGAGEMENT) - 180
            GROUP BY 1 ORDER BY 1`, [plat, plat]),
      rows(`SELECT EXPERIMENT_ID id, EXPERIMENT_NAME name, PLATFORM platform, PRIMARY_METRIC metric, STATUS status,
              CONTROL_DESC control_desc, TREATMENT_DESC treatment_desc,
              MAX(IFF(VARIANT = 'Control', USERS, NULL)) + MAX(IFF(VARIANT = 'Treatment', USERS, NULL)) users,
              MAX(IFF(VARIANT = 'Control', PRIMARY_RATE, NULL)) control_rate, MAX(IFF(VARIANT = 'Treatment', PRIMARY_RATE, NULL)) treatment_rate,
              ANY_VALUE(PRIMARY_LIFT) lift, ANY_VALUE(P_VALUE) p_value, ANY_VALUE(VERDICT) verdict
            FROM ${S}.V_AB_RESULTS GROUP BY 1, 2, 3, 4, 5, 6, 7 ORDER BY 1`),
    ]);
    return Response.json({ events, hourly, funnel: funnel[0] ?? null, byChannel, session, cohorts, cohortDays: COHORT_DAYS, curve, engagement, ab });
  } catch (e) {
    return errorResponse(e, 'analytics');
  }
}
