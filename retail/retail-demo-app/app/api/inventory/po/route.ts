/**
 * Approve replenishment orders: inserts purchase orders for the selected store/SKU pairs.
 * POST /api/inventory/po  { items: [{ store_id, product_id }] }
 * Quantities and costs come from REPLENISHMENT_PLAN on the server, never from the client.
 * Repeat approvals within 7 days are skipped, so double clicks are safe.
 */
import { errorResponse, rows } from '@/lib/data';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { items?: { store_id: number; product_id: number }[] };
    const items = (body.items ?? [])
      .map((i) => ({ s: Math.trunc(Number(i.store_id)), p: Math.trunc(Number(i.product_id)) }))
      .filter((i) => Number.isFinite(i.s) && Number.isFinite(i.p))
      .slice(0, 100);
    if (!items.length) return Response.json({ error: 'No items selected' }, { status: 400 });

    const values = items.map(() => '(?, ?)').join(',');
    const binds = items.flatMap((i) => [i.s, i.p]);
    await snowflake.query(
      `INSERT INTO DEMO.RETAIL.PURCHASE_ORDERS (store_id, product_id, supplier, order_qty, est_cost)
       SELECT r.store_id, r.product_id, r.supplier, r.recommended_order_qty, ROUND(r.recommended_order_qty * p.unit_cost, 2)
       FROM DEMO.RETAIL.REPLENISHMENT_PLAN r JOIN DEMO.RETAIL.PRODUCTS p USING(product_id)
       JOIN (SELECT column1 sid, column2 pid FROM VALUES ${values}) v ON v.sid = r.store_id AND v.pid = r.product_id
       WHERE r.recommended_order_qty > 0 AND NOT EXISTS (
         SELECT 1 FROM DEMO.RETAIL.PURCHASE_ORDERS po WHERE po.store_id = r.store_id AND po.product_id = r.product_id
           AND po.created_at > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ))`,
      { binds } as never,
    );
    const summary = await rows(
      `SELECT COUNT(*) n, COALESCE(SUM(order_qty),0) units, COALESCE(SUM(est_cost),0) cost
       FROM DEMO.RETAIL.PURCHASE_ORDERS WHERE created_at > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`,
    );
    return Response.json({ ok: true, requested: items.length, orders: summary[0] });
  } catch (e) {
    return errorResponse(e, 'purchase order');
  }
}
