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
