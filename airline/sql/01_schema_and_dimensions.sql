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
