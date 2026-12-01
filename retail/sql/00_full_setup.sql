-- =====================================================================
-- retail demo - FULL SETUP (all numbered scripts in one file)
-- Run top-to-bottom in a new account as SYSADMIN.
-- =====================================================================
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE DATABASE IF NOT EXISTS DEMO;


-- >>>>>>>>>>>>>>>>>>>> 01_schema_and_dimensions.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Mart retail demo — 01: schema and dimension tables (synthetic data)
-- Run as SYSADMIN on ADAPTIVE_WH.

CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
CREATE SCHEMA IF NOT EXISTS DEMO.RETAIL;

-- 20 stores across 4 US regions, 3 formats
CREATE OR REPLACE TABLE DEMO.RETAIL.STORES AS
WITH c AS (SELECT * FROM VALUES
 (1,'New York','NY','Northeast',40.7128,-74.0060),(2,'Boston','MA','Northeast',42.3601,-71.0589),(3,'Philadelphia','PA','Northeast',39.9526,-75.1652),
 (4,'Chicago','IL','Midwest',41.8781,-87.6298),(5,'Detroit','MI','Midwest',42.3314,-83.0458),(6,'Minneapolis','MN','Midwest',44.9778,-93.2650),
 (7,'Atlanta','GA','South',33.7490,-84.3880),(8,'Miami','FL','South',25.7617,-80.1918),(9,'Dallas','TX','South',32.7767,-96.7970),(10,'Houston','TX','South',29.7604,-95.3698),
 (11,'Los Angeles','CA','West',34.0522,-118.2437),(12,'San Francisco','CA','West',37.7749,-122.4194),(13,'Seattle','WA','West',47.6062,-122.3321),(14,'Denver','CO','West',39.7392,-104.9903),
 (15,'Phoenix','AZ','West',33.4484,-112.0740),(16,'Nashville','TN','South',36.1627,-86.7816),(17,'Charlotte','NC','South',35.2271,-80.8431),(18,'Columbus','OH','Midwest',39.9612,-82.9988),
 (19,'Portland','OR','West',45.5152,-122.6784),(20,'Washington','DC','Northeast',38.9072,-77.0369)
 AS t(store_id,city,state,region,lat,lon))
SELECT store_id, 'Snow Mart '||city AS store_name, city, state, region, lat, lon,
 CASE MOD(store_id,3) WHEN 0 THEN 'Flagship' WHEN 1 THEN 'Superstore' ELSE 'Express' END AS store_format,
 CASE MOD(store_id,3) WHEN 0 THEN 120000 WHEN 1 THEN 80000 ELSE 25000 END AS sqft,
 DATEADD(year,-UNIFORM(2,15,RANDOM()),'2024-01-01')::DATE AS open_date
FROM c;

-- 216 SKUs: 18 subcategories x 12 items, with price, cost, lead time and price elasticity
CREATE OR REPLACE TABLE DEMO.RETAIL.PRODUCTS AS
WITH cat AS (SELECT * FROM VALUES
 ('Grocery','Fresh Produce',3.5,0.35,2),('Grocery','Dairy',4.5,0.30,3),('Grocery','Bakery',5,0.45,2),('Grocery','Pantry',6,0.32,7),
 ('Beverages','Soft Drinks',2.5,0.40,5),('Beverages','Coffee & Tea',11,0.42,10),
 ('Electronics','Audio',89,0.25,21),('Electronics','Smart Home',129,0.22,28),('Electronics','Accessories',25,0.50,14),
 ('Apparel','Mens',39,0.55,30),('Apparel','Womens',45,0.58,30),('Apparel','Kids',25,0.52,30),
 ('Home','Kitchen',35,0.45,21),('Home','Decor',29,0.55,28),('Health & Beauty','Skincare',22,0.60,14),('Health & Beauty','Personal Care',9,0.48,10),
 ('Sports & Outdoors','Fitness',49,0.40,21),('Toys','Games',27,0.45,28)
 AS t(category,subcategory,base_price,margin,lead_time)),
b AS (SELECT c.*, g.n, ROUND(c.base_price*(0.6+UNIFORM(0,100,RANDOM())/100),2) AS unit_price
 FROM cat c CROSS JOIN (SELECT SEQ4()+1 n FROM TABLE(GENERATOR(ROWCOUNT=>12))) g)
SELECT ROW_NUMBER() OVER (ORDER BY category,subcategory,n) AS product_id,
 'SKU-'||LPAD(ROW_NUMBER() OVER (ORDER BY category,subcategory,n),5,'0') AS sku,
 ARRAY_CONSTRUCT('Acme','Polar','Glacier','Summit','Aurora','Nordic')[MOD(n,6)]::STRING||' '||subcategory||' '||n AS product_name, category, subcategory,
 ARRAY_CONSTRUCT('Acme','Polar','Glacier','Summit','Aurora','Nordic')[MOD(n,6)]::STRING AS brand,
 unit_price, ROUND(unit_price*(1-margin)*(0.9+UNIFORM(0,20,RANDOM())/100),2) AS unit_cost,
 lead_time AS lead_time_days, 'Supplier '||CHR(65+MOD(n+LENGTH(subcategory),8)) AS supplier,
 ROUND(-0.8-UNIFORM(0,200,RANDOM())/100,2) AS price_elasticity
FROM b;

-- Calendar with holidays/events and a seasonal temperature proxy (2024-01-01 .. today + 90 days)
CREATE OR REPLACE TABLE DEMO.RETAIL.CALENDAR AS
SELECT d AS date_day, YEAR(d) yr, MONTH(d) mon, DAYOFWEEKISO(d) dow, WEEKOFYEAR(d) wk,
 DAYOFWEEKISO(d)>=6 AS is_weekend,
 CASE WHEN MONTH(d)=11 AND DAY(d) BETWEEN 23 AND 29 AND DAYOFWEEKISO(d)=5 THEN 'Black Friday'
      WHEN MONTH(d)=12 AND DAY(d) BETWEEN 18 AND 24 THEN 'Christmas Rush' WHEN MONTH(d)=7 AND DAY(d)=4 THEN 'Independence Day'
      WHEN MONTH(d)=1 AND DAY(d)=1 THEN 'New Year' WHEN MONTH(d)=8 AND DAY(d) BETWEEN 10 AND 31 THEN 'Back to School'
      WHEN MONTH(d)=2 AND DAY(d)=14 THEN 'Valentines' ELSE NULL END AS holiday,
 ROUND(15+15*SIN((DAYOFYEAR(d)-100)/365*2*PI())+UNIFORM(-5,5,RANDOM()),1) AS avg_temp_c
FROM (SELECT DATEADD(day,SEQ4(),'2024-01-01')::DATE d FROM TABLE(GENERATOR(ROWCOUNT=>1200))) WHERE d<=DATEADD(day,90,CURRENT_DATE());

-- 90 week-long category promotions every 12 days
CREATE OR REPLACE TABLE DEMO.RETAIL.PROMOTIONS AS
SELECT promo_id, promo_name, category, start_date, DATEADD(day,6,start_date) end_date, discount_pct FROM (
SELECT SEQ4()+1 promo_id, ARRAY_CONSTRUCT('Weekend Flash','BOGO','Loyalty Boost','Clearance','Holiday Mega Sale','Bundle Deal')[MOD(SEQ4(),6)]::STRING promo_name,
 ARRAY_CONSTRUCT('Grocery','Beverages','Electronics','Apparel','Home','Health & Beauty','Sports & Outdoors','Toys')[MOD(SEQ4()*3,8)]::STRING category,
 DATEADD(day,SEQ4()*12,'2024-01-05')::DATE start_date, ROUND(UNIFORM(10,40,RANDOM())/100,2) discount_pct
FROM TABLE(GENERATOR(ROWCOUNT=>90)));

-- 20k loyalty customers
CREATE OR REPLACE TABLE DEMO.RETAIL.CUSTOMERS AS
SELECT SEQ4()+1 customer_id, ARRAY_CONSTRUCT('Bronze','Bronze','Silver','Silver','Gold','Platinum')[UNIFORM(0,5,RANDOM())]::STRING loyalty_tier,
 ARRAY_CONSTRUCT('18-24','25-34','35-44','45-54','55+')[UNIFORM(0,4,RANDOM())]::STRING age_band,
 UNIFORM(1,20,RANDOM()) home_store_id, DATEADD(day,-UNIFORM(0,2000,RANDOM()),CURRENT_DATE()) join_date
FROM TABLE(GENERATOR(ROWCOUNT=>20000));


-- >>>>>>>>>>>>>>>>>>>> 02_daily_sales.sql <<<<<<<<<<<<<<<<<<<<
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


-- >>>>>>>>>>>>>>>>>>>> 03_inventory_footfall_twin.sql <<<<<<<<<<<<<<<<<<<<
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


-- >>>>>>>>>>>>>>>>>>>> 04_analytic_views.sql <<<<<<<<<<<<<<<<<<<<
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


-- >>>>>>>>>>>>>>>>>>>> 05_streaming_procedure.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Mart retail demo — 05: live streaming procedure
-- Called by the React app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N POS transactions, decrements inventory (with occasional auto-replenishment),
-- writes one sensor snapshot per store zone with alerts, and trims old live rows.

CREATE OR REPLACE PROCEDURE DEMO.RETAIL.SP_STREAM_RETAIL_EVENTS(N_TXNS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates a batch of live POS transactions and store-zone sensor readings; called by the Control Tower app while it is open'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  INSERT INTO DEMO.RETAIL.LIVE_TRANSACTIONS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), g.store_id, p.product_id, UNIFORM(1,20000,RANDOM()),
         g.units, ROUND(g.units*p.unit_price,2),
         ARRAY_CONSTRUCT('In-Store','In-Store','In-Store','Online','Click & Collect','Mobile App')[UNIFORM(0,5,RANDOM())]::STRING,
         ARRAY_CONSTRUCT('Card','Card','Mobile Wallet','Cash','Loyalty Points')[UNIFORM(0,4,RANDOM())]::STRING
  FROM (SELECT UNIFORM(1,20,RANDOM()) store_id, UNIFORM(1,216,RANDOM()) pid, UNIFORM(1,4,RANDOM()) units
        FROM TABLE(GENERATOR(ROWCOUNT=>:N_TXNS))) g
  JOIN DEMO.RETAIL.PRODUCTS p ON p.product_id=g.pid;

  MERGE INTO DEMO.RETAIL.INVENTORY i USING (
     SELECT store_id, product_id, SUM(units) u FROM DEMO.RETAIL.LIVE_TRANSACTIONS WHERE event_ts >= DATEADD(second,-6,:ts) GROUP BY 1,2) s
  ON i.store_id=s.store_id AND i.product_id=s.product_id
  WHEN MATCHED THEN UPDATE SET on_hand_units = IFF(i.on_hand_units - s.u <= 0 AND UNIFORM(1,100,RANDOM())<=30,
        i.on_hand_units + i.on_order_units + ROUND(i.avg_daily_units*14), GREATEST(0,i.on_hand_units - s.u)), last_updated=:ts;

  INSERT INTO DEMO.RETAIL.LIVE_ZONE_SENSORS
  SELECT :ts, z.store_id, z.zone_id, occ, temp, fill, q,
    CASE WHEN z.zone_type='cooler' AND temp > 7 THEN 'Cooler temperature breach'
         WHEN q >= 7 THEN 'Long checkout queue - open lane'
         WHEN fill < 30 THEN 'Low shelf stock - replenish' ELSE NULL END
  FROM (
    SELECT z.store_id, z.zone_id, z.zone_type,
      ROUND(CASE z.zone_type WHEN 'checkout' THEN 25 WHEN 'entrance' THEN 15 ELSE 10 END
        * (0.4+EXP(-POWER(HOUR(:ts)-12,2)/10)*0.5+EXP(-POWER(HOUR(:ts)-18,2)/6)*0.7) * (0.6+UNIFORM(0,80,RANDOM())/100)) occ,
      ROUND(IFF(z.zone_type='cooler', 3.5 + UNIFORM(-10,10,RANDOM())/10 + IFF(UNIFORM(1,100,RANDOM())<=3,5,0), 21 + UNIFORM(-15,15,RANDOM())/10),1) temp,
      IFF(z.zone_type IN ('checkout','entrance'), NULL,
        ROUND(GREATEST(3, LEAST(100, COALESCE(f.fill,100) * (0.72 + MOD(TRY_TO_NUMBER(SUBSTR(z.zone_id,2)) * 7 + z.store_id, 5) * 0.09) + UNIFORM(-2,2,RANDOM()))),1)) fill,
      IFF(z.zone_type='checkout', UNIFORM(0,9,RANDOM()), 0) q
    FROM DEMO.RETAIL.STORE_ZONES z
    LEFT JOIN (SELECT i.store_id, p.category, LEAST(100, 100*AVG(LEAST(1, i.on_hand_units/NULLIF(i.reorder_point*2,0)))) fill
               FROM DEMO.RETAIL.INVENTORY i JOIN DEMO.RETAIL.PRODUCTS p USING(product_id) GROUP BY 1,2) f
      ON f.store_id=z.store_id AND f.category=z.category) z;

  DELETE FROM DEMO.RETAIL.LIVE_TRANSACTIONS WHERE event_ts < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.RETAIL.LIVE_ZONE_SENSORS WHERE event_ts < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_TXNS;
END;
$$;

-- Manual test
CALL DEMO.RETAIL.SP_STREAM_RETAIL_EVENTS(20);


-- >>>>>>>>>>>>>>>>>>>> 06_forecasting_and_replenishment.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Mart retail demo — 06: forecasting & replenishment (same SQL as retail/Machine Learning/retail_forecasting.ipynb)
-- Multi-series SNOWFLAKE.ML.FORECAST per region x category with weekend / holiday / promo / temperature features.

USE SCHEMA DEMO.RETAIL;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT s.region || ' | ' || s.category AS series, s.date_day::TIMESTAMP_NTZ AS ts, SUM(s.units_sold)::FLOAT AS units,
  MAX(IFF(c.is_weekend,1,0)) AS is_weekend, MAX(IFF(c.holiday IS NOT NULL,1,0)) AS is_holiday,
  MAX(s.discount_pct) AS promo_discount, MAX(c.avg_temp_c) AS temp_c
FROM V_SALES_ENRICHED s JOIN CALENDAR c ON c.date_day = s.date_day
GROUP BY 1,2;

-- Backtest: train until 60 days ago, score the held-out 60 days
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST RETAIL_DEMAND_BT(
  INPUT_DATA => TABLE(FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'UNITS');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(RETAIL_DEMAND_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_holiday, promo_discount, temp_c FROM FCST_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.units actual FROM f JOIN FCST_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT SPLIT_PART(series,' | ',2) category, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) AS mape_pct,
  ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) AS wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production model on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST RETAIL_DEMAND_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'UNITS',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features for the next 90 days
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend, IFF(c.holiday IS NOT NULL,1,0) is_holiday,
  COALESCE(MAX(p.discount_pct),0) promo_discount, c.avg_temp_c temp_c
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN PROMOTIONS p ON p.category = SPLIT_PART(sr.series,' | ',2) AND c.date_day BETWEEN p.start_date AND p.end_date
GROUP BY 1,2,3,4,6;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
SELECT series::STRING series, SPLIT_PART(series::STRING,' | ',1) region, SPLIT_PART(series::STRING,' | ',2) category, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),1) forecast_units, ROUND(GREATEST(lower_bound,0),1) lower_bound, ROUND(upper_bound,1) upper_bound
FROM TABLE(RETAIL_DEMAND_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(RETAIL_DEMAND_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- Forecast-driven replenishment plan per store x SKU
CREATE OR REPLACE TABLE REPLENISHMENT_PLAN AS
WITH mix AS (
  SELECT store_id, product_id, region, category, SUM(units_sold) u,
    RATIO_TO_REPORT(SUM(units_sold)) OVER (PARTITION BY region, category) share
  FROM V_SALES_ENRICHED WHERE date_day >= DATEADD(day,-56,CURRENT_DATE()) GROUP BY 1,2,3,4),
fc AS (SELECT region, category, SUM(forecast_units)/COUNT(DISTINCT forecast_date) daily_fc,
        SUM(IFF(forecast_date <= DATEADD(day,30,CURRENT_DATE()), forecast_units, 0)) fc_30d FROM FORECAST_RESULTS GROUP BY 1,2)
SELECT v.store_id, v.store_name, v.region, v.product_id, v.sku, v.product_name, v.category, v.supplier, v.lead_time_days,
  v.on_hand_units, v.on_order_units, ROUND(m.share*fc.daily_fc,2) forecast_daily_units, ROUND(m.share*fc.fc_30d) forecast_30d_units,
  ROUND(DIV0(v.on_hand_units, m.share*fc.daily_fc),1) days_until_stockout,
  DATEADD(day, LEAST(365,FLOOR(DIV0(v.on_hand_units, m.share*fc.daily_fc))), CURRENT_DATE()) projected_stockout_date,
  GREATEST(0, ROUND(m.share*fc.daily_fc*(v.lead_time_days+14) + v.safety_stock - v.on_hand_units - v.on_order_units)) recommended_order_qty,
  CASE WHEN DIV0(v.on_hand_units, m.share*fc.daily_fc) < v.lead_time_days THEN 'URGENT' WHEN DIV0(v.on_hand_units, m.share*fc.daily_fc) < v.lead_time_days+7 THEN 'SOON' ELSE 'OK' END priority
FROM V_INVENTORY_STATUS v JOIN mix m ON m.store_id=v.store_id AND m.product_id=v.product_id
JOIN fc ON fc.region=m.region AND fc.category=m.category;

SELECT priority, COUNT(*) skus, SUM(recommended_order_qty) units_to_order FROM REPLENISHMENT_PLAN GROUP BY 1 ORDER BY 1 DESC;


-- >>>>>>>>>>>>>>>>>>>> 07_semantic_view_and_agent.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Mart retail demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 06_forecasting_and_replenishment.sql (FORECAST_RESULTS, REPLENISHMENT_PLAN).

CREATE OR REPLACE SEMANTIC VIEW DEMO.RETAIL.RETAIL_SV
TABLES (
  sales AS DEMO.RETAIL.DAILY_SALES PRIMARY KEY (date_day, store_id, product_id) COMMENT='Daily sales by store and product',
  stores AS DEMO.RETAIL.STORES PRIMARY KEY (store_id) COMMENT='Store master: location, region, format',
  products AS DEMO.RETAIL.PRODUCTS PRIMARY KEY (product_id) COMMENT='Product/SKU master with category, brand, supplier, price',
  cal AS DEMO.RETAIL.CALENDAR PRIMARY KEY (date_day) COMMENT='Calendar with holidays and weather',
  inventory AS DEMO.RETAIL.V_INVENTORY_STATUS PRIMARY KEY (store_id, product_id) COMMENT='Current inventory position and stock status per store and SKU',
  replen AS DEMO.RETAIL.REPLENISHMENT_PLAN PRIMARY KEY (store_id, product_id) COMMENT='Forecast-driven replenishment recommendations',
  forecast AS DEMO.RETAIL.FORECAST_RESULTS PRIMARY KEY (region, category, forecast_date) COMMENT='90-day ML demand forecast by region and category (units)'
)
RELATIONSHIPS (
  sales_store AS sales(store_id) REFERENCES stores,
  sales_product AS sales(product_id) REFERENCES products,
  sales_cal AS sales(date_day) REFERENCES cal,
  inv_store AS inventory(store_id) REFERENCES stores,
  inv_product AS inventory(product_id) REFERENCES products,
  rep_store AS replen(store_id) REFERENCES stores,
  rep_product AS replen(product_id) REFERENCES products
)
FACTS (
  sales.units_sold AS units_sold, sales.revenue AS revenue, sales.cogs AS cogs, sales.gross_margin AS gross_margin, sales.discount_pct AS discount_pct,
  inventory.on_hand_units AS on_hand_units, inventory.on_order_units AS on_order_units, inventory.inventory_value AS inventory_value,
  inventory.revenue_at_risk AS revenue_at_risk, inventory.days_of_supply AS days_of_supply, inventory.suggested_order_qty AS suggested_order_qty,
  replen.recommended_order_qty AS recommended_order_qty, replen.forecast_30d_units AS forecast_30d_units, replen.days_until_stockout AS days_until_stockout,
  forecast.forecast_units AS forecast_units, forecast.lower_bound AS lower_bound, forecast.upper_bound AS upper_bound
)
DIMENSIONS (
  sales.sale_date AS date_day WITH SYNONYMS=('date','day','order date') COMMENT='Sales date',
  sales.sale_month AS DATE_TRUNC('month', date_day) COMMENT='Sales month',
  sales.sale_week AS DATE_TRUNC('week', date_day) COMMENT='Sales week',
  sales.on_promo AS on_promo COMMENT='Whether the item was on promotion that day',
  stores.store_name AS store_name WITH SYNONYMS=('store','location'), stores.city AS city, stores.state AS state,
  stores.region AS region WITH SYNONYMS=('territory','area') COMMENT='Northeast, Midwest, South, West',
  stores.store_format AS store_format COMMENT='Flagship, Superstore, Express',
  products.sku AS sku, products.product_name AS product_name WITH SYNONYMS=('item','product'),
  products.category AS category WITH SYNONYMS=('department'), products.subcategory AS subcategory, products.brand AS brand, products.supplier AS supplier WITH SYNONYMS=('vendor'),
  cal.holiday AS holiday COMMENT='Holiday/event name e.g. Black Friday', cal.is_weekend AS is_weekend,
  inventory.stock_status AS stock_status COMMENT='Out of Stock, Critical, Reorder, Healthy, Overstock',
  inventory.inv_region AS region, inventory.inv_category AS category,
  replen.priority AS priority COMMENT='Replenishment urgency: URGENT, SOON, OK',
  replen.projected_stockout_date AS projected_stockout_date,
  forecast.forecast_date AS forecast_date, forecast.forecast_region AS region, forecast.forecast_category AS category
)
METRICS (
  sales.total_revenue AS SUM(sales.revenue) WITH SYNONYMS=('sales','revenue','turnover') COMMENT='Net revenue after discounts',
  sales.total_units AS SUM(sales.units_sold) WITH SYNONYMS=('units','volume'),
  sales.total_gross_margin AS SUM(sales.gross_margin) WITH SYNONYMS=('profit','margin dollars'),
  sales.gross_margin_pct AS DIV0(SUM(sales.gross_margin), SUM(sales.revenue)) COMMENT='Gross margin as fraction of revenue',
  sales.avg_selling_price AS DIV0(SUM(sales.revenue), SUM(sales.units_sold)),
  inventory.total_on_hand AS SUM(inventory.on_hand_units),
  inventory.total_inventory_value AS SUM(inventory.inventory_value) COMMENT='Inventory at cost',
  inventory.total_revenue_at_risk AS SUM(inventory.revenue_at_risk) COMMENT='Revenue at risk from low/out-of-stock SKUs over lead time',
  inventory.stockout_count AS COUNT_IF(inventory.on_hand_units = 0) WITH SYNONYMS=('out of stocks','OOS'),
  inventory.avg_days_of_supply AS AVG(inventory.days_of_supply),
  replen.total_recommended_order_qty AS SUM(replen.recommended_order_qty),
  forecast.total_forecast_units AS SUM(forecast.forecast_units) WITH SYNONYMS=('predicted demand','forecast')
)
COMMENT='Snow Mart retail analytics: sales, inventory, forecast and replenishment';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.RETAIL.RETAIL_SV DIMENSIONS stores.region METRICS sales.total_revenue, sales.gross_margin_pct) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.RETAIL.RETAIL_AGENT
COMMENT='Snow Mart retail copilot: sales, inventory, forecast and replenishment'
PROFILE='{"display_name":"Snow Mart Retail Copilot","color":"blue"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are Snow Mart's retail operations copilot for merchants, store managers and supply-chain planners. Lead with the direct answer and key number, then 2-3 concise business insights and a recommended action. Format currency as $ with K/M suffixes. Use charts for trends and comparisons."
  orchestration: "Use the Retail Analytics tool for all questions about sales, revenue, margin, units, stores, regions, products, categories, inventory, stockouts, revenue at risk, demand forecasts and replenishment. Default time range for sales questions is the last 30 days unless specified. For 'what should I reorder' use replenishment priority URGENT first."
  sample_questions:
    - question: "Which regions grew revenue the most in the last 90 days vs the prior 90 days?"
    - question: "What are the top 10 SKUs by revenue at risk from stockouts?"
    - question: "Show forecast demand for Electronics next 30 days by region"
    - question: "Which URGENT replenishment items should I order from Supplier A?"
    - question: "How did Black Friday perform by category this year vs last year?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: retail_analytics
      description: "Snow Mart sales (daily by store and SKU), stores, products, calendar/holidays, current inventory and stock status, 90-day ML demand forecast by region and category, and forecast-driven replenishment plan."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  retail_analytics:
    semantic_view: DEMO.RETAIL.RETAIL_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.RETAIL.RETAIL_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"What is total revenue by region in the last 30 days?"}]}]}') AS resp;
