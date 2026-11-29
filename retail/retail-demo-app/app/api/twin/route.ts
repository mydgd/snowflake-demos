/**
 * Digital twin of one store: floor-plan zones with the latest live sensor snapshot,
 * a 30-minute replay history, low-stock SKUs per zone, live alerts and today's live sales for the store.
 * GET /api/twin?store=3
 */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const raw = Number(new URL(req.url).searchParams.get('store') ?? 3);
    const store = Number.isInteger(raw) && raw >= 1 && raw <= 20 ? raw : 3;
    const [stores, zones, history, lowStock, live, recent] = await Promise.all([
      rows(`SELECT store_id, store_name, city, state, region, store_format, sqft FROM DEMO.RETAIL.STORES ORDER BY city`),
      rows(`SELECT z.zone_id, z.zone_name, z.category, z.zone_type, z.x, z.y, z.w, z.h,
              s.occupancy, s.temperature_c, s.shelf_fill_pct, s.queue_length, s.alert, TO_CHAR(s.event_ts,'HH24:MI:SS') ts
            FROM DEMO.RETAIL.STORE_ZONES z
            LEFT JOIN (SELECT * FROM DEMO.RETAIL.LIVE_ZONE_SENSORS WHERE store_id = ?
                       QUALIFY ROW_NUMBER() OVER (PARTITION BY zone_id ORDER BY event_ts DESC) = 1) s ON s.zone_id = z.zone_id
            WHERE z.store_id = ? ORDER BY z.zone_id`, [store, store]),
      rows(`SELECT TO_CHAR(event_ts,'HH24:MI:SS') ts, zone_id, occupancy, temperature_c, shelf_fill_pct, queue_length, alert
            FROM DEMO.RETAIL.LIVE_ZONE_SENSORS WHERE store_id = ? AND event_ts > DATEADD(minute,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)
            ORDER BY event_ts`, [store]),
      rows(`SELECT category, sku, product_name, on_hand_units, reorder_point, days_of_supply, stock_status
            FROM DEMO.RETAIL.V_INVENTORY_STATUS WHERE store_id = ? AND stock_status IN ('Out of Stock','Critical','Reorder')
            QUALIFY ROW_NUMBER() OVER (PARTITION BY category ORDER BY days_of_supply) <= 6
            ORDER BY category, days_of_supply`, [store]),
      rows(`SELECT COUNT(*) txns, COALESCE(SUM(revenue),0) revenue, COALESCE(SUM(units),0) units
            FROM DEMO.RETAIL.LIVE_TRANSACTIONS WHERE store_id = ? AND event_ts > DATEADD(hour,-24,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)`, [store]),
      rows(`SELECT TO_CHAR(t.event_ts,'HH24:MI:SS') ts, p.product_name, p.category, t.units, t.revenue, t.channel
            FROM DEMO.RETAIL.LIVE_TRANSACTIONS t JOIN DEMO.RETAIL.PRODUCTS p USING(product_id)
            WHERE t.store_id = ? ORDER BY t.event_ts DESC LIMIT 8`, [store]),
    ]);
    return Response.json({ store, stores, zones, history, lowStock, live: live[0], recent });
  } catch (e) {
    return errorResponse(e, 'twin');
  }
}
