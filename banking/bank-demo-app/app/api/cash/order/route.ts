/**
 * Approve cash replenishment: inserts CIT cash orders for the selected ATMs.
 * POST /api/cash/order  { atms: number[] }
 * Amounts come from CASH_REPLENISHMENT_PLAN on the server, never from the client.
 * Repeat approvals for the same ATM within 2 days are skipped, so double clicks are safe.
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { atms?: number[] };
    const atms = (body.atms ?? [])
      .map((a) => Math.trunc(Number(a)))
      .filter((a) => Number.isFinite(a) && a > 0)
      .slice(0, 64);
    if (!atms.length) return Response.json({ error: 'No ATMs selected' }, { status: 400 });

    const values = atms.map(() => '(?)').join(',');
    await snowflake.query(
      `INSERT INTO DEMO.BANKING.CASH_ORDERS (atm_id, branch_id, cit_provider, order_amount_try, delivery_date)
       SELECT r.atm_id, r.branch_id, r.cit_provider, r.recommended_order_try, DATEADD(day, r.lead_time_days, CURRENT_DATE())
       FROM DEMO.BANKING.CASH_REPLENISHMENT_PLAN r
       JOIN (SELECT column1 aid FROM VALUES ${values}) v ON v.aid = r.atm_id
       WHERE r.recommended_order_try > 0 AND NOT EXISTS (
         SELECT 1 FROM DEMO.BANKING.CASH_ORDERS o WHERE o.atm_id = r.atm_id
           AND o.created_at > DATEADD(day,-2,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ))`,
      { binds: atms } as never,
    );
    const summary = await rows(
      `SELECT COUNT(*) n, COALESCE(SUM(order_amount_try),0) amount
       FROM DEMO.BANKING.CASH_ORDERS WHERE created_at > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`,
    );
    return Response.json({ ok: true, requested: atms.length, orders: summary[0] });
  } catch (e) {
    return errorResponse(e, 'cash order');
  }
}
