/** Live Ops: action log (LIVEOPS_ACTIONS), live-ops event calendar with measured lift, offer catalog and title list. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const S = 'DEMO.MOBILE_GAMING';

export async function GET() {
  try {
    const [actions, events, offers, titles] = await Promise.all([
      rows(`SELECT a.ACTION_ID id, TO_CHAR(a.CREATED_AT, 'YYYY-MM-DD HH24:MI') created, a.ACTION_TYPE type, t.TITLE_NAME title,
              a.TARGET target, a.DETAILS details, a.EXPECTED_IMPACT_USD impact, a.STATUS status, a.CREATED_BY created_by
            FROM ${S}.LIVEOPS_ACTIONS a LEFT JOIN ${S}.TITLES t ON t.TITLE_ID = a.TITLE_ID
            ORDER BY a.CREATED_AT DESC LIMIT 60`),
      rows(`SELECT e.EVENT_ID id, t.TITLE_NAME title, e.EVENT_NAME name, TO_CHAR(e.START_DATE, 'YYYY-MM-DD') start_date,
              TO_CHAR(e.END_DATE, 'YYYY-MM-DD') end_date, e.ENGAGEMENT_LIFT - 1 dau_lift, e.REVENUE_LIFT - 1 rev_lift
            FROM ${S}.LIVEOPS_EVENTS e JOIN ${S}.TITLES t ON t.TITLE_ID = e.TITLE_ID
            WHERE e.END_DATE >= DATEADD(day, -90, (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS))
              AND e.START_DATE <= DATEADD(day, 30, (SELECT MAX(KPI_DATE) FROM ${S}.DAILY_KPIS)) ORDER BY e.START_DATE DESC LIMIT 24`),
      rows(`SELECT OFFER_ID id, OFFER_NAME name, OFFER_TYPE type, PRICE_USD price FROM ${S}.OFFERS ORDER BY PRICE_USD`),
      rows(`SELECT TITLE_ID id, TITLE_NAME name FROM ${S}.TITLES ORDER BY 1`),
    ]);
    return Response.json({ actions, events, offers, titles });
  } catch (e) {
    return errorResponse(e, 'liveops');
  }
}
