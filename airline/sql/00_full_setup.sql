-- =====================================================================
-- airline demo - FULL SETUP (all numbered scripts in one file)
-- Run top-to-bottom in a new account as SYSADMIN.
-- =====================================================================
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE DATABASE IF NOT EXISTS DEMO;


-- >>>>>>>>>>>>>>>>>>>> 01_schema_and_dimensions.sql <<<<<<<<<<<<<<<<<<<<
-- Falcon Airways (DXB hub) demo — 01: schema and dimension tables (synthetic data)
-- Run as SYSADMIN on ADAPTIVE_WH.

CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
CREATE SCHEMA IF NOT EXISTS DEMO.AIRLINE;

-- DXB hub + 30 destinations with real IATA codes and coordinates
CREATE OR REPLACE TABLE DEMO.AIRLINE.AIRPORTS AS
SELECT * FROM VALUES
 (0,'DXB','Dubai International','Dubai','United Arab Emirates','Hub',25.2532,55.3657),
 (1,'LHR','London Heathrow','London','United Kingdom','Europe',51.4700,-0.4543),
 (2,'CDG','Paris Charles de Gaulle','Paris','France','Europe',49.0097,2.5479),
 (3,'FRA','Frankfurt','Frankfurt','Germany','Europe',50.0379,8.5622),
 (4,'FCO','Rome Fiumicino','Rome','Italy','Europe',41.8003,12.2389),
 (5,'IST','Istanbul','Istanbul','Turkiye','Europe',41.2753,28.7519),
 (6,'MAD','Madrid Barajas','Madrid','Spain','Europe',40.4983,-3.5676),
 (7,'JFK','New York JFK','New York','United States','Americas',40.6413,-73.7781),
 (8,'LAX','Los Angeles','Los Angeles','United States','Americas',33.9416,-118.4085),
 (9,'YYZ','Toronto Pearson','Toronto','Canada','Americas',43.6777,-79.6248),
 (10,'GRU','Sao Paulo Guarulhos','Sao Paulo','Brazil','Americas',-23.4356,-46.4731),
 (11,'BOM','Mumbai','Mumbai','India','South Asia',19.0896,72.8656),
 (12,'DEL','Delhi','Delhi','India','South Asia',28.5562,77.1000),
 (13,'BLR','Bengaluru','Bengaluru','India','South Asia',13.1986,77.7066),
 (14,'KHI','Karachi','Karachi','Pakistan','South Asia',24.9065,67.1608),
 (15,'CMB','Colombo','Colombo','Sri Lanka','South Asia',7.1808,79.8841),
 (16,'MLE','Male Velana','Male','Maldives','South Asia',4.1918,73.5290),
 (17,'SIN','Singapore Changi','Singapore','Singapore','Asia Pacific',1.3644,103.9915),
 (18,'BKK','Bangkok Suvarnabhumi','Bangkok','Thailand','Asia Pacific',13.6900,100.7501),
 (19,'HKG','Hong Kong','Hong Kong','China','Asia Pacific',22.3080,113.9185),
 (20,'NRT','Tokyo Narita','Tokyo','Japan','Asia Pacific',35.7720,140.3929),
 (21,'SYD','Sydney','Sydney','Australia','Asia Pacific',-33.9399,151.1753),
 (22,'PEK','Beijing Capital','Beijing','China','Asia Pacific',40.0799,116.6031),
 (23,'RUH','Riyadh','Riyadh','Saudi Arabia','Middle East',24.9576,46.6988),
 (24,'JED','Jeddah','Jeddah','Saudi Arabia','Middle East',21.6796,39.1565),
 (25,'CAI','Cairo','Cairo','Egypt','Middle East',30.1219,31.4056),
 (26,'AMM','Amman','Amman','Jordan','Middle East',31.7226,35.9932),
 (27,'JNB','Johannesburg','Johannesburg','South Africa','Africa',-26.1392,28.2460),
 (28,'NBO','Nairobi','Nairobi','Kenya','Africa',-1.3192,36.9278),
 (29,'LOS','Lagos','Lagos','Nigeria','Africa',6.5774,3.3212),
 (30,'ADD','Addis Ababa','Addis Ababa','Ethiopia','Africa',8.9779,38.7993)
AS t(airport_id,iata,airport_name,city,country,region,lat,lon);

-- Fleet types
CREATE OR REPLACE TABLE DEMO.AIRLINE.FLEET AS
SELECT * FROM VALUES
 ('A380','Airbus A380-800',14,76,427,12.5,18),
 ('B77W','Boeing 777-300ER',8,42,304,7.5,42),
 ('B789','Boeing 787-9',0,30,260,5.4,16),
 ('A359','Airbus A350-900',0,32,280,5.8,14),
 ('B38M','Boeing 737 MAX 8',0,12,150,2.4,20)
AS t(aircraft_type,aircraft_name,seats_f,seats_j,seats_y,fuel_t_per_hr,fleet_count);

-- One route DXB <-> destination; aircraft and frequency depend on distance/demand
CREATE OR REPLACE TABLE DEMO.AIRLINE.ROUTES AS
WITH a AS (SELECT a.*, ROUND(2*6371*ASIN(SQRT(POWER(SIN(RADIANS(a.lat-25.2532)/2),2)
   + COS(RADIANS(25.2532))*COS(RADIANS(a.lat))*POWER(SIN(RADIANS(a.lon-55.3657)/2),2)))) dist_km
 FROM DEMO.AIRLINE.AIRPORTS a WHERE airport_id>0)
SELECT airport_id AS route_id, 'DXB-'||iata AS route_code, iata AS dest_iata, city AS dest_city, region, dist_km,
 CASE WHEN iata IN ('LHR','JFK','SYD','CDG','LAX','BKK','HKG') THEN 'A380'
      WHEN dist_km>5500 THEN 'B77W' WHEN dist_km>3500 THEN IFF(MOD(airport_id,2)=0,'A359','B789')
      WHEN dist_km>1800 THEN 'B789' ELSE 'B38M' END AS aircraft_type,
 CASE WHEN iata IN ('LHR','BOM','DEL','KHI','RUH','JED') THEN 4 WHEN iata IN ('JFK','CDG','LAX','SYD','FRA','BKK','SIN','CAI','IST') THEN 3
      WHEN dist_km<3000 THEN 2 ELSE 1 END AS daily_freq,
 ROUND(dist_km/820+0.5,1) AS block_hours,
 CASE WHEN region IN ('South Asia','Middle East','Africa') THEN 0.55 ELSE 1.0 END AS yield_factor
FROM a;

-- Cabins with fare levels (USD per km base) and elasticity
CREATE OR REPLACE TABLE DEMO.AIRLINE.CABINS AS
SELECT * FROM VALUES ('F','First',0.62,-0.5),('J','Business',0.34,-0.8),('Y','Economy',0.085,-1.6)
AS t(cabin_code,cabin_name,fare_per_km,price_elasticity);

-- Calendar with Dubai/UAE events, Islamic holidays (approx. dates), school holidays and temperature
CREATE OR REPLACE TABLE DEMO.AIRLINE.CALENDAR AS
SELECT d AS date_day, YEAR(d) yr, MONTH(d) mon, DAYOFWEEKISO(d) dow, WEEKOFYEAR(d) wk, DAYOFWEEKISO(d)>=6 AS is_weekend,
 CASE WHEN d BETWEEN '2024-03-11' AND '2024-04-08' OR d BETWEEN '2025-03-01' AND '2025-03-29' OR d BETWEEN '2026-02-18' AND '2026-03-19' OR d BETWEEN '2027-02-08' AND '2027-03-09' THEN 'Ramadan'
      WHEN d BETWEEN '2024-04-09' AND '2024-04-14' OR d BETWEEN '2025-03-30' AND '2025-04-03' OR d BETWEEN '2026-03-20' AND '2026-03-24' THEN 'Eid al-Fitr'
      WHEN d BETWEEN '2024-06-15' AND '2024-06-19' OR d BETWEEN '2025-06-05' AND '2025-06-09' OR d BETWEEN '2026-05-26' AND '2026-05-30' THEN 'Eid al-Adha'
      WHEN MONTH(d)=12 AND DAY(d) BETWEEN 1 AND 3 THEN 'UAE National Day'
      WHEN MONTH(d)=12 AND DAY(d) BETWEEN 20 AND 31 THEN 'Winter Holidays'
      WHEN MONTH(d)=11 AND DAY(d) BETWEEN 13 AND 17 AND MOD(YEAR(d),2)=1 THEN 'Dubai Airshow'
      WHEN MONTH(d)=10 AND DAY(d) BETWEEN 13 AND 17 THEN 'GITEX Global'
      WHEN (MONTH(d)=12 AND DAY(d)>=15) OR (MONTH(d)=1 AND DAY(d)<=29) THEN 'Dubai Shopping Festival'
      WHEN MONTH(d) IN (7,8) THEN 'Summer Holidays'
      ELSE NULL END AS event_name,
 ROUND(28+8*SIN((DAYOFYEAR(d)-110)/365*2*PI())+UNIFORM(-2,2,RANDOM()),1) AS dxb_temp_c
FROM (SELECT DATEADD(day,SEQ4(),'2024-01-01')::DATE d FROM TABLE(GENERATOR(ROWCOUNT=>1300)))
WHERE d<=DATEADD(day,90,CURRENT_DATE());

-- Fare sales by region (~ every 14 days, 7 days long; economy/business discount)
CREATE OR REPLACE TABLE DEMO.AIRLINE.FARE_PROMOTIONS AS
SELECT promo_id, promo_name, region, start_date, DATEADD(day,6,start_date) end_date, discount_pct FROM (
SELECT SEQ4()+1 promo_id, ARRAY_CONSTRUCT('Falcon Flash Sale','Skywards Bonus','Explore Dubai','Early Bird','Family Fares')[MOD(SEQ4(),5)]::STRING promo_name,
 ARRAY_CONSTRUCT('Europe','Americas','South Asia','Asia Pacific','Middle East','Africa')[MOD(SEQ4()*5,6)]::STRING region,
 DATEADD(day,SEQ4()*14,'2024-01-08')::DATE start_date, ROUND(UNIFORM(10,30,RANDOM())/100,2) discount_pct
FROM TABLE(GENERATOR(ROWCOUNT=>100)));


-- >>>>>>>>>>>>>>>>>>>> 02_daily_flights.sql <<<<<<<<<<<<<<<<<<<<
-- Falcon Airways demo — 02: daily flight fact (route x cabin x day, 2024-01-01 .. yesterday)
-- Demand = seats x base load x trend x weekday x season x events x promo lift (elasticity) x noise.
-- PAX is capped by seats; DEMAND_PAX keeps the unconstrained demand (spill) for capacity planning.

CREATE OR REPLACE TABLE DEMO.AIRLINE.DAILY_FLIGHTS AS
WITH base AS (
 SELECT r.route_id, r.region, r.dist_km, r.daily_freq, r.yield_factor, r.block_hours, f.fuel_t_per_hr,
  c.cabin_code, c.fare_per_km, c.price_elasticity,
  r.daily_freq * CASE c.cabin_code WHEN 'F' THEN f.seats_f WHEN 'J' THEN f.seats_j ELSE f.seats_y END AS seats,
  CASE c.cabin_code WHEN 'F' THEN 0.55 WHEN 'J' THEN 0.68 ELSE 0.80 END * (0.92 + MOD(r.route_id*7,10)/60) AS base_lf
 FROM DEMO.AIRLINE.ROUTES r JOIN DEMO.AIRLINE.FLEET f USING(aircraft_type) CROSS JOIN DEMO.AIRLINE.CABINS c),
d AS (
 SELECT b.*, k.date_day, k.dow, k.mon, k.event_name, k.dxb_temp_c, p.discount_pct,
  b.base_lf
  * (1 + 0.06*DATEDIFF(day,'2024-01-01',k.date_day)/365)
  * CASE WHEN k.dow IN (5,7) THEN 1.06 WHEN k.dow IN (2,3) THEN 0.93 ELSE 1 END
  * CASE WHEN k.mon IN (11,12,1,2,3) THEN 1.10 WHEN k.mon IN (7,8) THEN IFF(b.region IN ('South Asia','Middle East','Africa'),1.12,0.88)
         WHEN k.mon IN (5,6,9) THEN 0.93 ELSE 1 END
  * CASE k.event_name WHEN 'Ramadan' THEN 0.86 WHEN 'Eid al-Fitr' THEN IFF(b.region IN ('South Asia','Middle East','Africa'),1.35,1.12)
      WHEN 'Eid al-Adha' THEN IFF(b.region IN ('South Asia','Middle East','Africa'),1.30,1.08) WHEN 'UAE National Day' THEN 1.12
      WHEN 'Winter Holidays' THEN 1.20 WHEN 'Dubai Shopping Festival' THEN 1.06
      WHEN 'GITEX Global' THEN IFF(b.cabin_code IN ('F','J'),1.35,1.05) WHEN 'Dubai Airshow' THEN IFF(b.cabin_code IN ('F','J'),1.30,1.04) ELSE 1 END
  * IFF(p.discount_pct IS NOT NULL AND b.cabin_code<>'F', 1 + (-b.price_elasticity)*p.discount_pct*0.6, 1) AS lf_raw
 FROM base b JOIN DEMO.AIRLINE.CALENDAR k ON k.date_day BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())
 LEFT JOIN DEMO.AIRLINE.FARE_PROMOTIONS p ON p.region=b.region AND k.date_day BETWEEN p.start_date AND p.end_date),
n AS (
 SELECT d.*, ROUND(seats*lf_raw*(0.88+UNIFORM(0,24,RANDOM())/100)) AS demand_pax,
  -- delays: summer heat/sandstorms, peak events and weekends add minutes
  GREATEST(0, ROUND(UNIFORM(0,14,RANDOM()) + IFF(dxb_temp_c>38,6,0) + IFF(event_name IN ('Eid al-Fitr','Eid al-Adha','Winter Holidays'),8,0)
     + IFF(UNIFORM(1,100,RANDOM())<=4, UNIFORM(40,180,RANDOM()),0) - 4)) AS avg_delay_min
 FROM d)
SELECT date_day, route_id, cabin_code, daily_freq AS flights, seats, demand_pax,
 LEAST(seats, demand_pax) AS pax,
 ROUND(LEAST(seats, demand_pax)/NULLIF(seats,0),4) AS load_factor,
 ROUND(LEAST(seats, demand_pax)*dist_km*fare_per_km*yield_factor*(1-IFF(cabin_code='F',0,COALESCE(discount_pct,0)))*(0.93+UNIFORM(0,14,RANDOM())/100),2) AS revenue_usd,
 -- fuel cost allocated by cabin seat share (~USD 780 per tonne)
 ROUND(daily_freq*block_hours*fuel_t_per_hr*780*seats/NULLIF(SUM(seats) OVER (PARTITION BY route_id, date_day),0),2) AS fuel_cost_usd,
 avg_delay_min, ROUND(IFF(avg_delay_min<=15, 0.93, GREATEST(0.35, 0.93-(avg_delay_min-15)/120)),3) AS otp_pct,
 COALESCE(discount_pct,0) AS discount_pct, discount_pct IS NOT NULL AS on_promo
FROM n;

SELECT COUNT(*), SUM(pax), SUM(revenue_usd), AVG(load_factor), MIN(date_day), MAX(date_day) FROM DEMO.AIRLINE.DAILY_FLIGHTS;


-- >>>>>>>>>>>>>>>>>>>> 03_schedule_gates_crew_twin.sql <<<<<<<<<<<<<<<<<<<<
-- Falcon Airways demo — 03: today's schedule, gates, crew, terminal traffic, DXB digital-twin layout, live + action tables

-- DXB twin layout. Coordinates are in the "airport frame" (1000 x 360): runways run horizontally and the app rotates
-- the whole group by +30 deg so they appear at the real 120/300 deg orientation (12L/30R north, 12R/30L south).
-- NW -> SE order matches the real airport: Concourse D / Terminal 1, Concourse C, Terminal 3 + Concourse B, Concourse A.
CREATE OR REPLACE TABLE DEMO.AIRLINE.TERMINAL_ZONES AS
SELECT * FROM VALUES
 ('RW1','Runway 12L/30R','runway','AIRSIDE',40,20,920,22,0),
 ('RW2','Runway 12R/30L','runway','AIRSIDE',40,318,920,22,0),
 ('CD','Concourse D','concourse','T1',60,110,170,46,1800),
 ('T1','Terminal 1 Check-in','checkin','T1',70,190,150,48,2200),
 ('S1','T1 Security','security','T1',230,190,46,48,600),
 ('CC','Concourse C','concourse','T3',270,100,250,46,3200),
 ('T3','Terminal 3 Check-in','checkin','T3',380,190,150,48,3500),
 ('S3','T3 Security','security','T3',540,190,50,48,900),
 ('IM','Immigration T3','immigration','T3',600,190,60,48,800),
 ('BH','Baggage Hall','baggage','T3',380,246,210,30,0),
 ('RC','Arrivals Reclaim','reclaim','T3',600,246,60,30,1200),
 ('CB','Concourse B','concourse','T3',560,100,330,46,4200),
 ('TR','APM Train A-B','train','T3',780,160,30,90,300),
 ('CA','Concourse A (A380 pier)','concourse','T3',690,252,260,46,3800),
 ('RS','Remote Stands','apron','AIRSIDE',60,262,280,36,0)
AS t(zone_id,zone_name,zone_type,terminal,x,y,w,h,capacity);

-- Gates (contact) along each concourse
CREATE OR REPLACE TABLE DEMO.AIRLINE.GATES AS
WITH c AS (SELECT * FROM VALUES ('A','CA',16,'A380'),('B','CB',20,'B77W'),('C','CC',16,'B77W'),('D','CD',10,'B789') AS t(concourse,zone_id,n,max_type)),
g AS (SELECT c.*, s.i FROM c JOIN (SELECT SEQ4()+1 i FROM TABLE(GENERATOR(ROWCOUNT=>20))) s ON s.i<=c.n)
SELECT g.concourse||g.i AS gate_id, g.concourse, g.zone_id,
 -- even gates on the airside edge (top), odd on the landside edge (bottom) of the concourse
 ROUND(z.x + 8 + (FLOOR((g.i-1)/2)) * (z.w-16)/GREATEST(1,CEIL(g.n/2)-1)) AS gx,
 IFF(MOD(g.i,2)=0, z.y-6, z.y+z.h+6) AS gy,
 IFF(g.concourse='A' OR MOD(g.i,4)=0,'A380','B77W') AS max_aircraft
FROM g JOIN DEMO.AIRLINE.TERMINAL_ZONES z ON z.zone_id=g.zone_id;

-- Today's schedule: every route's departures (and the matching inbound) with gates, times and booked pax
CREATE OR REPLACE TABLE DEMO.AIRLINE.FLIGHT_SCHEDULE AS
WITH f AS (
 SELECT r.*, s.n AS leg_no,
  -- DXB banks: late night, morning, afternoon, evening
  DATEADD(minute, ARRAY_CONSTRUCT(150,520,870,1290)[MOD(r.route_id+s.n,4)]::INT + MOD(r.route_id*37,55) - 20, CURRENT_DATE()::TIMESTAMP_NTZ) AS sched_dep
 FROM DEMO.AIRLINE.ROUTES r JOIN (SELECT SEQ4()+1 n FROM TABLE(GENERATOR(ROWCOUNT=>4))) s ON s.n<=r.daily_freq),
d AS (
 SELECT 'FW'||LPAD((route_id*10+leg_no)*2+1,4,'0') AS flight_no, 'DEP' AS direction, route_id, route_code, dest_iata, aircraft_type, sched_dep AS sched_ts, block_hours
 FROM f
 UNION ALL
 SELECT 'FW'||LPAD((route_id*10+leg_no)*2+2,4,'0'), 'ARR', route_id, dest_iata||'-DXB', dest_iata, aircraft_type,
  DATEADD(minute, -ROUND(75 + MOD(route_id*13,40)), sched_dep), block_hours FROM f),
gt AS (SELECT gate_id, concourse, max_aircraft, ROW_NUMBER() OVER (PARTITION BY IFF(max_aircraft='A380','A','N') ORDER BY concourse, gate_id) rn,
       COUNT(*) OVER (PARTITION BY IFF(max_aircraft='A380','A','N')) cnt FROM DEMO.AIRLINE.GATES)
SELECT d.flight_no, d.direction, d.route_id, d.route_code, d.dest_iata, d.aircraft_type, d.sched_ts, d.block_hours,
 g.gate_id,
 IFF(UNIFORM(1,100,RANDOM())<=18, UNIFORM(15,95,RANDOM()), UNIFORM(-5,10,RANDOM())) AS delay_min,
 ROUND((f.seats_f+f.seats_j+f.seats_y) * (0.72+UNIFORM(0,26,RANDOM())/100)) AS pax_booked,
 f.seats_f+f.seats_j+f.seats_y AS seats,
 ROUND((f.seats_f+f.seats_j+f.seats_y) * (0.72+UNIFORM(0,26,RANDOM())/100) * 1.25) AS bags
FROM (SELECT d.*, ROW_NUMBER() OVER (PARTITION BY IFF(aircraft_type='A380','A','N') ORDER BY sched_ts) k FROM d) d
JOIN DEMO.AIRLINE.FLEET f USING(aircraft_type)
-- round-robin gates in time order; every 19th flight deliberately reuses the previous gate (conflict to resolve)
JOIN gt g ON g.rn = MOD(d.k - IFF(MOD(d.k,19)=0,1,0), g.cnt)+1 AND IFF(d.aircraft_type='A380','A','N') = IFF(g.max_aircraft='A380','A','N');

-- Crew availability by rank, last 60 days and next 14 days
CREATE OR REPLACE TABLE DEMO.AIRLINE.CREW_ROSTER AS
WITH r AS (SELECT * FROM VALUES ('Captain',2,520),('First Officer',2,540),('Cabin Crew',16,4300) AS t(crew_rank,per_flight,pool))
SELECT k.date_day, r.crew_rank,
 ROUND((SELECT SUM(daily_freq*2) FROM DEMO.AIRLINE.ROUTES) * r.per_flight * 1.08) AS required,
 ROUND(r.pool*0.60*(0.92+UNIFORM(0,16,RANDOM())/100) * IFF(k.mon IN (7,8),0.94,1) * IFF(k.event_name IN ('Eid al-Fitr','Eid al-Adha','Winter Holidays'),0.95,1)) AS available,
 ROUND(r.pool*0.04*(0.8+UNIFORM(0,40,RANDOM())/100)) AS standby,
 ROUND(r.pool*0.025*(0.6+UNIFORM(0,80,RANDOM())/100)) AS sick
FROM DEMO.AIRLINE.CALENDAR k CROSS JOIN r
WHERE k.date_day BETWEEN DATEADD(day,-60,CURRENT_DATE()) AND DATEADD(day,14,CURRENT_DATE());

-- Hourly terminal passengers at DXB for the last 365 days (bank structure)
CREATE OR REPLACE TABLE DEMO.AIRLINE.HOURLY_TERMINAL_PAX AS
SELECT k.date_day, t.terminal, h.hr,
 ROUND(IFF(t.terminal='T3',2600,900)
  * (0.25 + EXP(-POWER(h.hr-3,2)/3)*0.9 + EXP(-POWER(h.hr-9,2)/4)*0.8 + EXP(-POWER(h.hr-15,2)/4)*0.6 + EXP(-POWER(h.hr-22,2)/3)*0.85)
  * IFF(k.event_name IN ('Eid al-Fitr','Eid al-Adha','Winter Holidays','UAE National Day'),1.25,1) * IFF(k.event_name='Ramadan',0.88,1)
  * (0.88+UNIFORM(0,24,RANDOM())/100)) AS pax,
 ROUND(6 + UNIFORM(0,8,RANDOM()) + EXP(-POWER(h.hr-3,2)/3)*10 + EXP(-POWER(h.hr-22,2)/3)*8,1) AS avg_security_wait_min
FROM DEMO.AIRLINE.CALENDAR k CROSS JOIN (SELECT column1 terminal FROM VALUES ('T1'),('T3')) t CROSS JOIN (SELECT SEQ4() hr FROM TABLE(GENERATOR(ROWCOUNT=>24))) h
WHERE k.date_day BETWEEN DATEADD(day,-365,CURRENT_DATE()) AND DATEADD(day,-1,CURRENT_DATE());

-- Live tables fed by SP_STREAM_FALCON_EVENTS while the app is open
CREATE OR REPLACE TABLE DEMO.AIRLINE.LIVE_SCANS (scan_id STRING, event_ts TIMESTAMP_NTZ, flight_no STRING, gate_id STRING, scan_type STRING, cabin_code STRING, pax INT, revenue_usd NUMBER(12,2));
CREATE OR REPLACE TABLE DEMO.AIRLINE.LIVE_ZONE_SENSORS (event_ts TIMESTAMP_NTZ, zone_id STRING, occupancy INT, occupancy_pct FLOAT, queue_min FLOAT, belt_load_pct FLOAT, alert STRING);

-- Ops actions raised from the app (gate reassignment, standby crew call-in, extra frequency)
CREATE TABLE IF NOT EXISTS DEMO.AIRLINE.OPS_ACTIONS (
  action_id STRING DEFAULT UUID_STRING(),
  created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  action_type STRING, flight_no STRING, route_code STRING, from_value STRING, to_value STRING, detail STRING,
  status STRING DEFAULT 'SUBMITTED', source STRING DEFAULT 'Falcon Ops Center');


-- >>>>>>>>>>>>>>>>>>>> 04_analytic_views.sql <<<<<<<<<<<<<<<<<<<<
-- Falcon Airways demo — 04: analytic views

-- Daily fact joined to all dimensions (used by notebook, app and semantic view)
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_FLIGHTS_ENRICHED AS
SELECT f.date_day, f.route_id, r.route_code, r.dest_iata, a.city AS dest_city, a.country AS dest_country, r.region, r.dist_km,
 r.aircraft_type, f.cabin_code, c.cabin_name, f.flights, f.seats, f.pax, f.demand_pax, GREATEST(0,f.demand_pax-f.pax) AS spilled_pax,
 f.load_factor, f.revenue_usd, f.fuel_cost_usd,
 -- fuel is ~32% of operating cost
 ROUND(f.fuel_cost_usd/0.32,2) AS total_cost_usd, ROUND(f.revenue_usd - f.fuel_cost_usd/0.32,2) AS operating_profit_usd,
 f.seats*r.dist_km AS ask, f.pax*r.dist_km AS rpk,
 f.avg_delay_min, f.otp_pct, f.discount_pct, f.on_promo,
 k.dow, k.is_weekend, k.mon, k.event_name, k.dxb_temp_c
FROM DEMO.AIRLINE.DAILY_FLIGHTS f
JOIN DEMO.AIRLINE.ROUTES r USING(route_id)
JOIN DEMO.AIRLINE.AIRPORTS a ON a.airport_id=r.route_id
JOIN DEMO.AIRLINE.CABINS c USING(cabin_code)
JOIN DEMO.AIRLINE.CALENDAR k USING(date_day);

-- Today's flights with live status (time-driven), map progress and gate conflicts
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_FLIGHT_STATUS AS
WITH s AS (
 SELECT fs.*, DATEADD(minute, fs.delay_min, fs.sched_ts) AS est_ts, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ AS now_ts,
  a.lat AS dest_lat, a.lon AS dest_lon, a.city AS dest_city, r.region
 FROM DEMO.AIRLINE.FLIGHT_SCHEDULE fs JOIN DEMO.AIRLINE.ROUTES r USING(route_id) JOIN DEMO.AIRLINE.AIRPORTS a ON a.airport_id=fs.route_id)
SELECT s.*,
 CASE WHEN direction='DEP' THEN
   CASE WHEN now_ts < DATEADD(minute,-45,est_ts) THEN IFF(delay_min>=15,'Delayed','Scheduled')
        WHEN now_ts < DATEADD(minute,-10,est_ts) THEN 'Boarding' WHEN now_ts < est_ts THEN 'Final Call'
        WHEN now_ts < DATEADD(minute, block_hours*60, est_ts) THEN 'Airborne' ELSE 'Arrived' END
 ELSE
   CASE WHEN now_ts < DATEADD(minute, -block_hours*60, est_ts) THEN IFF(delay_min>=15,'Delayed','Scheduled')
        WHEN now_ts < est_ts THEN 'Airborne' WHEN now_ts < DATEADD(minute,25,est_ts) THEN 'Landed' ELSE 'At Gate' END END AS status,
 -- 0 = at DXB, 1 = at destination (for the route-network map)
 CASE WHEN direction='DEP' THEN LEAST(1,GREATEST(0, DATEDIFF(second,est_ts,now_ts)/(block_hours*3600)))
      ELSE LEAST(1,GREATEST(0, DATEDIFF(second,now_ts,est_ts)/(block_hours*3600))) END AS route_progress,
 COALESCE(c.n,0) > 0 AS gate_conflict
FROM s
LEFT JOIN (SELECT a.flight_no, COUNT(*) n FROM DEMO.AIRLINE.FLIGHT_SCHEDULE a JOIN DEMO.AIRLINE.FLIGHT_SCHEDULE o
             ON o.gate_id=a.gate_id AND o.flight_no<>a.flight_no
            AND ABS(DATEDIFF(minute, DATEADD(minute,o.delay_min,o.sched_ts), DATEADD(minute,a.delay_min,a.sched_ts))) < 50
           GROUP BY 1) c ON c.flight_no=s.flight_no;

-- Gate board: current/next flight per gate and conflict flag
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_GATE_STATUS AS
SELECT g.gate_id, g.concourse, g.zone_id, g.gx, g.gy, g.max_aircraft,
 n.flight_no, n.direction, n.route_code, n.est_ts, n.status, n.pax_booked, n.gate_conflict,
 CASE WHEN n.flight_no IS NULL THEN 'Free' WHEN n.gate_conflict THEN 'Conflict' WHEN n.status IN ('Boarding','Final Call','At Gate','Landed') THEN 'Occupied' ELSE 'Assigned' END AS gate_state
FROM DEMO.AIRLINE.GATES g
LEFT JOIN (SELECT * FROM DEMO.AIRLINE.V_FLIGHT_STATUS
           WHERE status NOT IN ('Arrived') AND NOT (direction='DEP' AND status='Airborne') AND NOT (direction='ARR' AND status='At Gate' AND now_ts > DATEADD(minute,60,est_ts))
           QUALIFY ROW_NUMBER() OVER (PARTITION BY gate_id ORDER BY est_ts)=1) n ON n.gate_id=g.gate_id;

-- Crew coverage by day and rank
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_CREW_STATUS AS
SELECT date_day, crew_rank, required, available, standby, sick,
 available - sick - required AS gap_before_standby, available - sick + standby - required AS gap_after_standby,
 CASE WHEN available - sick + standby < required THEN 'Shortage' WHEN available - sick < required THEN 'Needs standby' ELSE 'Covered' END AS coverage_status
FROM DEMO.AIRLINE.CREW_ROSTER;

-- Route performance last 28 days (route x cabin), with status bucket
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_ROUTE_PERFORMANCE AS
SELECT route_code, dest_city, region, aircraft_type, cabin_code,
 SUM(pax) pax, SUM(seats) seats, ROUND(SUM(pax)/NULLIF(SUM(seats),0),3) load_factor, SUM(spilled_pax) spilled_pax,
 ROUND(SUM(revenue_usd)) revenue_usd, ROUND(SUM(operating_profit_usd)) operating_profit_usd,
 ROUND(SUM(revenue_usd)/NULLIF(SUM(rpk),0)*100,2) yield_cents_per_rpk, ROUND(AVG(otp_pct),3) otp_pct,
 CASE WHEN SUM(pax)/NULLIF(SUM(seats),0) >= 0.93 THEN 'Capacity constrained' WHEN SUM(pax)/NULLIF(SUM(seats),0) < 0.65 THEN 'Underperforming' ELSE 'Healthy' END AS route_status
FROM DEMO.AIRLINE.V_FLIGHTS_ENRICHED WHERE date_day >= DATEADD(day,-28,CURRENT_DATE())
GROUP BY 1,2,3,4,5;


-- >>>>>>>>>>>>>>>>>>>> 05_streaming_procedure.sql <<<<<<<<<<<<<<<<<<<<
-- Falcon Airways demo — 05: live streaming procedure
-- Called by the app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N passenger-journey scans (booking, check-in, security, bag, boarding), occasionally pushes a delay
-- onto an upcoming departure, writes one sensor snapshot per DXB zone with alerts, and trims old live rows.

CREATE OR REPLACE PROCEDURE DEMO.AIRLINE.SP_STREAM_FALCON_EVENTS(N_EVENTS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates live passenger scans and DXB terminal sensor readings for the Falcon Airways ops app'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  INSERT INTO DEMO.AIRLINE.LIVE_SCANS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), f.flight_no, f.gate_id, g.scan_type, g.cabin_code,
         IFF(g.scan_type='BOOKING', UNIFORM(1,4,RANDOM()), 1),
         IFF(g.scan_type='BOOKING', ROUND(r.dist_km*c.fare_per_km*r.yield_factor*(0.8+UNIFORM(0,40,RANDOM())/100),2), 0)
  FROM (SELECT ARRAY_CONSTRUCT('BOOKING','BOOKING','CHECKIN','SECURITY','SECURITY','BAG','BAG','BOARDING','BOARDING','BOARDING')[UNIFORM(0,9,RANDOM())]::STRING scan_type,
               ARRAY_CONSTRUCT('Y','Y','Y','Y','Y','Y','Y','J','J','F')[UNIFORM(0,9,RANDOM())]::STRING cabin_code,
               UNIFORM(1,1000000,RANDOM()) pick
        FROM TABLE(GENERATOR(ROWCOUNT=>:N_EVENTS))) g
  JOIN (SELECT flight_no, gate_id, route_id, ROW_NUMBER() OVER (ORDER BY flight_no)-1 rn, COUNT(*) OVER () cnt
        FROM DEMO.AIRLINE.FLIGHT_SCHEDULE WHERE direction='DEP') f ON f.rn = MOD(g.pick, f.cnt)
  JOIN DEMO.AIRLINE.ROUTES r ON r.route_id=f.route_id
  JOIN DEMO.AIRLINE.CABINS c ON c.cabin_code=g.cabin_code;

  -- ~8% of ticks: knock-on delay (+5..20 min) on one departure in the next 3 hours
  UPDATE DEMO.AIRLINE.FLIGHT_SCHEDULE SET delay_min = delay_min + UNIFORM(5,20,RANDOM())
  WHERE flight_no = (SELECT flight_no FROM DEMO.AIRLINE.FLIGHT_SCHEDULE
                     WHERE direction='DEP' AND sched_ts BETWEEN :ts AND DATEADD(hour,3,:ts) ORDER BY RANDOM() LIMIT 1)
    AND UNIFORM(1,100,RANDOM()) <= 8;

  INSERT INTO DEMO.AIRLINE.LIVE_ZONE_SENSORS
  SELECT :ts, z.zone_id, occ, ROUND(100*occ/NULLIF(z.capacity,0),1), q, belt,
    CASE WHEN z.zone_type='security' AND q > 25 THEN 'Long security queue - open extra lanes'
         WHEN z.zone_type='baggage' AND belt > 95 THEN 'Baggage belt jam - dispatch BHS technician'
         WHEN z.zone_type='concourse' AND COALESCE(dl.n,0) >= 3 THEN 'Delay cascade - ' || dl.n || ' late departures'
         ELSE NULL END
  FROM (
    SELECT z.zone_id, z.zone_type, z.capacity,
      -- DXB banks: ~03:00, ~09:00, ~15:00, ~22:00 (Dubai time, UTC+4)
      ROUND(z.capacity * LEAST(1.05, (0.25 + EXP(-POWER(MOD(HOUR(:ts)+4,24)-3,2)/3)*0.6 + EXP(-POWER(MOD(HOUR(:ts)+4,24)-9,2)/4)*0.55
        + EXP(-POWER(MOD(HOUR(:ts)+4,24)-15,2)/4)*0.4 + EXP(-POWER(MOD(HOUR(:ts)+4,24)-22,2)/3)*0.6)
        * (0.75 + MOD(LENGTH(z.zone_name)*7,5)*0.06 + UNIFORM(0,20,RANDOM())/100))) occ,
      IFF(z.zone_type IN ('security','immigration','checkin'), ROUND(4 + UNIFORM(0,14,RANDOM()) + IFF(UNIFORM(1,100,RANDOM())<=5, UNIFORM(14,25,RANDOM()),0),1), NULL) q,
      IFF(z.zone_type IN ('baggage','reclaim'), ROUND(LEAST(100, 55 + UNIFORM(0,30,RANDOM()) + IFF(UNIFORM(1,100,RANDOM())<=4,20,0)),1), NULL) belt
    FROM DEMO.AIRLINE.TERMINAL_ZONES z WHERE z.capacity > 0 OR z.zone_type='baggage') z
  LEFT JOIN (SELECT g.zone_id, COUNT(*) n FROM DEMO.AIRLINE.FLIGHT_SCHEDULE f JOIN DEMO.AIRLINE.GATES g USING(gate_id)
             WHERE f.direction='DEP' AND f.delay_min >= 30 AND f.sched_ts BETWEEN DATEADD(hour,-1,:ts) AND DATEADD(hour,3,:ts)
             GROUP BY 1) dl ON dl.zone_id = z.zone_id;

  DELETE FROM DEMO.AIRLINE.LIVE_SCANS WHERE event_ts < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.AIRLINE.LIVE_ZONE_SENSORS WHERE event_ts < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_EVENTS;
END;
$$;

-- Manual test
CALL DEMO.AIRLINE.SP_STREAM_FALCON_EVENTS(30);


-- >>>>>>>>>>>>>>>>>>>> 06_forecasting_and_capacity_plan.sql <<<<<<<<<<<<<<<<<<<<
-- Falcon Airways demo — 06: demand forecasting & capacity plan (same SQL as airline/Machine Learning/falcon_forecasting.ipynb)
-- Multi-series SNOWFLAKE.ML.FORECAST per region x cabin on unconstrained demand, with weekend / event / Ramadan / promo / heat features.

USE SCHEMA DEMO.AIRLINE;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT f.region || ' | ' || f.cabin_code AS series, f.date_day::TIMESTAMP_NTZ AS ts, SUM(f.demand_pax)::FLOAT AS demand_pax,
  MAX(IFF(f.is_weekend,1,0)) AS is_weekend,
  MAX(IFF(f.event_name IN ('Eid al-Fitr','Eid al-Adha','UAE National Day','Winter Holidays'),1,0)) AS is_peak_holiday,
  MAX(IFF(f.event_name IN ('GITEX Global','Dubai Airshow'),1,0)) AS is_trade_event,
  MAX(IFF(f.event_name='Ramadan',1,0)) AS is_ramadan,
  MAX(IFF(f.mon IN (7,8),1,0)) AS is_summer,
  MAX(f.discount_pct) AS promo_discount, MAX(f.dxb_temp_c) AS temp_c
FROM V_FLIGHTS_ENRICHED f
GROUP BY 1,2;

-- Backtest: train until 60 days ago, score the held-out 60 days
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST FALCON_DEMAND_BT(
  INPUT_DATA => TABLE(FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'DEMAND_PAX');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(FALCON_DEMAND_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_peak_holiday, is_trade_event, is_ramadan, is_summer, promo_discount, temp_c
                        FROM FCST_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.demand_pax actual FROM f JOIN FCST_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT SPLIT_PART(series,' | ',1) region, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) AS mape_pct,
  ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) AS wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production model on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST FALCON_DEMAND_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'DEMAND_PAX',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features for the next 90 days
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend,
  IFF(c.event_name IN ('Eid al-Fitr','Eid al-Adha','UAE National Day','Winter Holidays'),1,0) is_peak_holiday,
  IFF(c.event_name IN ('GITEX Global','Dubai Airshow'),1,0) is_trade_event,
  IFF(c.event_name='Ramadan',1,0) is_ramadan, IFF(c.mon IN (7,8),1,0) is_summer,
  COALESCE(MAX(p.discount_pct),0) promo_discount, c.dxb_temp_c temp_c
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN FARE_PROMOTIONS p ON p.region = SPLIT_PART(sr.series,' | ',1) AND c.date_day BETWEEN p.start_date AND p.end_date
GROUP BY 1,2,3,4,5,6,7,9;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
SELECT series::STRING series, SPLIT_PART(series::STRING,' | ',1) region, SPLIT_PART(series::STRING,' | ',2) cabin_code, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),1) forecast_pax, ROUND(GREATEST(lower_bound,0),1) lower_bound, ROUND(upper_bound,1) upper_bound
FROM TABLE(FALCON_DEMAND_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(FALCON_DEMAND_MODEL!EXPLAIN_FEATURE_IMPORTANCE()) WHERE score <> 'NaN'::FLOAT;

-- Forecast-driven capacity plan per route x cabin for the next 30 days
CREATE OR REPLACE TABLE CAPACITY_PLAN AS
WITH mix AS (
  SELECT route_id, route_code, dest_city, region, aircraft_type, cabin_code, SUM(demand_pax) d, AVG(seats) seats_per_day,
    RATIO_TO_REPORT(SUM(demand_pax)) OVER (PARTITION BY region, cabin_code) share
  FROM V_FLIGHTS_ENRICHED WHERE date_day >= DATEADD(day,-56,CURRENT_DATE()) GROUP BY 1,2,3,4,5,6),
fc AS (SELECT region, cabin_code, AVG(IFF(forecast_date <= DATEADD(day,30,CURRENT_DATE()), forecast_pax, NULL)) daily_fc_30d,
        MAX(forecast_pax) peak_daily_fc FROM FORECAST_RESULTS GROUP BY 1,2),
r AS (
  SELECT m.*, ROUND(m.share*fc.daily_fc_30d,1) forecast_daily_demand, ROUND(m.share*fc.peak_daily_fc,1) forecast_peak_demand,
    ROUND(m.share*fc.daily_fc_30d/NULLIF(m.seats_per_day,0),3) forecast_load_factor
  FROM mix m JOIN fc ON fc.region=m.region AND fc.cabin_code=m.cabin_code)
SELECT route_id, route_code, dest_city, region, aircraft_type, cabin_code, ROUND(seats_per_day) seats_per_day,
  forecast_daily_demand, forecast_peak_demand, forecast_load_factor,
  GREATEST(0, ROUND((forecast_daily_demand - seats_per_day)*30)) spill_pax_30d,
  CASE WHEN forecast_load_factor >= 1.05 THEN IFF(aircraft_type IN ('A380'),'ADD FREQUENCY','UPGAUGE AIRCRAFT')
       WHEN forecast_load_factor >= 0.95 THEN 'RAISE FARES / PROTECT INVENTORY'
       WHEN forecast_load_factor < 0.65 THEN 'DOWNGAUGE / RUN PROMO' ELSE 'KEEP' END recommended_action,
  CASE WHEN forecast_load_factor >= 1.05 OR forecast_load_factor < 0.60 THEN 'URGENT' WHEN forecast_load_factor >= 0.95 OR forecast_load_factor < 0.65 THEN 'SOON' ELSE 'OK' END priority
FROM r;

SELECT priority, recommended_action, COUNT(*) route_cabins, SUM(spill_pax_30d) spill_pax FROM CAPACITY_PLAN GROUP BY 1,2 ORDER BY 1 DESC;


-- >>>>>>>>>>>>>>>>>>>> 07_semantic_view_and_agent.sql <<<<<<<<<<<<<<<<<<<<
-- Falcon Airways demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 06_forecasting_and_capacity_plan.sql (FORECAST_RESULTS, CAPACITY_PLAN).

CREATE OR REPLACE SEMANTIC VIEW DEMO.AIRLINE.FALCON_SV
TABLES (
  flights AS DEMO.AIRLINE.DAILY_FLIGHTS PRIMARY KEY (date_day, route_id, cabin_code) COMMENT='Daily network performance by route and cabin: seats, passengers, demand, revenue, fuel, delays',
  routes AS DEMO.AIRLINE.ROUTES PRIMARY KEY (route_id) COMMENT='Routes from the DXB hub: destination, region, distance, aircraft type, daily frequency',
  cabins AS DEMO.AIRLINE.CABINS PRIMARY KEY (cabin_code) COMMENT='Cabin classes: F First, J Business, Y Economy',
  cal AS DEMO.AIRLINE.CALENDAR PRIMARY KEY (date_day) COMMENT='Calendar with Dubai/UAE events, Islamic holidays and DXB temperature',
  today_flights AS DEMO.AIRLINE.V_FLIGHT_STATUS PRIMARY KEY (flight_no) COMMENT='Today''s DXB departures and arrivals with live status, gate, delay and gate conflicts',
  crew AS DEMO.AIRLINE.V_CREW_STATUS PRIMARY KEY (date_day, crew_rank) COMMENT='Crew availability vs requirement by day and rank (last 60 / next 14 days)',
  capacity AS DEMO.AIRLINE.CAPACITY_PLAN PRIMARY KEY (route_id, cabin_code) COMMENT='Forecast-driven capacity recommendations per route and cabin for the next 30 days',
  forecast AS DEMO.AIRLINE.FORECAST_RESULTS PRIMARY KEY (region, cabin_code, forecast_date) COMMENT='90-day ML passenger demand forecast by region and cabin'
)
RELATIONSHIPS (
  flights_route AS flights(route_id) REFERENCES routes,
  flights_cabin AS flights(cabin_code) REFERENCES cabins,
  flights_cal AS flights(date_day) REFERENCES cal,
  capacity_route AS capacity(route_id) REFERENCES routes,
  today_route AS today_flights(route_id) REFERENCES routes
)
FACTS (
  flights.seats AS seats, flights.pax AS pax, flights.demand_pax AS demand_pax, flights.spilled AS GREATEST(0, demand_pax - pax),
  flights.revenue_usd AS revenue_usd, flights.fuel_cost_usd AS fuel_cost_usd,
  flights.operating_cost_usd AS fuel_cost_usd / 0.32, flights.operating_profit_usd AS revenue_usd - fuel_cost_usd / 0.32,
  flights.avg_delay_min AS avg_delay_min, flights.otp_pct AS otp_pct, flights.flight_count AS flights,
  routes.dist_km AS dist_km,
  today_flights.delay_min AS delay_min, today_flights.pax_booked AS pax_booked, today_flights.today_seats AS seats, today_flights.bags AS bags,
  crew.required AS required, crew.available AS available, crew.standby AS standby, crew.sick AS sick, crew.gap_after_standby AS gap_after_standby,
  capacity.seats_per_day AS seats_per_day, capacity.forecast_daily_demand AS forecast_daily_demand, capacity.forecast_load_factor AS forecast_load_factor,
  capacity.spill_pax_30d AS spill_pax_30d,
  forecast.forecast_pax AS forecast_pax, forecast.lower_bound AS lower_bound, forecast.upper_bound AS upper_bound
)
DIMENSIONS (
  flights.flight_date AS date_day WITH SYNONYMS=('date','day','travel date') COMMENT='Flight date',
  flights.flight_month AS DATE_TRUNC('month', date_day) COMMENT='Flight month',
  flights.flight_week AS DATE_TRUNC('week', date_day) COMMENT='Flight week',
  flights.on_promo AS on_promo COMMENT='Whether a fare promotion was running for the route region that day',
  routes.route_code AS route_code WITH SYNONYMS=('route','sector','city pair') COMMENT='e.g. DXB-LHR',
  routes.dest_iata AS dest_iata WITH SYNONYMS=('destination code','airport code'),
  routes.dest_city AS dest_city WITH SYNONYMS=('destination','city'),
  routes.region AS region WITH SYNONYMS=('market','area') COMMENT='Europe, Americas, South Asia, Asia Pacific, Middle East, Africa',
  routes.aircraft_type AS aircraft_type WITH SYNONYMS=('aircraft','equipment','fleet type') COMMENT='A380, B77W, B789, A359, B38M',
  cabins.cabin_code AS cabin_code COMMENT='F, J, Y', cabins.cabin_name AS cabin_name WITH SYNONYMS=('class','cabin') COMMENT='First, Business, Economy',
  cal.event_name AS event_name WITH SYNONYMS=('holiday','event') COMMENT='Ramadan, Eid al-Fitr, Eid al-Adha, UAE National Day, Winter Holidays, Dubai Airshow, GITEX Global, Dubai Shopping Festival, Summer Holidays',
  cal.is_weekend AS is_weekend,
  today_flights.flight_no AS flight_no WITH SYNONYMS=('flight','flight number'),
  today_flights.direction AS direction COMMENT='DEP (departure from DXB) or ARR (arrival into DXB)',
  today_flights.gate_id AS gate_id WITH SYNONYMS=('gate','stand'),
  today_flights.status AS status COMMENT='Scheduled, Delayed, Boarding, Final Call, Airborne, Landed, At Gate, Arrived',
  today_flights.gate_conflict AS gate_conflict COMMENT='True when another flight uses the same gate within 50 minutes',
  today_flights.sched_ts AS sched_ts COMMENT='Scheduled time', today_flights.est_ts AS est_ts COMMENT='Estimated time including delay',
  today_flights.today_route AS route_code, today_flights.today_aircraft AS aircraft_type,
  crew.roster_date AS date_day, crew.crew_rank AS crew_rank COMMENT='Captain, First Officer, Cabin Crew',
  crew.coverage_status AS coverage_status COMMENT='Covered, Needs standby, Shortage',
  capacity.recommended_action AS recommended_action COMMENT='ADD FREQUENCY, UPGAUGE AIRCRAFT, RAISE FARES / PROTECT INVENTORY, DOWNGAUGE / RUN PROMO, KEEP',
  capacity.priority AS priority COMMENT='URGENT, SOON, OK', capacity.cap_cabin AS cabin_code, capacity.cap_route AS route_code,
  forecast.forecast_date AS forecast_date, forecast.forecast_region AS region, forecast.forecast_cabin AS cabin_code
)
METRICS (
  flights.total_revenue AS SUM(flights.revenue_usd) WITH SYNONYMS=('revenue','sales','passenger revenue') COMMENT='Passenger revenue in USD',
  flights.total_pax AS SUM(flights.pax) WITH SYNONYMS=('passengers','pax','traffic'),
  flights.total_seats AS SUM(flights.seats) WITH SYNONYMS=('capacity','seats'),
  flights.load_factor AS DIV0(SUM(flights.pax), SUM(flights.seats)) WITH SYNONYMS=('LF','seat factor','occupancy') COMMENT='Passengers / seats',
  flights.total_demand AS SUM(flights.demand_pax) COMMENT='Unconstrained demand incl. spilled passengers',
  flights.total_spill AS SUM(flights.spilled) WITH SYNONYMS=('spill','turned away','denied demand'),
  flights.avg_fare AS DIV0(SUM(flights.revenue_usd), SUM(flights.pax)) WITH SYNONYMS=('average fare','revenue per passenger'),
  flights.total_fuel_cost AS SUM(flights.fuel_cost_usd),
  flights.total_operating_profit AS SUM(flights.operating_profit_usd) WITH SYNONYMS=('profit','margin'),
  flights.operating_margin_pct AS DIV0(SUM(flights.operating_profit_usd), SUM(flights.revenue_usd)),
  flights.on_time_performance AS AVG(flights.otp_pct) WITH SYNONYMS=('OTP','punctuality','on-time'),
  flights.avg_delay AS AVG(flights.avg_delay_min) WITH SYNONYMS=('delay minutes'),
  today_flights.flights_today AS COUNT(today_flights.flight_no),
  today_flights.delayed_flights AS COUNT_IF(today_flights.delay_min >= 15) WITH SYNONYMS=('delays today'),
  today_flights.gate_conflicts AS COUNT_IF(today_flights.gate_conflict),
  today_flights.booked_pax_today AS SUM(today_flights.pax_booked),
  crew.crew_required AS SUM(crew.required), crew.crew_available AS SUM(crew.available), crew.crew_gap AS SUM(crew.gap_after_standby) COMMENT='Negative = shortage after standby',
  capacity.total_spill_30d AS SUM(capacity.spill_pax_30d) COMMENT='Forecast spilled passengers next 30 days',
  capacity.avg_forecast_load_factor AS AVG(capacity.forecast_load_factor),
  forecast.total_forecast_pax AS SUM(forecast.forecast_pax) WITH SYNONYMS=('predicted demand','forecast')
)
COMMENT='Falcon Airways network, DXB hub operations, crew, ML demand forecast and capacity plan';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.AIRLINE.FALCON_SV DIMENSIONS routes.region METRICS flights.total_revenue, flights.load_factor) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.AIRLINE.FALCON_AGENT
COMMENT='Falcon Airways CoWork: network, revenue, DXB hub ops, crew, forecast and capacity plan'
PROFILE='{"display_name":"Falcon Airways CoWork","color":"red"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are CoWork, Falcon Airways' operations and network copilot for the DXB hub control centre, network planners and revenue managers. Lead with the direct answer and the key number, then 2-3 concise insights and a recommended action. Currency is USD with K/M suffixes; load factor and OTP as percentages. Use charts for trends and comparisons."
  orchestration: "Use the falcon_analytics tool for all questions about passengers, revenue, load factor, spill, fares, fuel, profit, OTP and delays by route, region, cabin, aircraft or event; today's flights, gates, gate conflicts and delays at DXB; crew coverage; the 90-day demand forecast; and the capacity plan. Default time range for network performance is the last 30 days unless specified. For 'what should we do' questions use the capacity plan priority URGENT first."
  sample_questions:
    - question: "Which routes had the highest load factor and spill in the last 30 days?"
    - question: "How did Eid al-Fitr affect South Asia demand compared to a normal week?"
    - question: "Which departures today have gate conflicts or delays over 30 minutes?"
    - question: "Show forecast Business class demand by region for the next 30 days"
    - question: "Which URGENT routes need an upgauge or extra frequency?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: falcon_analytics
      description: "Falcon Airways daily route x cabin performance (pax, seats, demand, revenue, fuel, OTP), routes and aircraft, Dubai event calendar, today's DXB flight board with gates and status, crew coverage, 90-day ML demand forecast and the capacity plan."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  falcon_analytics:
    semantic_view: DEMO.AIRLINE.FALCON_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.AIRLINE.FALCON_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which 5 routes had the highest load factor in the last 30 days?"}]}]}') AS resp;
