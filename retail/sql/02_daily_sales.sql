-- Snow Mart retail demo — 02: daily sales fact (~4.6M rows: store x SKU x day, 2024-01-01 .. yesterday)
-- Demand = base rate x trend x weekday x Q4 season x holiday spikes x beverage heat effect x promo lift (elasticity-driven) x noise.

CREATE OR REPLACE TABLE DEMO.RETAIL.DAILY_SALES AS
WITH base AS (
 SELECT s.store_id, s.region, s.store_format, p.product_id, p.category, p.unit_price, p.unit_cost, p.price_elasticity,
  CASE p.category WHEN 'Grocery' THEN 9 WHEN 'Beverages' THEN 7 WHEN 'Health & Beauty' THEN 3 WHEN 'Home' THEN 1.4 WHEN 'Apparel' THEN 1.6
   WHEN 'Electronics' THEN 0.6 WHEN 'Sports & Outdoors' THEN 0.9 ELSE 1.0 END
  * CASE s.store_format WHEN 'Flagship' THEN 1.6 WHEN 'Superstore' THEN 1.2 ELSE 0.6 END
  * (0.6 + MOD(p.product_id*7+s.store_id*3,10)/10) AS base_units
 FROM DEMO.RETAIL.STORES s CROSS JOIN DEMO.RETAIL.PRODUCTS p),
d AS (
 SELECT b.*, c.date_day, c.holiday, c.dow, c.avg_temp_c, pr.discount_pct,
  b.base_units
  * (1 + 0.15*DATEDIFF(day,'2024-01-01',c.date_day)/365)
  * CASE WHEN c.dow IN (6,7) THEN 1.3 WHEN c.dow=5 THEN 1.1 ELSE 0.92 END
  * (1 + CASE WHEN b.category IN ('Apparel','Electronics','Toys','Home') THEN 0.5 ELSE 0.15 END * GREATEST(0,(c.mon-9))/3 + IFF(c.mon=12,0.4,0))
  * CASE c.holiday WHEN 'Black Friday' THEN IFF(b.category IN ('Electronics','Toys','Apparel'),3.5,1.6) WHEN 'Christmas Rush' THEN IFF(b.category IN ('Toys','Electronics'),2.2,1.4)
     WHEN 'Back to School' THEN IFF(b.category IN ('Apparel','Electronics'),1.5,1.05) WHEN 'Independence Day' THEN IFF(b.category IN ('Beverages','Grocery'),1.6,1) ELSE 1 END
  * IFF(b.category='Beverages', 1+GREATEST(0,c.avg_temp_c-18)/25, 1)
  * IFF(pr.discount_pct IS NOT NULL, 1 + (-b.price_elasticity)*pr.discount_pct, 1) AS lam
 FROM base b JOIN DEMO.RETAIL.CALENDAR c ON c.date_day BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())
 LEFT JOIN DEMO.RETAIL.PROMOTIONS pr ON pr.category=b.category AND c.date_day BETWEEN pr.start_date AND pr.end_date)
SELECT date_day, store_id, product_id,
 GREATEST(0, ROUND(lam*(0.65+UNIFORM(0,70,RANDOM())/100))) AS units_sold,
 unit_price, unit_cost, COALESCE(discount_pct,0) AS discount_pct, discount_pct IS NOT NULL AS on_promo
FROM d;

-- Final shape: revenue, COGS and gross margin per row
CREATE OR REPLACE TABLE DEMO.RETAIL.DAILY_SALES AS
SELECT date_day, store_id, product_id, units_sold,
 ROUND(units_sold*unit_price*(1-discount_pct),2) AS revenue, ROUND(units_sold*unit_cost,2) AS cogs,
 ROUND(units_sold*unit_price*(1-discount_pct) - units_sold*unit_cost,2) AS gross_margin, discount_pct, on_promo
FROM DEMO.RETAIL.DAILY_SALES;

SELECT COUNT(*), SUM(revenue), MIN(date_day), MAX(date_day) FROM DEMO.RETAIL.DAILY_SALES;
