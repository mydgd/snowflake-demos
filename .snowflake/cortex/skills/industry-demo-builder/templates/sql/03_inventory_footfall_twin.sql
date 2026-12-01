-- Snow Mart retail demo — 03: inventory, footfall, digital-twin layout, live tables, purchase orders

-- Current inventory position per store x SKU (with deliberate stock-outs, low stock and overstock)
CREATE OR REPLACE TABLE DEMO.RETAIL.INVENTORY AS
WITH avgd AS (SELECT store_id, product_id, AVG(units_sold) avg_daily, STDDEV(units_sold) sd_daily
 FROM DEMO.RETAIL.DAILY_SALES WHERE date_day >= DATEADD(day,-56,CURRENT_DATE()) GROUP BY 1,2)
SELECT a.store_id, a.product_id, ROUND(a.avg_daily,2) avg_daily_units,
 ROUND(1.65*a.sd_daily*SQRT(p.lead_time_days)) safety_stock,
 ROUND(a.avg_daily*p.lead_time_days + 1.65*a.sd_daily*SQRT(p.lead_time_days)) reorder_point,
 GREATEST(0, ROUND(a.avg_daily * CASE WHEN UNIFORM(1,100,RANDOM())<=6 THEN 0 WHEN UNIFORM(1,100,RANDOM())<=15 THEN UNIFORM(1,4,RANDOM())
   WHEN UNIFORM(1,100,RANDOM())<=12 THEN UNIFORM(60,120,RANDOM()) ELSE UNIFORM(8,40,RANDOM()) END)) on_hand_units,
 IFF(UNIFORM(1,100,RANDOM())<=35, ROUND(a.avg_daily*UNIFORM(7,21,RANDOM())),0) on_order_units,
 CURRENT_TIMESTAMP() last_updated
FROM avgd a JOIN DEMO.RETAIL.PRODUCTS p USING(product_id);

-- 180-day inventory value / stock-out history by store x category
CREATE OR REPLACE TABLE DEMO.RETAIL.INVENTORY_HISTORY AS
SELECT c.date_day, i.store_id, p.category,
 SUM(i.avg_daily_units*(18+UNIFORM(-8,8,RANDOM()) + 6*SIN(DATEDIFF(day,'2024-01-01',c.date_day)/14))*p.unit_cost) inventory_value,
 SUM(i.avg_daily_units*(18+UNIFORM(-8,8,RANDOM()))) inventory_units,
 SUM(IFF(UNIFORM(1,100,RANDOM())<=5,1,0)) stockout_skus
FROM DEMO.RETAIL.INVENTORY i JOIN DEMO.RETAIL.PRODUCTS p USING(product_id)
JOIN DEMO.RETAIL.CALENDAR c ON c.date_day BETWEEN DATEADD(day,-180,CURRENT_DATE()) AND DATEADD(day,-1,CURRENT_DATE())
GROUP BY 1,2,3;

-- Hourly footfall (8:00-21:00) per store for the last 365 days, with lunch and evening peaks
CREATE OR REPLACE TABLE DEMO.RETAIL.STORE_FOOTFALL AS
SELECT c.date_day, s.store_id, h.hr,
 ROUND(CASE s.store_format WHEN 'Flagship' THEN 260 WHEN 'Superstore' THEN 180 ELSE 70 END
  * (0.35 + EXP(-POWER(h.hr-12,2)/10)*0.5 + EXP(-POWER(h.hr-18,2)/6)*0.7)
  * IFF(c.dow>=6,1.3,1) * IFF(c.holiday IS NOT NULL,1.6,1) * (0.85+UNIFORM(0,30,RANDOM())/100)) visitors,
 ROUND(0.22+UNIFORM(0,15,RANDOM())/100,3) conversion_rate
FROM DEMO.RETAIL.CALENDAR c CROSS JOIN DEMO.RETAIL.STORES s CROSS JOIN (SELECT SEQ4()+8 hr FROM TABLE(GENERATOR(ROWCOUNT=>14))) h
WHERE c.date_day BETWEEN DATEADD(day,-365,CURRENT_DATE()) AND DATEADD(day,-1,CURRENT_DATE());

-- Digital-twin floor plan: 13 zones per store with SVG coordinates (810 x 560 canvas)
CREATE OR REPLACE TABLE DEMO.RETAIL.STORE_ZONES AS
SELECT s.store_id, z.* FROM DEMO.RETAIL.STORES s CROSS JOIN (SELECT * FROM VALUES
 ('Z01','Fresh Produce','Grocery','aisle',40,60,180,110),('Z02','Bakery','Grocery','aisle',240,60,120,110),('Z03','Dairy & Cold','Grocery','cooler',380,60,160,110),
 ('Z04','Pantry','Grocery','aisle',40,200,120,170),('Z05','Beverages','Beverages','cooler',180,200,120,170),('Z06','Health & Beauty','Health & Beauty','aisle',320,200,110,170),
 ('Z07','Home & Kitchen','Home','aisle',450,200,120,170),('Z08','Electronics','Electronics','secure',600,60,170,180),('Z09','Apparel','Apparel','aisle',600,270,170,180),
 ('Z10','Sports & Toys','Sports & Outdoors','aisle',40,400,200,90),('Z11','Toys & Games','Toys','aisle',260,400,170,90),
 ('Z12','Checkout','Checkout','checkout',450,400,320,90),('Z13','Entrance','Entrance','entrance',40,500,730,40)
 AS t(zone_id,zone_name,category,zone_type,x,y,w,h)) z;

-- Live tables fed by SP_STREAM_RETAIL_EVENTS while the app is open
CREATE OR REPLACE TABLE DEMO.RETAIL.LIVE_TRANSACTIONS (txn_id STRING, event_ts TIMESTAMP_NTZ, store_id INT, product_id INT, customer_id INT, units INT, revenue NUMBER(12,2), channel STRING, payment_type STRING);
CREATE OR REPLACE TABLE DEMO.RETAIL.LIVE_ZONE_SENSORS (event_ts TIMESTAMP_NTZ, store_id INT, zone_id STRING, occupancy INT, temperature_c FLOAT, shelf_fill_pct FLOAT, queue_length INT, alert STRING);

-- Purchase orders raised from the app's Stock page ("Approve PO")
CREATE TABLE IF NOT EXISTS DEMO.RETAIL.PURCHASE_ORDERS (
  po_id STRING DEFAULT UUID_STRING(),
  created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  store_id INT, product_id INT, supplier STRING, order_qty INT, est_cost NUMBER(12,2),
  status STRING DEFAULT 'SUBMITTED', source STRING DEFAULT 'Control Tower');
