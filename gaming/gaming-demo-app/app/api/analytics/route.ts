/**
 * Product analytics (Amplitude / Mixpanel style): event segmentation over raw device events,
 * ordered onboarding funnel, weekly retention cohorts, retention curve, DAU/WAU/MAU and stickiness.
 * GET /api/analytics?title=1..4|ALL&platform=iOS|Android|ALL
 */
import { errorResponse, rows } from '@/lib/data';
import { platformParam, titleParam } from '@/lib/filters';

export const dynamic = 'force-dynamic';

const S = 'DEMO.MOBILE_GAMING';
const COHORT_WEEKS = 16;
const COHORT_DAYS = [1, 2, 3, 4, 5, 6, 7, 14, 21, 30, 45, 60, 90];

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const { id, name } = titleParam(url);
    const plat = platformParam(url);
    const ev = `(? = 'ALL' OR TO_VARCHAR(e.TITLE_ID) = ?) AND (? = 'ALL' OR e.PLATFORM = ?)`;
    const evB = [id, id, plat, plat];
    const nm = `(? = 'ALL' OR TITLE_NAME = ?) AND (? = 'ALL' OR PLATFORM = ?)`;
    const nmB = [name, name, plat, plat];
    const [events, hourly, funnel, byNetwork, cohorts, curve, engagement, sessions] = await Promise.all([
      rows(`SELECT e.EVENT_NAME event, COUNT(*) total, COUNT(DISTINCT e.PLAYER_ID) users,
              ROUND(DIV0(COUNT(*), COUNT(DISTINCT e.PLAYER_ID)), 2) per_user
            FROM ${S}.GAME_EVENTS e WHERE ${ev} GROUP BY 1 ORDER BY 2 DESC`, evB),
      rows(`SELECT TO_CHAR(DATE_TRUNC('hour', e.EVENT_TS), 'YYYY-MM-DD"T"HH24') h, e.EVENT_NAME event, COUNT(*) n
            FROM ${S}.GAME_EVENTS e WHERE ${ev} GROUP BY 1, 2 ORDER BY 1`, evB),
      rows(`SELECT SUM(INSTALLS) installs, SUM(TUTORIAL_COMPLETE) tutorial, SUM(REACHED_LEVEL_5) level5,
              SUM(REACHED_LEVEL_20) level20, SUM(FIRST_PURCHASE) purchase
            FROM ${S}.V_FUNNEL WHERE ${nm} AND INSTALL_MONTH >= DATEADD(month, -6, (SELECT MAX(INSTALL_MONTH) FROM ${S}.V_FUNNEL))`, nmB),
      rows(`SELECT NETWORK_NAME network, SUM(INSTALLS) installs, DIV0(SUM(TUTORIAL_COMPLETE), SUM(INSTALLS)) tutorial,
              DIV0(SUM(REACHED_LEVEL_20), SUM(INSTALLS)) level20, DIV0(SUM(FIRST_PURCHASE), SUM(INSTALLS)) purchase
            FROM ${S}.V_FUNNEL WHERE ${nm} AND INSTALL_MONTH >= DATEADD(month, -6, (SELECT MAX(INSTALL_MONTH) FROM ${S}.V_FUNNEL))
            GROUP BY 1 ORDER BY purchase DESC`, nmB),
      // Weekly install cohorts × day N from raw player activity. Only fully observed cells are returned
      // (the whole install week must be at least N days old).
      rows(`WITH m AS (SELECT MAX(KPI_DATE) d FROM ${S}.DAILY_KPIS),
            p AS (SELECT p.PLAYER_ID, DATE_TRUNC('week', p.INSTALL_DATE) wk FROM ${S}.PLAYERS p, m
                  WHERE p.INSTALL_DATE >= DATE_TRUNC('week', m.d) - 7 * ${COHORT_WEEKS - 1}
                    AND (? = 'ALL' OR TO_VARCHAR(p.TITLE_ID) = ?) AND (? = 'ALL' OR p.PLATFORM = ?)),
            c AS (SELECT wk, COUNT(*) n FROM p GROUP BY 1),
            a AS (SELECT p.wk, a.DAY_N day_n, COUNT(DISTINCT a.PLAYER_ID) active
                  FROM ${S}.PLAYER_ACTIVITY a JOIN p ON p.PLAYER_ID = a.PLAYER_ID
                  WHERE a.DAY_N IN (${COHORT_DAYS.join(', ')}) GROUP BY 1, 2)
            SELECT TO_CHAR(c.wk, 'YYYY-MM-DD') week, c.n size, a.day_n day, a.active / c.n r
            FROM c JOIN a USING (wk), m WHERE c.wk + 6 + a.day_n <= m.d ORDER BY 1 DESC, 3`, evB),
      rows(`SELECT DAY_N day, DIV0(SUM(ACTIVE), SUM(COHORT_SIZE)) retention, DIV0(SUM(CUM_ARPU_USD * COHORT_SIZE), SUM(COHORT_SIZE)) arpu
            FROM ${S}.RETENTION_CURVE WHERE (? = 'ALL' OR TO_VARCHAR(TITLE_ID) = ?) AND DAY_N <= 90 AND DAY_N > 0
              AND COHORT_MONTH >= DATEADD(month, -9, (SELECT MAX(COHORT_MONTH) FROM ${S}.RETENTION_CURVE))
            GROUP BY 1 ORDER BY 1`, [id, id]),
      rows(`SELECT TO_CHAR(ACTIVITY_DATE, 'YYYY-MM-DD') d, SUM(DAU) dau, SUM(WAU) wau, SUM(MAU) mau, DIV0(SUM(DAU), SUM(MAU)) stickiness
            FROM ${S}.V_ENGAGEMENT WHERE (? = 'ALL' OR TO_VARCHAR(TITLE_ID) = ?)
              AND ACTIVITY_DATE > (SELECT MAX(ACTIVITY_DATE) FROM ${S}.V_ENGAGEMENT) - 180
            GROUP BY 1 ORDER BY 1`, [id, id]),
      rows(`SELECT t.TITLE_NAME title, DIV0(SUM(k.PLAYTIME_MIN), SUM(k.SESSIONS)) session_min, DIV0(SUM(k.SESSIONS), SUM(k.DAU)) sessions_per_dau
            FROM ${S}.DAILY_KPIS k JOIN ${S}.TITLES t ON t.TITLE_ID = k.TITLE_ID
            WHERE k.KPI_DATE > (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS) - 30 AND (? = 'ALL' OR k.PLATFORM = ?)
            GROUP BY 1 ORDER BY 2 DESC`, [plat, plat]),
    ]);
    return Response.json({ events, hourly, funnel: funnel[0] ?? null, byNetwork, cohorts, cohortDays: COHORT_DAYS, curve, engagement, sessions });
  } catch (e) {
    return errorResponse(e, 'analytics');
  }
}
