-- Snow Logistics (European 3PL / road freight) demo — 01: schema and dimension tables (synthetic data)
-- Run as SYSADMIN on ADAPTIVE_WH.

CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
CREATE SCHEMA IF NOT EXISTS DEMO.LOGISTICS;

-- 12 European hubs with real coordinates
CREATE OR REPLACE TABLE DEMO.LOGISTICS.HUBS AS
SELECT * FROM VALUES
 (1,'RTM','Snow Logistics Rotterdam Gateway','Rotterdam','NL','Benelux',51.9244,4.4777,'Gateway',72000,48),
 (2,'ANR','Snow Logistics Antwerp Port Hub','Antwerp','BE','Benelux',51.2194,4.4025,'Gateway',60000,36),
 (3,'DUI','Snow Logistics Duisburg Rhine Hub','Duisburg','DE','DACH',51.4344,6.7623,'Gateway',58000,52),
 (4,'HAM','Snow Logistics Hamburg Hub','Hamburg','DE','DACH',53.5511,9.9937,'Regional',52000,32),
 (5,'CDG','Snow Logistics Paris-Roissy Hub','Paris','FR','France',49.0097,2.5479,'Gateway',70000,44),
 (6,'LYS','Snow Logistics Lyon Hub','Lyon','FR','France',45.7640,4.8357,'Regional',44000,26),
 (7,'MIL','Snow Logistics Milan Hub','Milan','IT','Italy',45.4642,9.1900,'Regional',66000,30),
 (8,'MAD','Snow Logistics Madrid Hub','Madrid','ES','Iberia',40.4168,-3.7038,'Regional',62000,28),
 (9,'BCN','Snow Logistics Barcelona Hub','Barcelona','ES','Iberia',41.3874,2.1686,'Cross-dock',32000,20),
 (10,'WAW','Snow Logistics Warsaw Hub','Warsaw','PL','CEE',52.2297,21.0122,'Regional',76000,30),
 (11,'PRG','Snow Logistics Prague Hub','Prague','CZ','CEE',50.0755,14.4378,'Cross-dock',46000,18),
 (12,'VIE','Snow Logistics Vienna Hub','Vienna','AT','DACH',48.2082,16.3738,'Cross-dock',34000,20)
AS t(hub_id,hub_code,hub_name,city,country,region,lat,lon,hub_type,sort_capacity_daily,dock_doors);

-- 40 directional road lanes (20 corridors x 2 directions); road distance = great-circle x 1.22
CREATE OR REPLACE TABLE DEMO.LOGISTICS.LANES AS
WITH c AS (SELECT * FROM VALUES
 ('RTM','DUI','Rhine'),('RTM','ANR','North Sea'),('RTM','HAM','North Sea'),('RTM','CDG','North Sea'),('ANR','CDG','North Sea'),
 ('ANR','DUI','Rhine'),('DUI','HAM','Rhine'),('DUI','PRG','East-West'),('DUI','MIL','Alpine'),('DUI','WAW','East-West'),
 ('HAM','WAW','East-West'),('CDG','LYS','Rhone'),('CDG','MAD','Pyrenees'),('LYS','MIL','Alpine'),('LYS','BCN','Pyrenees'),
 ('BCN','MAD','Iberia'),('MIL','VIE','Alpine'),('VIE','PRG','Danube'),('PRG','WAW','East-West'),('VIE','WAW','Danube')
 AS t(a,b,corridor)),
d AS (SELECT a o, b dst, corridor FROM c UNION ALL SELECT b, a, corridor FROM c)
SELECT ROW_NUMBER() OVER (ORDER BY o.hub_id, h.hub_id) lane_id, d.o||'-'||d.dst lane_code,
 o.hub_id origin_hub_id, h.hub_id dest_hub_id, o.city origin_city, h.city dest_city, d.corridor,
 o.country<>h.country AS is_cross_border,
 ROUND(HAVERSINE(o.lat,o.lon,h.lat,h.lon)*1.22) distance_km,
 ROUND(HAVERSINE(o.lat,o.lon,h.lat,h.lon)*1.22/68 + 1.5,1) transit_hours,
 ROUND(0.6 + MOD(o.hub_id*5+h.hub_id*3,9)/10, 2) lane_weight
FROM d JOIN DEMO.LOGISTICS.HUBS o ON o.hub_code=d.o JOIN DEMO.LOGISTICS.HUBS h ON h.hub_code=d.dst;

-- Service levels with price and SLA
CREATE OR REPLACE TABLE DEMO.LOGISTICS.SERVICE_LEVELS AS
SELECT * FROM VALUES ('Express',24,0.30,14.5),('Standard',48,0.50,8.9),('Economy',96,0.20,6.2)
AS t(service_level,sla_hours,volume_share,price_per_parcel_eur);

-- 240 shipper accounts across 4 segments
CREATE OR REPLACE TABLE DEMO.LOGISTICS.CUSTOMERS AS
SELECT SEQ4()+1 customer_id,
 ARRAY_CONSTRUCT('E-commerce','E-commerce','Automotive','FMCG','FMCG','Pharma')[MOD(SEQ4(),6)]::STRING segment,
 ARRAY_CONSTRUCT('Nordwind','Alpina','Iberica','Lumen','Vistula','Danubia','Rhenus','Aurora','Baltica','Provence')[MOD(SEQ4(),10)]::STRING||' '||
 ARRAY_CONSTRUCT('Retail','Parts','Foods','Health','Goods','Trading')[MOD(SEQ4()*7,6)]::STRING||' '||(SEQ4()+1) customer_name,
 ARRAY_CONSTRUCT('NL','BE','DE','FR','IT','ES','PL','CZ','AT')[UNIFORM(0,8,RANDOM())]::STRING country,
 ARRAY_CONSTRUCT('Gold','Silver','Silver','Bronze')[UNIFORM(0,3,RANDOM())]::STRING contract_tier
FROM TABLE(GENERATOR(ROWCOUNT=>240));

-- Calendar with European peaks/holidays, weather severity (0-1) and diesel price (EUR/l), 2024-01-01 .. today + 90
CREATE OR REPLACE TABLE DEMO.LOGISTICS.CALENDAR AS
SELECT d AS date_day, YEAR(d) yr, MONTH(d) mon, DAYOFWEEKISO(d) dow, WEEKOFYEAR(d) wk, DAYOFWEEKISO(d)>=6 AS is_weekend,
 CASE WHEN MONTH(d)=11 AND DAY(d) BETWEEN 23 AND 29 AND DAYOFWEEKISO(d)=5 THEN 'Black Friday'
      WHEN MONTH(d)=11 AND DAY(d) BETWEEN 26 AND 30 AND DAYOFWEEKISO(d)=1 THEN 'Cyber Monday'
      WHEN MONTH(d)=11 AND DAY(d)=11 THEN 'Singles Day'
      WHEN MONTH(d)=12 AND DAY(d) BETWEEN 1 AND 20 THEN 'Christmas Peak'
      WHEN MONTH(d)=12 AND DAY(d) BETWEEN 24 AND 26 THEN 'Christmas'
      WHEN MONTH(d)=1 AND DAY(d)=1 THEN 'New Year'
      WHEN MONTH(d)=5 AND DAY(d)=1 THEN 'Labour Day'
      WHEN d IN ('2024-03-29','2024-04-01','2025-04-18','2025-04-21','2026-04-03','2026-04-06','2027-03-26','2027-03-29') THEN 'Easter'
      WHEN MONTH(d)=8 AND DAY(d) BETWEEN 1 AND 25 THEN 'Summer Slowdown'
      ELSE NULL END AS holiday,
 ROUND(GREATEST(0, LEAST(1, 0.35*COS((DAYOFYEAR(d)-15)/365*2*PI()) + 0.15 + UNIFORM(-15,25,RANDOM())/100)),2) weather_severity,
 ROUND(1.62 + 0.10*SIN(DATEDIFF(day,'2024-01-01',d)/120) + 0.04*SIN(DATEDIFF(day,'2024-01-01',d)/23) + UNIFORM(-2,2,RANDOM())/100,3) diesel_eur_l
FROM (SELECT DATEADD(day,SEQ4(),'2024-01-01')::DATE d FROM TABLE(GENERATOR(ROWCOUNT=>1300))) WHERE d<=DATEADD(day,90,CURRENT_DATE());

-- Shipper campaigns (customer promotions that drive parcel volume) every ~14 days
CREATE OR REPLACE TABLE DEMO.LOGISTICS.SHIPPER_CAMPAIGNS AS
SELECT campaign_id, campaign_name, segment, start_date, DATEADD(day,5,start_date) end_date, volume_uplift_pct FROM (
SELECT SEQ4()+1 campaign_id, ARRAY_CONSTRUCT('Flash Sale','Mid-Season Sale','Product Launch','Restock Drive','Clearance')[MOD(SEQ4(),5)]::STRING campaign_name,
 ARRAY_CONSTRUCT('E-commerce','FMCG','Automotive','E-commerce','Pharma')[MOD(SEQ4()*3,5)]::STRING segment,
 DATEADD(day,SEQ4()*14,'2024-01-08')::DATE start_date, ROUND(UNIFORM(15,45,RANDOM())/100,2) volume_uplift_pct
FROM TABLE(GENERATOR(ROWCOUNT=>85)));
