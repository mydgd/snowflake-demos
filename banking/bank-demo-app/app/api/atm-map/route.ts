/**
 * ATM network map: every ATM with its live cash position, forecast demand and plan priority,
 * plus live ATM withdrawals of the last 30 minutes and the latest withdrawal feed.
 * GET /api/atm-map
 */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [atms, branches, recent] = await Promise.all([
      rows(`SELECT v.atm_id, v.atm_code, v.location_type, v.branch_id, v.branch_name, v.city, v.region, v.lat, v.lon,
              v.cash_capacity_try, v.current_cash_try, v.on_order_cash_try, v.cash_fill_pct, v.days_of_cash, v.cash_status,
              v.avg_daily_withdrawal_try, v.suggested_order_try, TO_CHAR(v.last_updated,'HH24:MI:SS') updated,
              p.forecast_daily_cash_try, p.days_until_cash_out, p.priority, p.recommended_order_try, p.cit_provider,
              COALESCE(l.wd_30m, 0) wd_30m, COALESCE(l.n_30m, 0) n_30m,
              EXISTS (SELECT 1 FROM DEMO.BANKING.CASH_ORDERS o WHERE o.atm_id = v.atm_id
                      AND o.created_at > DATEADD(day,-2,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)) ordered
            FROM DEMO.BANKING.V_ATM_CASH_STATUS v
            LEFT JOIN DEMO.BANKING.CASH_REPLENISHMENT_PLAN p ON p.atm_id = v.atm_id
            LEFT JOIN (SELECT atm_id, SUM(amount_try) wd_30m, COUNT(*) n_30m FROM DEMO.BANKING.LIVE_TRANSACTIONS
                       WHERE atm_id IS NOT NULL AND event_ts > DATEADD(minute,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1) l
              ON l.atm_id = v.atm_id
            ORDER BY v.atm_id`),
      rows(`SELECT branch_id, branch_name, city, region, lat, lon, branch_format FROM DEMO.BANKING.BRANCHES ORDER BY branch_id`),
      rows(`SELECT TO_CHAR(t.event_ts,'HH24:MI:SS') ts, t.atm_id, a.atm_code, a.city, a.location_type, t.amount_try, t.is_flagged
            FROM DEMO.BANKING.LIVE_TRANSACTIONS t JOIN DEMO.BANKING.ATMS a ON a.atm_id = t.atm_id
            WHERE t.atm_id IS NOT NULL ORDER BY t.event_ts DESC LIMIT 10`),
    ]);
    return Response.json({ atms, branches, recent });
  } catch (e) {
    return errorResponse(e, 'atm map');
  }
}
