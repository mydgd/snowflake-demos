/** Stock position, revenue at risk and the forecast-driven replenishment queue. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const PRIORITIES = ['URGENT', 'SOON', 'OK'];

export async function GET(req: Request) {
  try {
    const p = new URL(req.url).searchParams.get('priority') ?? 'URGENT';
    const priority = PRIORITIES.includes(p) ? p : 'URGENT';
    const [status, byCat, queue, dos, trend, orders] = await Promise.all([
      rows(`SELECT stock_status, COUNT(*) skus, SUM(revenue_at_risk) at_risk, SUM(inventory_value) value
            FROM DEMO.RETAIL.V_INVENTORY_STATUS GROUP BY 1`),
      rows(`SELECT category, SUM(revenue_at_risk) at_risk, COUNT_IF(stock_status='Out of Stock') oos,
              SUM(inventory_value) value, AVG(LEAST(days_of_supply,120)) dos
            FROM DEMO.RETAIL.V_INVENTORY_STATUS GROUP BY 1 ORDER BY at_risk DESC`),
      rows(`SELECT r.store_id, r.product_id, r.store_name, r.region, r.sku, r.product_name, r.category, r.supplier, r.lead_time_days,
              r.on_hand_units, r.on_order_units, r.forecast_daily_units, r.days_until_stockout,
              TO_CHAR(r.projected_stockout_date,'YYYY-MM-DD') stockout_date, r.recommended_order_qty, r.priority,
              ROUND(r.recommended_order_qty * p.unit_cost, 2) est_cost,
              ROUND(r.forecast_daily_units * GREATEST(0, r.lead_time_days - r.days_until_stockout) * p.unit_price, 2) revenue_at_risk,
              EXISTS (SELECT 1 FROM DEMO.RETAIL.PURCHASE_ORDERS po WHERE po.store_id=r.store_id AND po.product_id=r.product_id
                      AND po.created_at > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)) ordered
            FROM DEMO.RETAIL.REPLENISHMENT_PLAN r JOIN DEMO.RETAIL.PRODUCTS p USING(product_id)
            WHERE r.priority = ? AND r.recommended_order_qty > 0
            ORDER BY revenue_at_risk DESC, r.days_until_stockout LIMIT 60`, [priority]),
      rows(`SELECT CASE WHEN days_of_supply = 0 THEN '0' WHEN days_of_supply < 7 THEN '1-6' WHEN days_of_supply < 14 THEN '7-13'
                WHEN days_of_supply < 30 THEN '14-29' WHEN days_of_supply < 60 THEN '30-59' ELSE '60+' END bucket,
              MIN(LEAST(days_of_supply,999)) ord, COUNT(*) skus
            FROM DEMO.RETAIL.V_INVENTORY_STATUS GROUP BY 1 ORDER BY ord`),
      rows(`SELECT TO_CHAR(date_day,'YYYY-MM-DD') d, SUM(inventory_value) value, SUM(stockout_skus) stockouts
            FROM DEMO.RETAIL.INVENTORY_HISTORY GROUP BY 1 ORDER BY 1`),
      rows(`SELECT COUNT(*) n, COALESCE(SUM(order_qty),0) units, COALESCE(SUM(est_cost),0) cost
            FROM DEMO.RETAIL.PURCHASE_ORDERS WHERE created_at > DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`),
    ]);
    return Response.json({ priority, status, byCat, queue, dos, trend, orders: orders[0] });
  } catch (e) {
    return errorResponse(e, 'inventory');
  }
}
