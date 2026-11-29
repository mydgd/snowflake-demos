/** ATM cash position, withdrawals at risk and the forecast-driven cash replenishment queue. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const PRIORITIES = ['URGENT', 'SOON', 'OK'];

export async function GET(req: Request) {
  try {
    const p = new URL(req.url).searchParams.get('priority') ?? 'URGENT';
    const priority = PRIORITIES.includes(p) ? p : 'URGENT';
    const [status, byRegion, queue, doc, trend, orders] = await Promise.all([
      rows(`SELECT cash_status, COUNT(*) atms, SUM(withdrawals_at_risk_try) at_risk, SUM(current_cash_try) cash
            FROM DEMO.BANKING.V_ATM_CASH_STATUS GROUP BY 1`),
      rows(`SELECT region, SUM(withdrawals_at_risk_try) at_risk, COUNT_IF(cash_status='Cash Out') cash_out,
              SUM(current_cash_try) cash, SUM(idle_cash_cost_daily_try) idle_cost
            FROM DEMO.BANKING.V_ATM_CASH_STATUS GROUP BY 1 ORDER BY at_risk DESC`),
      rows(`SELECT r.atm_id, r.atm_code, r.location_type, r.branch_name, r.city, r.region, r.cit_provider, r.lead_time_days,
              r.cash_capacity_try, r.current_cash_try, r.on_order_cash_try, r.forecast_daily_cash_try, r.days_until_cash_out,
              TO_CHAR(r.projected_cash_out_date,'YYYY-MM-DD') cash_out_date, r.recommended_order_try, r.priority,
              ROUND(r.forecast_daily_cash_try * GREATEST(0, r.lead_time_days - r.days_until_cash_out), -2) withdrawals_at_risk,
              EXISTS (SELECT 1 FROM DEMO.BANKING.CASH_ORDERS o WHERE o.atm_id=r.atm_id
                      AND o.created_at > DATEADD(day,-2,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)) ordered
            FROM DEMO.BANKING.CASH_REPLENISHMENT_PLAN r
            WHERE r.priority = ? AND r.recommended_order_try > 0
            ORDER BY r.days_until_cash_out, withdrawals_at_risk DESC LIMIT 64`, [priority]),
      rows(`SELECT CASE WHEN days_of_cash < 0.5 THEN '<0.5' WHEN days_of_cash < 1 THEN '0.5-1' WHEN days_of_cash < 2 THEN '1-2'
                WHEN days_of_cash < 3 THEN '2-3' WHEN days_of_cash < 5 THEN '3-5' ELSE '5+' END bucket,
              MIN(days_of_cash) ord, COUNT(*) atms
            FROM DEMO.BANKING.V_ATM_CASH_STATUS GROUP BY 1 ORDER BY ord`),
      rows(`SELECT TO_CHAR(date_day,'YYYY-MM-DD') d, SUM(cash_balance_try) cash, SUM(cash_withdrawn_try) withdrawn, SUM(cash_out_events) cash_outs
            FROM DEMO.BANKING.ATM_CASH_HISTORY GROUP BY 1 ORDER BY 1`),
      rows(`SELECT COUNT(*) n, COALESCE(SUM(order_amount_try),0) amount
            FROM DEMO.BANKING.CASH_ORDERS WHERE created_at > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`),
    ]);
    return Response.json({ priority, status, byRegion, queue, doc, trend, orders: orders[0] });
  } catch (e) {
    return errorResponse(e, 'cash');
  }
}
