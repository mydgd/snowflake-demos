-- Snow Mart retail demo — 04: analytic views used by the app, the agent and the notebook

CREATE OR REPLACE VIEW DEMO.RETAIL.V_SALES_ENRICHED AS
SELECT d.date_day, d.store_id, s.store_name, s.city, s.region, s.store_format, d.product_id, p.sku, p.product_name, p.category, p.subcategory, p.brand, p.supplier,
 d.units_sold, d.revenue, d.cogs, d.gross_margin, d.discount_pct, d.on_promo, c.holiday, c.is_weekend
FROM DEMO.RETAIL.DAILY_SALES d JOIN DEMO.RETAIL.STORES s USING(store_id) JOIN DEMO.RETAIL.PRODUCTS p USING(product_id)
JOIN DEMO.RETAIL.CALENDAR c ON c.date_day=d.date_day;

CREATE OR REPLACE VIEW DEMO.RETAIL.V_INVENTORY_STATUS AS
SELECT i.store_id, s.store_name, s.region, i.product_id, p.sku, p.product_name, p.category, p.supplier, p.lead_time_days,
 i.on_hand_units, i.on_order_units, i.reorder_point, i.safety_stock, i.avg_daily_units,
 ROUND(DIV0(i.on_hand_units, i.avg_daily_units),1) days_of_supply,
 ROUND(i.on_hand_units*p.unit_cost,2) inventory_value,
 CASE WHEN i.on_hand_units=0 THEN 'Out of Stock' WHEN i.on_hand_units < i.safety_stock THEN 'Critical'
      WHEN i.on_hand_units < i.reorder_point THEN 'Reorder' WHEN DIV0(i.on_hand_units,i.avg_daily_units) > 60 THEN 'Overstock' ELSE 'Healthy' END stock_status,
 ROUND(GREATEST(0, i.reorder_point*2 - i.on_hand_units - i.on_order_units)) suggested_order_qty,
 ROUND(IFF(i.on_hand_units < i.reorder_point, GREATEST(0, i.avg_daily_units*p.lead_time_days - i.on_hand_units)*p.unit_price,0),2) revenue_at_risk
FROM DEMO.RETAIL.INVENTORY i JOIN DEMO.RETAIL.PRODUCTS p USING(product_id) JOIN DEMO.RETAIL.STORES s USING(store_id);

SELECT stock_status, COUNT(*), SUM(revenue_at_risk) FROM DEMO.RETAIL.V_INVENTORY_STATUS GROUP BY 1;
