/**
 * UA & LTV: network scorecard (spend, CPI, ROAS, predicted D180 LTV), daily spend/installs, LTV vs CPI by segment,
 * and the LTV-driven campaign budget plan. GET /api/growth?title=1..4|ALL
 */
import { errorResponse, rows } from '@/lib/data';
import { titleParam } from '@/lib/filters';

export const dynamic = 'force-dynamic';

const S = 'DEMO.MOBILE_GAMING';

export async function GET(req: Request) {
  try {
    const { id, name } = titleParam(new URL(req.url));
    const tn = `(? = 'ALL' OR TITLE_NAME = ?)`;
    const [networks, ltv, daily, segments, plan] = await Promise.all([
      rows(`SELECT NETWORK_NAME network, SUM(SPEND_USD) spend, SUM(INSTALLS) installs, DIV0(SUM(SPEND_USD), SUM(INSTALLS)) cpi,
              DIV0(SUM(ROAS_D7 * SPEND_USD), SUM(SPEND_USD)) roas_d7, DIV0(SUM(ROAS_D30 * SPEND_USD), SUM(SPEND_USD)) roas_d30,
              DIV0(SUM(D7_RETENTION * INSTALLS), SUM(INSTALLS)) d7, DIV0(SUM(CLICKS), SUM(IMPRESSIONS)) ctr
            FROM ${S}.V_UA_PERFORMANCE WHERE ${tn} GROUP BY 1 ORDER BY spend DESC`, [name, name]),
      rows(`SELECT NETWORK_NAME network, SUM(PLAYERS) players, DIV0(SUM(CPI_USD * PLAYERS), SUM(PLAYERS)) cpi,
              DIV0(SUM(LTV_D7_USD * PLAYERS), SUM(PLAYERS)) ltv_d7, DIV0(SUM(LTV_D30_USD * PLAYERS), SUM(PLAYERS)) ltv_d30,
              DIV0(SUM(PREDICTED_LTV_D180_USD * PLAYERS), SUM(PLAYERS)) ltv_d180,
              DIV0(SUM(PREDICTED_MARGIN_PER_USER_USD * PLAYERS), SUM(PLAYERS)) margin
            FROM ${S}.LTV_PREDICTIONS WHERE ${tn} GROUP BY 1 ORDER BY ltv_d180 DESC`, [name, name]),
      rows(`SELECT TO_CHAR(u.UA_DATE, 'YYYY-MM-DD') d, n.NETWORK_NAME network, SUM(u.SPEND_USD) spend, SUM(u.INSTALLS) installs
            FROM ${S}.UA_DAILY u JOIN ${S}.UA_NETWORKS n ON n.NETWORK_ID = u.NETWORK_ID
            WHERE u.UA_DATE > (SELECT MAX(UA_DATE) FROM ${S}.UA_DAILY) - 90 AND (? = 'ALL' OR TO_VARCHAR(u.TITLE_ID) = ?)
            GROUP BY 1, 2 ORDER BY 1`, [id, id]),
      rows(`SELECT TITLE_NAME title, NETWORK_NAME network, COUNTRY_CODE country, PLATFORM platform, PLAYERS players, CPI_USD cpi,
              PREDICTED_LTV_D180_USD ltv, PREDICTED_ROAS_D180 roas
            FROM ${S}.LTV_PREDICTIONS WHERE ${tn} AND CPI_USD > 0`, [name, name]),
      rows(`SELECT CAMPAIGN_ID id, CAMPAIGN_NAME campaign, NETWORK_NAME network, TITLE_NAME title, COUNTRY_CODE country,
              CURRENT_DAILY_SPEND_USD current_spend, RECOMMENDED_DAILY_SPEND_USD recommended_spend, DAILY_INSTALLS installs,
              CPI_USD cpi, PREDICTED_LTV_D180_USD ltv, PREDICTED_ROAS_D180 roas, RECOMMENDATION reco
            FROM ${S}.UA_BUDGET_PLAN WHERE ${tn}
            ORDER BY ABS(RECOMMENDED_DAILY_SPEND_USD - CURRENT_DAILY_SPEND_USD) DESC`, [name, name]),
    ]);
    return Response.json({ networks, ltv, daily, segments, plan });
  } catch (e) {
    return errorResponse(e, 'growth');
  }
}
