/** Command Center history: 30-day KPIs vs prior 30 days, revenue trend vs last year, branch constellation, ATM cash health. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [kpis, trend, branches, cash, asOf] = await Promise.all([
      rows(`WITH m AS (SELECT MAX(date_day) d FROM DEMO.BANKING.DAILY_BANKING)
        SELECT
          SUM(IFF(date_day > DATEADD(day,-30,m.d), fee_income_try + net_interest_income_try, 0)) rev,
          SUM(IFF(date_day <= DATEADD(day,-30,m.d), fee_income_try + net_interest_income_try, 0)) rev_prev,
          SUM(IFF(date_day > DATEADD(day,-30,m.d), new_accounts, 0)) accts,
          SUM(IFF(date_day <= DATEADD(day,-30,m.d), new_accounts, 0)) accts_prev,
          SUM(IFF(date_day > DATEADD(day,-30,m.d), transactions, 0)) txns,
          SUM(IFF(date_day <= DATEADD(day,-30,m.d), transactions, 0)) txns_prev
        FROM DEMO.BANKING.DAILY_BANKING CROSS JOIN m WHERE date_day > DATEADD(day,-60,m.d)`),
      rows(`WITH m AS (SELECT MAX(date_day) d FROM DEMO.BANKING.DAILY_BANKING),
        cur AS (SELECT date_day, SUM(fee_income_try + net_interest_income_try) rev FROM DEMO.BANKING.DAILY_BANKING CROSS JOIN m
                WHERE date_day > DATEADD(day,-120,m.d) GROUP BY 1),
        ly AS (SELECT DATEADD(year,1,date_day) date_day, SUM(fee_income_try + net_interest_income_try) rev FROM DEMO.BANKING.DAILY_BANKING CROSS JOIN m
               WHERE date_day > DATEADD(day,-485,m.d) AND date_day <= DATEADD(day,-365,m.d) GROUP BY 1)
        SELECT TO_CHAR(cur.date_day,'YYYY-MM-DD') d, cur.rev, ly.rev rev_ly, c.holiday
        FROM cur LEFT JOIN ly ON ly.date_day = cur.date_day LEFT JOIN DEMO.BANKING.CALENDAR c ON c.date_day = cur.date_day
        ORDER BY 1`),
      rows(`WITH m AS (SELECT MAX(date_day) d FROM DEMO.BANKING.DAILY_BANKING)
        SELECT b.branch_id, b.branch_name, b.city, b.region, b.branch_format, b.lat, b.lon,
          SUM(IFF(date_day > DATEADD(day,-30,m.d), fee_income_try + net_interest_income_try, 0)) rev,
          DIV0(SUM(IFF(date_day > DATEADD(day,-30,m.d), fee_income_try + net_interest_income_try, 0)),
               SUM(IFF(date_day <= DATEADD(day,-30,m.d), fee_income_try + net_interest_income_try, 0))) - 1 growth
        FROM DEMO.BANKING.DAILY_BANKING d JOIN DEMO.BANKING.BRANCHES b ON b.branch_id = d.branch_id CROSS JOIN m
        WHERE date_day > DATEADD(day,-60,m.d) GROUP BY 1,2,3,4,5,6,7 ORDER BY rev DESC`),
      rows(`SELECT COUNT_IF(cash_status='Cash Out') cash_out, COUNT_IF(cash_status IN ('Critical','Reorder')) low,
              COUNT_IF(cash_status='Idle Cash') idle, COUNT(*) total, SUM(withdrawals_at_risk_try) at_risk,
              SUM(current_cash_try) cash, SUM(idle_cash_cost_daily_try) idle_cost
            FROM DEMO.BANKING.V_ATM_CASH_STATUS`),
      rows(`SELECT TO_CHAR(MAX(date_day),'YYYY-MM-DD') d FROM DEMO.BANKING.DAILY_BANKING`),
    ]);
    return Response.json({ kpis: kpis[0], trend, branches, cash: cash[0], asOf: asOf[0]?.d });
  } catch (e) {
    return errorResponse(e, 'overview');
  }
}
