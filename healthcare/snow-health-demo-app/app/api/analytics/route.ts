/**
 * Patient Flow analytics. GET /api/analytics?region=&dept=&days=
 * Filter values are allow-listed and bound; dates are formatted in SQL.
 */
import { DEPT_LIST, REGION_LIST } from '@/lib/lists';
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.HEALTHCARE';

export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    const region = REGION_LIST.includes(q.get('region') ?? '') ? q.get('region')! : 'ALL';
    const dept = DEPT_LIST.includes(q.get('dept') ?? '') ? q.get('dept')! : 'ALL';
    const days = [30, 90, 365].includes(Number(q.get('days'))) ? Number(q.get('days')) : 90;
    const f = `(? = 'ALL' OR h.REGION = ?) AND (? = 'ALL' OR d.DEPT_NAME = ?)`;
    const fb = [region, region, dept, dept];
    const J = `${S}.DAILY_ACTIVITY a JOIN ${S}.HOSPITALS h ON h.HOSPITAL_ID=a.HOSPITAL_ID JOIN ${S}.DEPARTMENTS d ON d.DEPT_ID=a.DEPT_ID`;

    const [monthly, depts, flu, edHeat, campaigns, hospitals] = await Promise.all([
      rows(`SELECT YEAR(a.DATE_DAY) yr, MONTH(a.DATE_DAY) mon, SUM(a.ADMISSIONS) admissions, DIV0(SUM(a.OCCUPIED_BEDS),SUM(a.BED_CAPACITY)) occupancy
            FROM ${J} WHERE ${f} AND a.DATE_DAY < DATE_TRUNC('month',CURRENT_DATE()) GROUP BY 1,2 ORDER BY 1,2`, fb),
      rows(`SELECT d.DEPT_NAME dept, d.SERVICE_LINE line,
              SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.ADMISSIONS,0)) admissions,
              SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.REVENUE_TRY,0)) revenue,
              DIV0(SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.REVENUE_TRY-a.COST_TRY,0)),SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.REVENUE_TRY,0))) margin,
              DIV0(SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.OCCUPIED_BEDS,0)),SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.BED_CAPACITY,0))) occupancy,
              DIV0(SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.ADMISSIONS,0)),SUM(IFF(a.DATE_DAY < DATEADD(day,-${days},CURRENT_DATE()),a.ADMISSIONS,0)))-1 growth
            FROM ${J} WHERE (? = 'ALL' OR h.REGION = ?) AND a.DATE_DAY >= DATEADD(day,-${2 * days},CURRENT_DATE())
            GROUP BY 1,2 ORDER BY revenue DESC`, [region, region]),
      rows(`SELECT TO_CHAR(DATE_TRUNC('week',a.DATE_DAY),'YYYY-MM-DD') wk, AVG(c.FLU_INDEX) flu,
              SUM(IFF(d.FLU_SENSITIVITY>=1.6,a.ADMISSIONS,0))/7 respiratory, SUM(IFF(d.FLU_SENSITIVITY<1.6,a.ADMISSIONS,0))/7 other
            FROM ${J} JOIN ${S}.CALENDAR c ON c.DATE_DAY=a.DATE_DAY
            WHERE (? = 'ALL' OR h.REGION = ?) AND a.DATE_DAY >= DATEADD(day,-730,CURRENT_DATE()) AND a.DATE_DAY < DATE_TRUNC('week',CURRENT_DATE())
            GROUP BY 1 ORDER BY 1`, [region, region]),
      rows(`SELECT DAYOFWEEKISO(e.DATE_DAY) dow, e.HR hr, AVG(e.ARRIVALS) arrivals, AVG(e.AVG_WAIT_MIN) wait
            FROM ${S}.ED_HOURLY e JOIN ${S}.HOSPITALS h ON h.HOSPITAL_ID=e.HOSPITAL_ID
            WHERE (? = 'ALL' OR h.REGION = ?) AND e.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()) GROUP BY 1,2 ORDER BY 1,2`, [region, region]),
      rows(`SELECT d.DEPT_NAME dept, AVG(IFF(a.IN_CAMPAIGN, a.ADMISSIONS, NULL)) in_campaign, AVG(IFF(NOT a.IN_CAMPAIGN, a.ADMISSIONS, NULL)) baseline
            FROM ${J} WHERE (? = 'ALL' OR h.REGION = ?) AND a.DATE_DAY >= DATEADD(day,-365,CURRENT_DATE()) AND DAYOFWEEKISO(a.DATE_DAY) <= 5
              AND d.DEPT_NAME IN (SELECT DISTINCT DEPT_NAME FROM ${S}.CAMPAIGNS)
            GROUP BY 1 ORDER BY 1`, [region, region]),
      rows(`SELECT h.HOSPITAL_ID id, h.CITY city, h.TIER tier,
              SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.ADMISSIONS,0)) admissions,
              SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.REVENUE_TRY,0)) revenue,
              DIV0(SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.OCCUPIED_BEDS,0)),SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.BED_CAPACITY,0))) occupancy,
              AVG(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.ED_AVG_WAIT_MIN,NULL)) ed_wait,
              DIV0(SUM(IFF(a.DATE_DAY >= DATEADD(day,-${days},CURRENT_DATE()),a.ADMISSIONS,0)),SUM(IFF(a.DATE_DAY < DATEADD(day,-${days},CURRENT_DATE()),a.ADMISSIONS,0)))-1 growth
            FROM ${J} WHERE ${f} AND a.DATE_DAY >= DATEADD(day,-${2 * days},CURRENT_DATE())
            GROUP BY 1,2,3 ORDER BY admissions DESC`, fb),
    ]);
    return Response.json({ monthly, depts, flu, edHeat, campaigns, hospitals, filters: { region, dept, days } });
  } catch (e) {
    return errorResponse(e, 'analytics');
  }
}
