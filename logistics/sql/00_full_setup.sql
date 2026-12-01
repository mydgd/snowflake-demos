-- =====================================================================
-- logistics demo - FULL SETUP (all numbered scripts in one file)
-- Run top-to-bottom in a new account as SYSADMIN.
-- =====================================================================
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE DATABASE IF NOT EXISTS DEMO;


-- >>>>>>>>>>>>>>>>>>>> 01_schema_and_dimensions.sql <<<<<<<<<<<<<<<<<<<<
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


-- >>>>>>>>>>>>>>>>>>>> 02_daily_shipments.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Logistics demo — 02: daily shipments fact (lane x service level x segment x day, 2024-01-01 .. yesterday, ~510k rows)
-- Volume = lane base x trend x weekday x Q4 peak x EU holiday/peak multipliers x campaign uplift x noise.
-- On-time % falls with weather (Alpine/Pyrenees most), peak load and tighter SLAs. Cost tracks km x diesel price.

CREATE OR REPLACE TABLE DEMO.LOGISTICS.DAILY_SHIPMENTS AS
WITH base AS (
 SELECT l.lane_id, l.corridor, l.distance_km, l.lane_weight, s.service_level, s.sla_hours, s.price_per_parcel_eur, g.segment,
  2600 * l.lane_weight * s.volume_share
  * CASE g.segment WHEN 'E-commerce' THEN 1.6 WHEN 'FMCG' THEN 1.1 WHEN 'Automotive' THEN 0.7 ELSE 0.35 END AS base_parcels
 FROM DEMO.LOGISTICS.LANES l CROSS JOIN DEMO.LOGISTICS.SERVICE_LEVELS s
 CROSS JOIN (SELECT column1 segment FROM VALUES ('E-commerce'),('FMCG'),('Automotive'),('Pharma')) g),
d AS (
 SELECT b.*, c.date_day, c.holiday, c.dow, c.mon, c.weather_severity, c.diesel_eur_l, cp.volume_uplift_pct,
  b.base_parcels
  * (1 + 0.12*DATEDIFF(day,'2024-01-01',c.date_day)/365)
  * CASE WHEN c.dow=7 THEN 0.25 WHEN c.dow=6 THEN 0.55 WHEN c.dow=1 THEN 1.15 ELSE 1.0 END
  * (1 + IFF(b.segment='E-commerce',0.45,0.12)*GREATEST(0,c.mon-9)/3)
  * CASE c.holiday WHEN 'Black Friday' THEN IFF(b.segment='E-commerce',2.8,1.3) WHEN 'Cyber Monday' THEN IFF(b.segment='E-commerce',2.4,1.2)
     WHEN 'Singles Day' THEN IFF(b.segment='E-commerce',1.7,1.05) WHEN 'Christmas Peak' THEN IFF(b.segment='E-commerce',1.9,1.25)
     WHEN 'Christmas' THEN 0.3 WHEN 'New Year' THEN 0.25 WHEN 'Labour Day' THEN 0.45 WHEN 'Easter' THEN 0.5
     WHEN 'Summer Slowdown' THEN IFF(b.segment='Automotive',0.55,0.85) ELSE 1 END
  * IFF(cp.volume_uplift_pct IS NOT NULL, 1+cp.volume_uplift_pct, 1) AS lam
 FROM base b JOIN DEMO.LOGISTICS.CALENDAR c ON c.date_day BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())
 LEFT JOIN DEMO.LOGISTICS.SHIPPER_CAMPAIGNS cp ON cp.segment=b.segment AND c.date_day BETWEEN cp.start_date AND cp.end_date),
v AS (
 SELECT d.*, GREATEST(0, ROUND(lam*(0.75+UNIFORM(0,50,RANDOM())/100))) parcels,
  LEAST(0.995, GREATEST(0.55,
    0.975 - IFF(sla_hours=24,0.035,0)
    - weather_severity*IFF(corridor IN ('Alpine','Pyrenees'),0.16,0.06)
    - IFF(holiday IN ('Black Friday','Cyber Monday','Christmas Peak'),0.07,0)
    + UNIFORM(-25,15,RANDOM())/1000)) otp
 FROM d)
SELECT date_day, lane_id, service_level, segment,
 parcels,
 GREATEST(IFF(parcels>0,1,0), ROUND(parcels/IFF(segment IN ('Automotive','FMCG'),6,14))) shipments,
 ROUND(parcels/IFF(segment IN ('Automotive','FMCG'),18,40),1) pallets,
 ROUND(parcels*price_per_parcel_eur*(0.8+distance_km/2500),2) revenue_eur,
 ROUND(parcels*(1.1 + distance_km*0.0042*diesel_eur_l/1.6)*(0.9+UNIFORM(0,20,RANDOM())/100),2) cost_eur,
 ROUND(parcels*otp) on_time_parcels,
 ROUND(parcels/38*distance_km*0.0009*62,1) co2_kg,
 ROUND(parcels/38*distance_km,0) truck_km,
 volume_uplift_pct IS NOT NULL AS on_campaign
FROM v;

SELECT COUNT(*), SUM(parcels), SUM(revenue_eur), ROUND(SUM(on_time_parcels)/SUM(parcels),3) otp, MIN(date_day), MAX(date_day)
FROM DEMO.LOGISTICS.DAILY_SHIPMENTS;


-- >>>>>>>>>>>>>>>>>>>> 03_state_fleet_twin.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Logistics demo — 03: hub capacity state, fleet, history, hourly throughput, digital-twin zones, live tables, linehaul bookings

-- Current capacity position per hub (forecast-ish next-day demand vs sort capacity / fleet)
CREATE OR REPLACE TABLE DEMO.LOGISTICS.HUB_CAPACITY AS
WITH vol AS (
 SELECT l.origin_hub_id hub_id, SUM(d.parcels)/28 avg_daily_out, STDDEV(d.parcels) sd
 FROM DEMO.LOGISTICS.DAILY_SHIPMENTS d JOIN DEMO.LOGISTICS.LANES l USING(lane_id)
 WHERE d.date_day >= DATEADD(day,-28,CURRENT_DATE()) GROUP BY 1)
SELECT h.hub_id, ROUND(v.avg_daily_out) avg_daily_parcels, h.sort_capacity_daily,
 ROUND(v.avg_daily_out * (1.0 + 0.06*MOD(h.hub_id,3))) parcels_expected_tomorrow,
 h.dock_doors, LEAST(h.dock_doors, ROUND(h.dock_doors*(0.55+MOD(h.hub_id*5,7)/14))) docks_occupied,
 ROUND(v.avg_daily_out/900) + 6 trucks_assigned,
 ROUND((ROUND(v.avg_daily_out/900)+6) * (0.78 + MOD(h.hub_id*3,6)/20)) trucks_available,
 ROUND((ROUND(v.avg_daily_out/900)+6) * 1.1 * (0.8 + MOD(h.hub_id*11,7)/20)) drivers_available,
 ROUND(v.avg_daily_out * IFF(MOD(h.hub_id,4)=3, 0.08, 0.02)) backlog_parcels,
 CURRENT_TIMESTAMP()::TIMESTAMP_NTZ last_updated
FROM DEMO.LOGISTICS.HUBS h JOIN vol v USING(hub_id);

-- Fleet: 260 trucks, each assigned to a lane with progress 0..1 (moved by the live stream)
CREATE OR REPLACE TABLE DEMO.LOGISTICS.FLEET AS
SELECT SEQ4()+1 truck_id, 'SL-'||LPAD(SEQ4()+1,4,'0') plate,
 ARRAY_CONSTRUCT('Tractor + Curtainsider','Tractor + Curtainsider','Mega Trailer','Reefer','Swap Body')[MOD(SEQ4(),5)]::STRING truck_type,
 IFF(MOD(SEQ4(),5)=3,'Diesel',ARRAY_CONSTRUCT('Diesel','Diesel','Diesel','LNG','Electric','HVO')[UNIFORM(0,5,RANDOM())]::STRING) fuel_type,
 MOD(SEQ4(),40)+1 lane_id, UNIFORM(0,100,RANDOM())/100 progress,
 ARRAY_CONSTRUCT('En route','En route','En route','En route','Loading','Unloading','Delayed')[UNIFORM(0,6,RANDOM())]::STRING status,
 UNIFORM(0,30,RANDOM()) delay_min
FROM TABLE(GENERATOR(ROWCOUNT=>260));

-- Next lane for a truck arriving at its destination (used by the live stream)
CREATE OR REPLACE TABLE DEMO.LOGISTICS.NEXT_LANE AS
SELECT c.lane_id, MIN(n.lane_id) next_lane_id FROM DEMO.LOGISTICS.LANES c
JOIN DEMO.LOGISTICS.LANES n ON n.origin_hub_id=c.dest_hub_id AND n.dest_hub_id<>c.origin_hub_id GROUP BY 1;

-- 180-day hub utilisation history
CREATE OR REPLACE TABLE DEMO.LOGISTICS.HUB_CAPACITY_HISTORY AS
SELECT d.date_day, l.origin_hub_id hub_id, SUM(d.parcels) parcels_out,
 ROUND(SUM(d.parcels)/MAX(h.sort_capacity_daily),3) sort_utilisation,
 ROUND(SUM(d.parcels)*IFF(SUM(d.parcels)>MAX(h.sort_capacity_daily)*0.95,0.08,0.01)) backlog_parcels,
 SUM(IFF(d.on_time_parcels < d.parcels*0.85 AND d.service_level='Express',1,0)) late_linehauls
FROM DEMO.LOGISTICS.DAILY_SHIPMENTS d JOIN DEMO.LOGISTICS.LANES l USING(lane_id) JOIN DEMO.LOGISTICS.HUBS h ON h.hub_id=l.origin_hub_id
WHERE d.date_day >= DATEADD(day,-180,CURRENT_DATE()) GROUP BY 1,2;

-- Hourly sorter throughput per hub (night sort peak 22:00-04:00, day peak 14:00), 365 days
CREATE OR REPLACE TABLE DEMO.LOGISTICS.HUB_HOURLY_THROUGHPUT AS
SELECT c.date_day, h.hub_id, hr.hr,
 ROUND(h.sort_capacity_daily/24 * (0.35 + 1.1*EXP(-POWER(MOD(hr.hr+24-1,24)-0,2)/8) + 1.1*EXP(-POWER(hr.hr-23,2)/6) + 0.5*EXP(-POWER(hr.hr-14,2)/8))
  * CASE WHEN c.dow=7 THEN 0.3 WHEN c.dow=6 THEN 0.6 ELSE 1 END * IFF(c.holiday IN ('Black Friday','Cyber Monday','Christmas Peak'),1.5,1)
  * (0.85+UNIFORM(0,30,RANDOM())/100)) parcels_sorted,
 ROUND(0.985+UNIFORM(-25,10,RANDOM())/1000,3) scan_rate
FROM DEMO.LOGISTICS.CALENDAR c CROSS JOIN DEMO.LOGISTICS.HUBS h CROSS JOIN (SELECT SEQ4() hr FROM TABLE(GENERATOR(ROWCOUNT=>24))) hr
WHERE c.date_day BETWEEN DATEADD(day,-365,CURRENT_DATE()) AND DATEADD(day,-1,CURRENT_DATE());

-- Digital-twin hub floor: 12 zones per hub (SVG 810 x 560)
CREATE OR REPLACE TABLE DEMO.LOGISTICS.HUB_ZONES AS
SELECT h.hub_id, z.* FROM DEMO.LOGISTICS.HUBS h CROSS JOIN (SELECT * FROM VALUES
 ('Z01','Yard & Gate','yard',40,30,730,60),
 ('Z02','Inbound Docks','dock',40,110,140,330),('Z03','Unloading','process',200,110,130,150),('Z04','Customs & Security','process',200,280,130,160),
 ('Z05','Sorter Loop A','sorter',350,110,190,150),('Z06','Sorter Loop B','sorter',350,280,190,160),
 ('Z07','Pallet Storage','storage',560,110,90,150),('Z08','Cold Room (Pharma)','cold',560,280,90,160),
 ('Z09','Cross-Dock Lane','process',670,110,100,150),('Z10','Returns','process',670,280,100,160),
 ('Z11','Outbound Docks','dock',40,460,580,70),('Z12','Dispatch Office','office',640,460,130,70)
 AS t(zone_id,zone_name,zone_type,x,y,w,h)) z;

-- Live tables fed by SP_STREAM_LOGISTICS_EVENTS while the app is open
CREATE OR REPLACE TABLE DEMO.LOGISTICS.LIVE_SCANS (scan_id STRING, event_ts TIMESTAMP_NTZ, hub_id INT, lane_id INT, service_level STRING, segment STRING, customer_id INT, parcels INT, revenue_eur NUMBER(12,2), scan_type STRING);
CREATE OR REPLACE TABLE DEMO.LOGISTICS.LIVE_ZONE_SENSORS (event_ts TIMESTAMP_NTZ, hub_id INT, zone_id STRING, utilisation_pct FLOAT, throughput_ph INT, queue_trucks INT, temperature_c FLOAT, alert STRING);

-- Action table: extra linehaul trucks booked / lanes rerouted from the app
CREATE TABLE IF NOT EXISTS DEMO.LOGISTICS.LINEHAUL_BOOKINGS (
  booking_id STRING DEFAULT UUID_STRING(),
  created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  lane_id INT, action_type STRING, trucks INT, via_hub_id INT, est_cost_eur NUMBER(12,2),
  status STRING DEFAULT 'BOOKED', source STRING DEFAULT 'Control Tower');


-- >>>>>>>>>>>>>>>>>>>> 04_analytic_views.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Logistics demo — 04: analytic views used by the app, the agent and the notebook

CREATE OR REPLACE VIEW DEMO.LOGISTICS.V_SHIPMENTS_ENRICHED AS
SELECT d.date_day, d.lane_id, l.lane_code, l.corridor, l.is_cross_border, l.distance_km,
 o.hub_id origin_hub_id, o.hub_code origin_hub, o.city origin_city, o.country origin_country, o.region origin_region,
 t.hub_code dest_hub, t.city dest_city, t.country dest_country,
 d.service_level, d.segment, d.parcels, d.shipments, d.pallets, d.revenue_eur, d.cost_eur,
 d.revenue_eur - d.cost_eur margin_eur, d.on_time_parcels, d.co2_kg, d.truck_km, d.on_campaign,
 c.holiday, c.is_weekend, c.weather_severity, c.diesel_eur_l
FROM DEMO.LOGISTICS.DAILY_SHIPMENTS d JOIN DEMO.LOGISTICS.LANES l USING(lane_id)
JOIN DEMO.LOGISTICS.HUBS o ON o.hub_id=l.origin_hub_id JOIN DEMO.LOGISTICS.HUBS t ON t.hub_id=l.dest_hub_id
JOIN DEMO.LOGISTICS.CALENDAR c ON c.date_day=d.date_day;

CREATE OR REPLACE VIEW DEMO.LOGISTICS.V_HUB_CAPACITY_STATUS AS
SELECT c.hub_id, h.hub_code, h.hub_name, h.city, h.country, h.region, h.lat, h.lon,
 c.avg_daily_parcels, c.sort_capacity_daily, c.parcels_expected_tomorrow, c.backlog_parcels,
 ROUND((c.parcels_expected_tomorrow + c.backlog_parcels)/c.sort_capacity_daily,3) projected_utilisation,
 c.dock_doors, c.docks_occupied, c.trucks_assigned, c.trucks_available, c.drivers_available,
 GREATEST(0, CEIL((c.parcels_expected_tomorrow + c.backlog_parcels)/900) + 6 - LEAST(c.trucks_available, c.drivers_available)) truck_gap,
 CASE WHEN (c.parcels_expected_tomorrow + c.backlog_parcels)/c.sort_capacity_daily >= 1.0 THEN 'Overloaded'
      WHEN (c.parcels_expected_tomorrow + c.backlog_parcels)/c.sort_capacity_daily >= 0.9 THEN 'Critical'
      WHEN (c.parcels_expected_tomorrow + c.backlog_parcels)/c.sort_capacity_daily >= 0.8 THEN 'Watch'
      WHEN (c.parcels_expected_tomorrow + c.backlog_parcels)/c.sort_capacity_daily < 0.45 THEN 'Underused'
      ELSE 'Healthy' END capacity_status,
 ROUND(GREATEST(0, c.parcels_expected_tomorrow + c.backlog_parcels - c.sort_capacity_daily) * 9.5, 0) revenue_at_risk_eur
FROM DEMO.LOGISTICS.HUB_CAPACITY c JOIN DEMO.LOGISTICS.HUBS h USING(hub_id);

CREATE OR REPLACE VIEW DEMO.LOGISTICS.V_FLEET_POSITIONS AS
SELECT f.truck_id, f.plate, f.truck_type, f.fuel_type, f.status, f.delay_min, f.progress, l.lane_id, l.lane_code, l.corridor,
 o.city origin_city, t.city dest_city,
 ROUND(o.lat + (t.lat-o.lat)*f.progress, 5) lat, ROUND(o.lon + (t.lon-o.lon)*f.progress, 5) lon
FROM DEMO.LOGISTICS.FLEET f JOIN DEMO.LOGISTICS.LANES l USING(lane_id)
JOIN DEMO.LOGISTICS.HUBS o ON o.hub_id=l.origin_hub_id JOIN DEMO.LOGISTICS.HUBS t ON t.hub_id=l.dest_hub_id;

SELECT capacity_status, COUNT(*), SUM(revenue_at_risk_eur) FROM DEMO.LOGISTICS.V_HUB_CAPACITY_STATUS GROUP BY 1;


-- >>>>>>>>>>>>>>>>>>>> 05_streaming_procedure.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Logistics demo — 05: live streaming procedure
-- Called by the app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N parcel scan events, advances every truck along its lane (GPS),
-- updates hub backlog, writes one sensor snapshot per hub zone with alerts, trims old live rows.

CREATE OR REPLACE PROCEDURE DEMO.LOGISTICS.SP_STREAM_LOGISTICS_EVENTS(N_SCANS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates live parcel scans, truck GPS movement and hub-zone sensor readings; called by the Snow Logistics control tower app while open'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  INSERT INTO DEMO.LOGISTICS.LIVE_SCANS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), l.origin_hub_id, l.lane_id, g.svc, g.seg, UNIFORM(1,240,RANDOM()),
         g.parcels, ROUND(g.parcels * CASE g.svc WHEN 'Express' THEN 14.5 WHEN 'Standard' THEN 8.9 ELSE 6.2 END * (0.8+l.distance_km/2500),2),
         ARRAY_CONSTRUCT('Inbound','Sorted','Sorted','Loaded','Loaded','Delivered','Exception')[UNIFORM(0,6,RANDOM())]::STRING
  FROM (SELECT UNIFORM(1,40,RANDOM()) lid, UNIFORM(5,120,RANDOM()) parcels,
          ARRAY_CONSTRUCT('Express','Standard','Standard','Economy')[UNIFORM(0,3,RANDOM())]::STRING svc,
          ARRAY_CONSTRUCT('E-commerce','E-commerce','FMCG','Automotive','Pharma')[UNIFORM(0,4,RANDOM())]::STRING seg
        FROM TABLE(GENERATOR(ROWCOUNT=>:N_SCANS))) g
  JOIN DEMO.LOGISTICS.LANES l ON l.lane_id=g.lid;

  -- move trucks (~1-3% of the lane per tick); arrive -> unload and start a new lane from the destination
  UPDATE DEMO.LOGISTICS.FLEET f SET
    progress = IFF(f.progress >= 1, 0, LEAST(1, f.progress + IFF(f.status='Delayed',0.004,0.01+UNIFORM(0,20,RANDOM())/1000))),
    status = CASE WHEN f.progress >= 1 THEN 'Loading' WHEN UNIFORM(1,100,RANDOM())<=2 THEN 'Delayed'
                  WHEN f.status IN ('Loading','Unloading') OR (f.status='Delayed' AND UNIFORM(1,100,RANDOM())<=20) THEN 'En route' ELSE f.status END,
    delay_min = IFF(f.status='Delayed', f.delay_min + 1, GREATEST(0, f.delay_min - 1)),
    lane_id = IFF(f.progress >= 1, COALESCE(n.next_lane_id, f.lane_id), f.lane_id)
  FROM DEMO.LOGISTICS.NEXT_LANE n WHERE n.lane_id = f.lane_id;

  MERGE INTO DEMO.LOGISTICS.HUB_CAPACITY h USING (
     SELECT hub_id, SUM(parcels) p FROM DEMO.LOGISTICS.LIVE_SCANS WHERE event_ts >= DATEADD(second,-6,:ts) AND scan_type='Inbound' GROUP BY 1) s
  ON h.hub_id=s.hub_id
  WHEN MATCHED THEN UPDATE SET backlog_parcels = IFF(UNIFORM(1,100,RANDOM())<=25, GREATEST(0, h.backlog_parcels - s.p*4), h.backlog_parcels + s.p), last_updated=:ts;

  INSERT INTO DEMO.LOGISTICS.LIVE_ZONE_SENSORS
  SELECT :ts, z.hub_id, z.zone_id, util, thr, q, temp,
    CASE WHEN z.zone_type='sorter' AND util < 15 THEN 'Sorter jam - throughput collapsed'
         WHEN z.zone_type='dock' AND q >= 6 THEN 'Dock overflow - trucks queuing'
         WHEN z.zone_type='cold' AND temp > 8 THEN 'Cold room breach - pharma at risk'
         WHEN z.zone_type='yard' AND q >= 9 THEN 'Late linehaul - yard congestion' ELSE NULL END
  FROM (
    SELECT z.hub_id, z.zone_id, z.zone_type,
      ROUND(LEAST(100, GREATEST(3, 100*COALESCE(b.load,0.7) * (0.7 + MOD(TRY_TO_NUMBER(SUBSTR(z.zone_id,2))*7 + z.hub_id, 5)*0.08)
        * (0.75 + 0.35*EXP(-POWER(MOD(HOUR(:ts)+1,24)-0,2)/10)) + UNIFORM(-6,6,RANDOM())
        - IFF(z.zone_type='sorter' AND UNIFORM(1,100,RANDOM())<=2, 80, 0))),1) util,
      IFF(z.zone_type='sorter', ROUND(h.sort_capacity_daily/20*(0.6+UNIFORM(0,40,RANDOM())/100)), NULL) thr,
      IFF(z.zone_type IN ('dock','yard'), IFF(COALESCE(b.load,0.7)>0.9, UNIFORM(0,10,RANDOM()), UNIFORM(0,7,RANDOM())), 0) q,
      ROUND(IFF(z.zone_type='cold', 4.5 + UNIFORM(-10,10,RANDOM())/10 + IFF(UNIFORM(1,100,RANDOM())<=3,5,0), 17 + UNIFORM(-20,20,RANDOM())/10),1) temp
    FROM DEMO.LOGISTICS.HUB_ZONES z JOIN DEMO.LOGISTICS.HUBS h USING(hub_id)
    LEFT JOIN (SELECT hub_id, (parcels_expected_tomorrow+backlog_parcels)/sort_capacity_daily load FROM DEMO.LOGISTICS.HUB_CAPACITY) b USING(hub_id)) z;

  DELETE FROM DEMO.LOGISTICS.LIVE_SCANS WHERE event_ts < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.LOGISTICS.LIVE_ZONE_SENSORS WHERE event_ts < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_SCANS;
END;
$$;

-- Manual test
CALL DEMO.LOGISTICS.SP_STREAM_LOGISTICS_EVENTS(20);


-- >>>>>>>>>>>>>>>>>>>> 06_forecasting_and_linehaul_plan.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Logistics demo — 06: forecasting & linehaul plan (same SQL as logistics/Machine Learning/logistics_forecasting.ipynb)
-- Multi-series SNOWFLAKE.ML.FORECAST per origin region x customer segment (24 series) with
-- weekend / peak / closure-holiday / campaign / weather / diesel features.

USE SCHEMA DEMO.LOGISTICS;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT s.origin_region || ' | ' || s.segment AS series, s.date_day::TIMESTAMP_NTZ AS ts, SUM(s.parcels)::FLOAT AS parcels,
  MAX(IFF(c.is_weekend,1,0)) is_weekend,
  MAX(IFF(c.holiday IN ('Black Friday','Cyber Monday','Christmas Peak','Singles Day'),1,0)) is_peak,
  MAX(IFF(c.holiday IN ('Christmas','New Year','Labour Day','Easter'),1,0)) is_closure,
  MAX(IFF(c.holiday='Summer Slowdown',1,0)) is_summer,
  MAX(IFF(s.on_campaign,1,0)) on_campaign, MAX(c.weather_severity) weather_severity, MAX(c.diesel_eur_l) diesel_eur_l
FROM V_SHIPMENTS_ENRICHED s JOIN CALENDAR c ON c.date_day = s.date_day
GROUP BY 1,2;

-- Backtest: train until 60 days ago, score the held-out 60 days
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST LOGISTICS_VOLUME_BT(
  INPUT_DATA => TABLE(FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'PARCELS');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(LOGISTICS_VOLUME_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_peak, is_closure, is_summer, on_campaign, weather_severity, diesel_eur_l
                        FROM FCST_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.parcels actual FROM f JOIN FCST_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT SPLIT_PART(series,' | ',2) segment, ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) AS wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production model on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST LOGISTICS_VOLUME_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'PARCELS',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features for the next 90 days (calendar, campaigns, seasonal weather, last diesel price)
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend,
  IFF(c.holiday IN ('Black Friday','Cyber Monday','Christmas Peak','Singles Day'),1,0) is_peak,
  IFF(c.holiday IN ('Christmas','New Year','Labour Day','Easter'),1,0) is_closure,
  IFF(c.holiday='Summer Slowdown',1,0) is_summer,
  IFF(MAX(cp.campaign_id) IS NOT NULL,1,0) on_campaign, c.weather_severity, c.diesel_eur_l
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN SHIPPER_CAMPAIGNS cp ON cp.segment = SPLIT_PART(sr.series,' | ',2) AND c.date_day BETWEEN cp.start_date AND cp.end_date
GROUP BY sr.series, c.date_day, c.is_weekend, c.holiday, c.weather_severity, c.diesel_eur_l;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
SELECT series::STRING series, SPLIT_PART(series::STRING,' | ',1) region, SPLIT_PART(series::STRING,' | ',2) segment, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),0) forecast_parcels, ROUND(GREATEST(lower_bound,0),0) lower_bound, ROUND(upper_bound,0) upper_bound
FROM TABLE(LOGISTICS_VOLUME_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(LOGISTICS_VOLUME_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- Forecast-driven linehaul plan per lane: next-14-day daily parcels vs contracted capacity (recent volume + 5%)
-- 900 parcels per trailer departure, extra departures per day = trucks to book from subcontractors.
CREATE OR REPLACE TABLE LINEHAUL_PLAN AS
WITH mix AS (
  SELECT lane_id, origin_region region, segment, SUM(parcels) p,
    RATIO_TO_REPORT(SUM(parcels)) OVER (PARTITION BY origin_region, segment) share
  FROM V_SHIPMENTS_ENRICHED WHERE date_day >= DATEADD(day,-28,CURRENT_DATE()) AND NOT is_weekend GROUP BY 1,2,3),
fc AS (SELECT region, segment, AVG(forecast_parcels) daily_fc
       FROM FORECAST_RESULTS WHERE forecast_date <= DATEADD(day,14,CURRENT_DATE()) AND DAYOFWEEKISO(forecast_date) <= 5 GROUP BY 1,2),
lane AS (SELECT m.lane_id, m.region, SUM(m.share*fc.daily_fc) daily_parcels_fc, SUM(m.p)/20 daily_parcels_recent
         FROM mix m JOIN fc ON fc.region=m.region AND fc.segment=m.segment GROUP BY 1,2),
trucks AS (SELECT lane_id, COUNT(*) trucks_on_lane FROM FLEET GROUP BY 1),
calc AS (
  SELECT l.*, ln.lane_code, ln.corridor, ln.distance_km, ln.transit_hours, COALESCE(t.trucks_on_lane,0) trucks_on_lane,
    CEIL(l.daily_parcels_fc/900) departures_required, CEIL(l.daily_parcels_recent*1.05/900) departures_contracted
  FROM lane l JOIN LANES ln USING(lane_id) LEFT JOIN trucks t USING(lane_id))
SELECT lane_id, lane_code, corridor, region, distance_km, transit_hours,
  ROUND(daily_parcels_recent) daily_parcels_recent, ROUND(daily_parcels_fc) daily_parcels_fc,
  ROUND(100*DIV0(daily_parcels_fc - daily_parcels_recent, daily_parcels_recent),1) growth_pct,
  departures_required, departures_contracted, trucks_on_lane,
  GREATEST(0, departures_required - departures_contracted) extra_trucks_needed,
  ROUND(GREATEST(0, departures_required - departures_contracted) * distance_km * 1.85, 0) est_cost_eur,
  CASE WHEN departures_required - departures_contracted >= 8 THEN 'URGENT'
       WHEN departures_required - departures_contracted >= 5 THEN 'SOON' ELSE 'OK' END priority
FROM calc;

SELECT priority, COUNT(*) lanes, SUM(extra_trucks_needed) trucks FROM LINEHAUL_PLAN GROUP BY 1 ORDER BY 1 DESC;


-- >>>>>>>>>>>>>>>>>>>> 07_semantic_view_and_agent.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Logistics demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 06_forecasting_and_linehaul_plan.sql (FORECAST_RESULTS, LINEHAUL_PLAN).

CREATE OR REPLACE SEMANTIC VIEW DEMO.LOGISTICS.LOGISTICS_SV
TABLES (
  shipments AS DEMO.LOGISTICS.DAILY_SHIPMENTS PRIMARY KEY (date_day, lane_id, service_level, segment) COMMENT='Daily shipments by lane, service level and customer segment',
  lanes AS DEMO.LOGISTICS.LANES PRIMARY KEY (lane_id) COMMENT='Directional road lanes between European hubs with corridor and distance',
  hubs AS DEMO.LOGISTICS.HUBS PRIMARY KEY (hub_id) COMMENT='European hub master: city, country, region, type, sort capacity',
  cal AS DEMO.LOGISTICS.CALENDAR PRIMARY KEY (date_day) COMMENT='Calendar with European peaks/holidays, weather severity and diesel price',
  capacity AS DEMO.LOGISTICS.V_HUB_CAPACITY_STATUS PRIMARY KEY (hub_id) COMMENT='Current hub capacity: projected utilisation, backlog, trucks, drivers, status',
  plan AS DEMO.LOGISTICS.LINEHAUL_PLAN PRIMARY KEY (lane_id) COMMENT='Forecast-driven linehaul plan: extra trucks needed per lane',
  forecast AS DEMO.LOGISTICS.FORECAST_RESULTS PRIMARY KEY (region, segment, forecast_date) COMMENT='90-day ML parcel volume forecast by origin region and segment'
)
RELATIONSHIPS (
  ship_lane AS shipments(lane_id) REFERENCES lanes,
  lane_origin AS lanes(origin_hub_id) REFERENCES hubs,
  ship_cal AS shipments(date_day) REFERENCES cal,
  plan_lane AS plan(lane_id) REFERENCES lanes
)
FACTS (
  shipments.parcels AS parcels, shipments.shipments AS shipments, shipments.pallets AS pallets,
  shipments.revenue_eur AS revenue_eur, shipments.cost_eur AS cost_eur, shipments.on_time_parcels AS on_time_parcels,
  shipments.co2_kg AS co2_kg, shipments.truck_km AS truck_km,
  lanes.distance_km AS distance_km,
  capacity.projected_utilisation AS projected_utilisation, capacity.backlog_parcels AS backlog_parcels,
  capacity.truck_gap AS truck_gap, capacity.revenue_at_risk_eur AS revenue_at_risk_eur, capacity.sort_capacity_daily AS sort_capacity_daily,
  plan.extra_trucks_needed AS extra_trucks_needed, plan.est_cost_eur AS est_cost_eur, plan.daily_parcels_fc AS daily_parcels_fc, plan.growth_pct AS growth_pct,
  forecast.forecast_parcels AS forecast_parcels, forecast.lower_bound AS lower_bound, forecast.upper_bound AS upper_bound
)
DIMENSIONS (
  shipments.ship_date AS date_day WITH SYNONYMS=('date','day','shipping date') COMMENT='Shipment date',
  shipments.ship_month AS DATE_TRUNC('month', date_day) COMMENT='Shipment month',
  shipments.ship_week AS DATE_TRUNC('week', date_day) COMMENT='Shipment week',
  shipments.service_level AS service_level WITH SYNONYMS=('product','service') COMMENT='Express (24h), Standard (48h), Economy (96h)',
  shipments.segment AS segment WITH SYNONYMS=('customer segment','vertical') COMMENT='E-commerce, FMCG, Automotive, Pharma',
  shipments.on_campaign AS on_campaign COMMENT='Shipper campaign active that day',
  lanes.lane_code AS lane_code WITH SYNONYMS=('lane','route') COMMENT='Origin-destination hub codes e.g. DUI-MIL',
  lanes.corridor AS corridor COMMENT='Rhine, North Sea, Alpine, Pyrenees, East-West, Rhone, Iberia, Danube',
  lanes.origin_city AS origin_city, lanes.dest_city AS dest_city WITH SYNONYMS=('destination'),
  lanes.is_cross_border AS is_cross_border,
  hubs.hub_code AS hub_code, hubs.hub_name AS hub_name WITH SYNONYMS=('hub','depot','warehouse'), hubs.city AS city,
  hubs.country AS country COMMENT='ISO code: NL, BE, DE, FR, IT, ES, PL, CZ, AT',
  hubs.region AS region COMMENT='Benelux, DACH, France, Italy, Iberia, CEE',
  hubs.hub_type AS hub_type COMMENT='Gateway, Regional, Cross-dock',
  cal.holiday AS holiday COMMENT='Black Friday, Cyber Monday, Singles Day, Christmas Peak, Christmas, New Year, Easter, Labour Day, Summer Slowdown',
  cal.is_weekend AS is_weekend,
  capacity.cap_hub_code AS hub_code, capacity.cap_city AS city,
  capacity.capacity_status AS capacity_status COMMENT='Overloaded, Critical, Watch, Healthy, Underused',
  plan.priority AS priority COMMENT='Linehaul booking urgency: URGENT, SOON, OK',
  plan.plan_lane_code AS lane_code,
  forecast.forecast_date AS forecast_date, forecast.forecast_region AS region, forecast.forecast_segment AS segment
)
METRICS (
  shipments.total_parcels AS SUM(shipments.parcels) WITH SYNONYMS=('volume','parcel volume'),
  shipments.total_shipments AS SUM(shipments.shipments),
  shipments.total_revenue AS SUM(shipments.revenue_eur) WITH SYNONYMS=('revenue','turnover') COMMENT='Revenue in EUR',
  shipments.total_cost AS SUM(shipments.cost_eur) COMMENT='Operating cost in EUR',
  shipments.total_margin AS SUM(shipments.revenue_eur) - SUM(shipments.cost_eur) WITH SYNONYMS=('profit'),
  shipments.margin_pct AS DIV0(SUM(shipments.revenue_eur) - SUM(shipments.cost_eur), SUM(shipments.revenue_eur)),
  shipments.on_time_pct AS DIV0(SUM(shipments.on_time_parcels), SUM(shipments.parcels)) WITH SYNONYMS=('OTP','on-time delivery','service level performance'),
  shipments.cost_per_parcel AS DIV0(SUM(shipments.cost_eur), SUM(shipments.parcels)),
  shipments.total_co2_kg AS SUM(shipments.co2_kg) WITH SYNONYMS=('emissions','carbon'),
  capacity.total_backlog AS SUM(capacity.backlog_parcels),
  capacity.avg_projected_utilisation AS AVG(capacity.projected_utilisation),
  capacity.total_revenue_at_risk AS SUM(capacity.revenue_at_risk_eur),
  capacity.total_truck_gap AS SUM(capacity.truck_gap),
  plan.total_extra_trucks AS SUM(plan.extra_trucks_needed) WITH SYNONYMS=('trucks to book'),
  plan.total_booking_cost AS SUM(plan.est_cost_eur),
  forecast.total_forecast_parcels AS SUM(forecast.forecast_parcels) WITH SYNONYMS=('predicted volume','forecast')
)
COMMENT='Snow Logistics European road freight analytics: shipments, lanes, hubs, capacity, forecast and linehaul plan';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.LOGISTICS.LOGISTICS_SV DIMENSIONS lanes.corridor METRICS shipments.total_revenue, shipments.on_time_pct) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.LOGISTICS.LOGISTICS_AGENT
COMMENT='Snow Logistics CoWork: European network operations, capacity, forecast and linehaul planning'
PROFILE='{"display_name":"Snow Logistics CoWork","color":"teal"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are CoWork, Snow Logistics' network operations copilot for hub managers, linehaul planners and account managers across Europe. Lead with the direct answer and key number, then 2-3 concise insights and a recommended action. Format currency as EUR with K/M suffixes and percentages with one decimal. Use charts for trends and comparisons."
  orchestration: "Use the logistics analytics tool for all questions about parcels, shipments, revenue, cost, margin, on-time %, CO2, lanes, corridors, hubs, countries, capacity, backlog, trucks, forecasts and the linehaul plan. Default time range is the last 30 days unless specified. For 'where do I need trucks' use the linehaul plan, URGENT first."
  sample_questions:
    - question: "Which corridors had the worst on-time % in the last 30 days?"
    - question: "Which hubs are overloaded and how much revenue is at risk?"
    - question: "Where do I need to book extra trucks in the next two weeks?"
    - question: "Show forecast parcel volume for E-commerce over the next 30 days by region"
    - question: "How did Black Friday volume compare year over year by segment?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: logistics_analytics
      description: "Snow Logistics daily shipments by lane, service level and segment; European hubs and lanes; calendar with peaks, weather and diesel; current hub capacity status; 90-day ML parcel forecast; forecast-driven linehaul plan."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  logistics_analytics:
    semantic_view: DEMO.LOGISTICS.LOGISTICS_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.LOGISTICS.LOGISTICS_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which hubs are overloaded right now?"}]}]}') AS resp;
