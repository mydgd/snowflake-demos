/** Command Center data: 30-day KPIs vs prior 30 days, 120-day daily trend, hospitals (map), service lines. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';
const S = 'DEMO.HEALTHCARE';

const KPI = (from: number, to: number) => `
  SELECT SUM(ADMISSIONS) admissions, SUM(IFF(DEPT_ID=1,ADMISSIONS,0)) ed_visits, SUM(DISCHARGES) discharges,
    DIV0(SUM(OCCUPIED_BEDS),SUM(BED_CAPACITY)) occupancy, SUM(REVENUE_TRY) revenue, SUM(REVENUE_TRY-COST_TRY) margin,
    AVG(ED_AVG_WAIT_MIN) ed_wait, DIV0(SUM(IFF(DEPT_ID<>1,OCCUPIED_BEDS,0)),SUM(IFF(DEPT_ID<>1,DISCHARGES,0))) los
  FROM ${S}.DAILY_ACTIVITY WHERE DATE_DAY BETWEEN DATEADD(day,-${from},CURRENT_DATE()) AND DATEADD(day,-${to},CURRENT_DATE())`;

export async function GET() {
  try {
    const [cur, prev, daily, hospitals, lines, asOf] = await Promise.all([
      rows(KPI(30, 1)),
      rows(KPI(60, 31)),
      rows(`SELECT TO_CHAR(a.DATE_DAY,'YYYY-MM-DD') d, SUM(a.ADMISSIONS) admissions, SUM(IFF(a.DEPT_ID=1,a.ADMISSIONS,0)) ed,
              DIV0(SUM(a.OCCUPIED_BEDS),SUM(a.BED_CAPACITY)) occupancy, MAX(c.HOLIDAY) holiday, MAX(c.FLU_INDEX) flu
            FROM ${S}.DAILY_ACTIVITY a JOIN ${S}.CALENDAR c ON c.DATE_DAY=a.DATE_DAY
            WHERE a.DATE_DAY >= DATEADD(day,-120,CURRENT_DATE()) GROUP BY 1 ORDER BY 1`),
      rows(`WITH a AS (SELECT HOSPITAL_ID,
                SUM(IFF(DATE_DAY >= DATEADD(day,-30,CURRENT_DATE()),ADMISSIONS,0)) adm,
                SUM(IFF(DATE_DAY < DATEADD(day,-30,CURRENT_DATE()),ADMISSIONS,0)) adm_prev
              FROM ${S}.DAILY_ACTIVITY WHERE DATE_DAY >= DATEADD(day,-60,CURRENT_DATE()) GROUP BY 1),
            b AS (SELECT HOSPITAL_ID, DIV0(SUM(OCCUPIED_BEDS),SUM(BED_CAPACITY+OVERFLOW_BEDS_OPEN)) occ,
                DIV0(SUM(IFF(DEPT_ID=2,OCCUPIED_BEDS,0)),SUM(IFF(DEPT_ID=2,BED_CAPACITY+OVERFLOW_BEDS_OPEN,0))) icu,
                SUM(BED_CAPACITY) beds FROM ${S}.BED_STATE GROUP BY 1)
            SELECT h.HOSPITAL_ID id, h.HOSPITAL_NAME name, h.CITY city, h.REGION region, h.TIER tier, h.LAT lat, h.LON lon,
              a.adm admissions, DIV0(a.adm,a.adm_prev)-1 growth, b.occ occupancy, b.icu icu, b.beds beds
            FROM ${S}.HOSPITALS h JOIN a USING(HOSPITAL_ID) JOIN b USING(HOSPITAL_ID) ORDER BY admissions DESC`),
      rows(`SELECT d.SERVICE_LINE line, SUM(IFF(a.DATE_DAY >= DATEADD(day,-30,CURRENT_DATE()),a.ADMISSIONS,0)) admissions,
              SUM(IFF(a.DATE_DAY >= DATEADD(day,-30,CURRENT_DATE()),a.REVENUE_TRY,0)) revenue,
              DIV0(SUM(IFF(a.DATE_DAY >= DATEADD(day,-30,CURRENT_DATE()),a.REVENUE_TRY-a.COST_TRY,0)),SUM(IFF(a.DATE_DAY >= DATEADD(day,-30,CURRENT_DATE()),a.REVENUE_TRY,0))) margin,
              DIV0(SUM(IFF(a.DATE_DAY >= DATEADD(day,-30,CURRENT_DATE()),a.ADMISSIONS,0)),SUM(IFF(a.DATE_DAY < DATEADD(day,-30,CURRENT_DATE()),a.ADMISSIONS,0)))-1 growth
            FROM ${S}.DAILY_ACTIVITY a JOIN ${S}.DEPARTMENTS d USING(DEPT_ID)
            WHERE a.DATE_DAY >= DATEADD(day,-60,CURRENT_DATE()) GROUP BY 1 ORDER BY 3 DESC`),
      rows(`SELECT TO_CHAR(MAX(DATE_DAY),'YYYY-MM-DD') d FROM ${S}.DAILY_ACTIVITY`),
    ]);
    return Response.json({ cur: cur[0] ?? null, prev: prev[0] ?? null, daily, hospitals, lines, asOf: asOf[0]?.d ?? null });
  } catch (e) {
    return errorResponse(e, 'overview');
  }
}
