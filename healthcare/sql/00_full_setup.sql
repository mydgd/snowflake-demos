-- =====================================================================
-- healthcare demo - FULL SETUP (all numbered scripts in one file)
-- Run top-to-bottom in a new account as SYSADMIN.
-- =====================================================================
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE DATABASE IF NOT EXISTS DEMO;


-- >>>>>>>>>>>>>>>>>>>> 01_schema_and_dimensions.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Health hospital-network demo — 01: schema and dimension tables (synthetic data, no PHI)
-- Run as SYSADMIN on ADAPTIVE_WH.

CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
CREATE SCHEMA IF NOT EXISTS DEMO.HEALTHCARE;

-- 8 hospitals across Turkish regions, 3 tiers
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.HOSPITALS AS
WITH c AS (SELECT * FROM VALUES
 (1,'Istanbul Avrupa','Marmara',41.0370,28.9850,'Tertiary'),(2,'Istanbul Anadolu','Marmara',40.9900,29.1200,'Tertiary'),
 (3,'Ankara','Central Anatolia',39.9334,32.8597,'Tertiary'),(4,'Izmir','Aegean',38.4237,27.1428,'Regional'),
 (5,'Bursa','Marmara',40.1885,29.0610,'Regional'),(6,'Antalya','Mediterranean',36.8969,30.7133,'Regional'),
 (7,'Adana','Mediterranean',37.0000,35.3213,'Community'),(8,'Trabzon','Black Sea',41.0027,39.7168,'Community')
 AS t(hospital_id,city,region,lat,lon,tier))
SELECT hospital_id, 'Snow Health '||city AS hospital_name, city, region, lat, lon, tier,
 CASE tier WHEN 'Tertiary' THEN 1.6 WHEN 'Regional' THEN 1.0 ELSE 0.6 END AS size_factor
FROM c;

-- 12 departments with clinical/financial parameters
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.DEPARTMENTS AS
SELECT * FROM VALUES
 (1,'Emergency','Acute',     38,0.4, 9000, 0.35,FALSE,1.6),
 (2,'ICU','Critical',         3,6.5,95000, 0.30,FALSE,1.3),
 (3,'Internal Medicine','Medical',9,5.0,32000,0.45,FALSE,1.4),
 (4,'Pulmonology','Medical',  4,6.0,38000, 0.40,FALSE,2.2),
 (5,'Cardiology','Medical',   5,4.5,62000, 0.38,FALSE,1.2),
 (6,'Neurology','Medical',    3,5.5,48000, 0.40,FALSE,1.0),
 (7,'Oncology','Medical',     3,6.0,85000, 0.32,TRUE, 1.0),
 (8,'General Surgery','Surgical',6,3.5,55000,0.42,TRUE,1.0),
 (9,'Orthopedics','Surgical', 5,3.0,58000, 0.44,TRUE, 1.0),
 (10,'Pediatrics','Medical',  6,3.0,26000, 0.45,FALSE,1.9),
 (11,'Maternity','Women',     5,2.5,30000, 0.40,FALSE,1.0),
 (12,'Geriatrics','Medical',  3,7.0,34000, 0.42,FALSE,1.7)
AS t(dept_id,dept_name,service_line,base_admissions,avg_los_days,revenue_per_case_try,margin,is_elective,flu_sensitivity);

-- Bed and staffing capacity per hospital x department
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.HOSPITAL_DEPARTMENTS AS
SELECT h.hospital_id, d.dept_id,
 GREATEST(4, ROUND(d.base_admissions*d.avg_los_days*h.size_factor*IFF(d.dept_id=1,0.85,1.5)*(0.9+UNIFORM(0,20,RANDOM())/100))) AS bed_capacity,
 ROUND(GREATEST(4, d.base_admissions*d.avg_los_days*h.size_factor*IFF(d.dept_id=1,0.85,1.5))/IFF(d.dept_id=2,1.5,4)) AS nurses_per_shift
FROM DEMO.HEALTHCARE.HOSPITALS h CROSS JOIN DEMO.HEALTHCARE.DEPARTMENTS d;

-- Calendar with Turkish holidays, flu-season index and temperature (2024-01-01 .. today + 90)
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.CALENDAR AS
SELECT d AS date_day, YEAR(d) yr, MONTH(d) mon, DAYOFWEEKISO(d) dow, WEEKOFYEAR(d) wk, DAYOFWEEKISO(d)>=6 AS is_weekend,
 CASE WHEN MONTH(d)=1 AND DAY(d)=1 THEN 'New Year'
      WHEN MONTH(d)=4 AND DAY(d)=23 THEN 'National Sovereignty Day'
      WHEN MONTH(d)=5 AND DAY(d)=19 THEN 'Youth Day'
      WHEN MONTH(d)=8 AND DAY(d)=30 THEN 'Victory Day'
      WHEN MONTH(d)=10 AND DAY(d)=29 THEN 'Republic Day'
      WHEN d BETWEEN '2024-04-10' AND '2024-04-12' OR d BETWEEN '2025-03-30' AND '2025-04-01' OR d BETWEEN '2026-03-20' AND '2026-03-22' THEN 'Ramadan Feast'
      WHEN d BETWEEN '2024-06-16' AND '2024-06-19' OR d BETWEEN '2025-06-06' AND '2025-06-09' OR d BETWEEN '2026-05-27' AND '2026-05-30' THEN 'Sacrifice Feast'
      ELSE NULL END AS holiday,
 ROUND(GREATEST(0, COS((DAYOFYEAR(d)-25)/365*2*PI()))*IFF(YEAR(d)=2025,1.25,1),3) AS flu_index,
 ROUND(16+11*SIN((DAYOFYEAR(d)-110)/365*2*PI())+UNIFORM(-3,3,RANDOM()),1) AS avg_temp_c
FROM (SELECT DATEADD(day,SEQ4(),'2024-01-01')::DATE d FROM TABLE(GENERATOR(ROWCOUNT=>1300)))
WHERE d<=DATEADD(day,90,CURRENT_DATE());

-- Elective / screening campaigns (one every ~21 days, 10 days long)
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.CAMPAIGNS AS
SELECT campaign_id, campaign_name, dept_name, start_date, DATEADD(day,9,start_date) end_date, uplift_pct FROM (
 SELECT SEQ4()+1 campaign_id,
  ARRAY_CONSTRUCT('Check-up Week','Heart Health Month','Joint Care Drive','Cancer Screening','Surgery Backlog Sprint')[MOD(SEQ4(),5)]::STRING campaign_name,
  ARRAY_CONSTRUCT('Internal Medicine','Cardiology','Orthopedics','Oncology','General Surgery')[MOD(SEQ4(),5)]::STRING dept_name,
  DATEADD(day,SEQ4()*21,'2024-01-08')::DATE start_date, ROUND(UNIFORM(15,35,RANDOM())/100,2) uplift_pct
 FROM TABLE(GENERATOR(ROWCOUNT=>60)));

-- Critical medical supplies
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.SUPPLIES AS
SELECT * FROM VALUES
 (1,'Oxygen Cylinder','Respiratory',  'Linde TR',     2, 850.00,'ICU'),
 (2,'Ventilator Circuit','Respiratory','Medline',     7, 420.00,'ICU'),
 (3,'Flu Antiviral (5-day)','Pharmacy','Abdi Ibrahim',3, 310.00,'Pulmonology'),
 (4,'IV Fluid 1L','Pharmacy',         'Polifarma',    3,  45.00,'Emergency'),
 (5,'Broad-spectrum Antibiotic','Pharmacy','Deva',    5, 260.00,'Internal Medicine'),
 (6,'Surgical Gown','PPE',            'Medline',      6,  38.00,'General Surgery'),
 (7,'N95 Respirator','PPE',           '3M',           5,  22.00,'Emergency'),
 (8,'Nitrile Gloves (box)','PPE',     'Ansell',       4,  95.00,'Emergency'),
 (9,'Blood Unit O-','Blood',          'Kizilay',      1,1800.00,'General Surgery'),
 (10,'Orthopedic Implant Kit','Surgical','Stryker',  14,24000.00,'Orthopedics'),
 (11,'Cardiac Stent','Surgical',      'Medtronic',   10,18500.00,'Cardiology'),
 (12,'Chemotherapy Dose','Pharmacy',  'Roche',        7,6200.00,'Oncology'),
 (13,'Neonatal Formula','Maternity',  'Nutricia',     4,  65.00,'Maternity'),
 (14,'Pediatric Nebulizer Kit','Respiratory','Philips',6,140.00,'Pediatrics'),
 (15,'Insulin Pen','Pharmacy',        'Novo Nordisk', 4, 210.00,'Geriatrics'),
 (16,'Contrast Agent','Imaging',      'Bayer',        8, 950.00,'Neurology')
AS t(supply_id,supply_name,supply_category,supplier,lead_time_days,unit_cost_try,primary_dept);


-- >>>>>>>>>>>>>>>>>>>> 02_daily_activity.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Health hospital-network demo — 02: daily activity fact (hospital x department x day, 2024-01-01 .. yesterday)
-- Admissions = base x hospital size x trend x weekday (elective dip at weekends) x flu season x holidays x heat x campaign uplift x noise.
-- Occupied beds use a length-of-stay convolution approximation (admissions x avg LOS, smoothed).

CREATE OR REPLACE TABLE DEMO.HEALTHCARE.DAILY_ACTIVITY AS
WITH base AS (
 SELECT h.hospital_id, h.size_factor, d.dept_id, d.dept_name, d.base_admissions, d.avg_los_days, d.revenue_per_case_try, d.margin,
  d.is_elective, d.flu_sensitivity, hd.bed_capacity, (0.85 + MOD(h.hospital_id*5+d.dept_id*3,7)/20) AS mix
 FROM DEMO.HEALTHCARE.HOSPITALS h CROSS JOIN DEMO.HEALTHCARE.DEPARTMENTS d
 JOIN DEMO.HEALTHCARE.HOSPITAL_DEPARTMENTS hd ON hd.hospital_id=h.hospital_id AND hd.dept_id=d.dept_id),
d AS (
 SELECT b.*, c.date_day, c.dow, c.holiday, c.flu_index, c.avg_temp_c, cp.uplift_pct,
  b.base_admissions * b.size_factor * b.mix
  * (1 + 0.08*DATEDIFF(day,'2024-01-01',c.date_day)/365)
  * CASE WHEN b.is_elective THEN IFF(c.dow>=6,0.35,1.12) WHEN b.dept_id=1 THEN IFF(c.dow=1,1.15,IFF(c.dow>=6,1.08,0.97)) ELSE IFF(c.dow>=6,0.85,1.04) END
  * (1 + (b.flu_sensitivity-1)*c.flu_index*0.9)
  * CASE WHEN c.holiday IS NULL THEN 1 WHEN b.is_elective THEN 0.3 WHEN b.dept_id=1 THEN 1.25 ELSE 0.8 END
  * IFF(b.dept_id IN (1,12,5) AND c.avg_temp_c>28, 1+(c.avg_temp_c-28)/20, 1)
  * IFF(cp.uplift_pct IS NOT NULL, 1+cp.uplift_pct, 1) AS lam
 FROM base b
 JOIN DEMO.HEALTHCARE.CALENDAR c ON c.date_day BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())
 LEFT JOIN DEMO.HEALTHCARE.CAMPAIGNS cp ON cp.dept_name=b.dept_name AND c.date_day BETWEEN cp.start_date AND cp.end_date),
a AS (
 SELECT d.*, GREATEST(0, ROUND(lam*(0.75+UNIFORM(0,50,RANDOM())/100))) AS admissions FROM d)
SELECT date_day, hospital_id, dept_id, admissions,
 IFF(dept_id=1, admissions, ROUND(admissions*0.35)) AS ed_arrivals_attributed,
 ROUND(AVG(admissions) OVER (PARTITION BY hospital_id, dept_id ORDER BY date_day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW)*(0.95+UNIFORM(0,10,RANDOM())/100)) AS discharges,
 LEAST(ROUND(bed_capacity*1.12), ROUND(AVG(admissions) OVER (PARTITION BY hospital_id, dept_id ORDER BY date_day ROWS BETWEEN 13 PRECEDING AND CURRENT ROW)*avg_los_days*IFF(dept_id=1,0.6,1))) AS occupied_beds,
 bed_capacity,
 ROUND(admissions*revenue_per_case_try*(0.9+UNIFORM(0,20,RANDOM())/100),2) AS revenue_try,
 ROUND(admissions*revenue_per_case_try*(1-margin),2) AS cost_try,
 ROUND(IFF(dept_id=1, 45 + 140*GREATEST(0, LEAST(1.2, admissions/NULLIF(base_admissions*size_factor*mix,0)) - 0.8) + UNIFORM(0,25,RANDOM()), NULL)) AS ed_avg_wait_min,
 uplift_pct IS NOT NULL AS in_campaign
FROM a;

SELECT COUNT(*), SUM(admissions), SUM(revenue_try), MIN(date_day), MAX(date_day),
 ROUND(AVG(occupied_beds/NULLIF(bed_capacity,0)),3) avg_occ FROM DEMO.HEALTHCARE.DAILY_ACTIVITY;


-- >>>>>>>>>>>>>>>>>>>> 03_capacity_supplies_twin.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Health hospital-network demo — 03: bed state, supply inventory, history, hourly ED, digital-twin layout, live + action tables

-- Current bed / staffing position per hospital x department (seeded from the last 3 days, with deliberate hot spots)
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.BED_STATE AS
WITH last3 AS (SELECT hospital_id, dept_id, AVG(occupied_beds) occ, AVG(admissions) adm, AVG(discharges) dis, MAX(bed_capacity) cap
 FROM DEMO.HEALTHCARE.DAILY_ACTIVITY WHERE date_day >= DATEADD(day,-3,CURRENT_DATE()) GROUP BY 1,2)
SELECT l.hospital_id, l.dept_id, l.cap AS bed_capacity,
 LEAST(l.cap, ROUND(l.occ * CASE WHEN UNIFORM(1,100,RANDOM())<=12 THEN 1.1 WHEN UNIFORM(1,100,RANDOM())<=15 THEN 0.62 ELSE 0.84 END)) AS occupied_beds,
 0 AS overflow_beds_open,
 hd.nurses_per_shift AS nurses_required,
 GREATEST(1, hd.nurses_per_shift - IFF(UNIFORM(1,100,RANDOM())<=20, UNIFORM(1,3,RANDOM()), 0)) AS nurses_on_shift,
 ROUND(l.adm,1) AS avg_daily_admissions, ROUND(l.dis,1) AS expected_discharges_today,
 CURRENT_TIMESTAMP()::TIMESTAMP_NTZ AS last_updated
FROM last3 l JOIN DEMO.HEALTHCARE.HOSPITAL_DEPARTMENTS hd USING(hospital_id, dept_id);

-- Supply inventory per hospital x supply (mix of out, critical, reorder, healthy, overstock)
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.SUPPLY_INVENTORY AS
WITH use AS (SELECT a.hospital_id, s.supply_id, SUM(a.admissions)/28 * CASE s.supply_category WHEN 'PPE' THEN 6 WHEN 'Pharmacy' THEN 1.5 WHEN 'Respiratory' THEN 0.8 WHEN 'Blood' THEN 0.4 ELSE 0.25 END AS avg_daily
 FROM DEMO.HEALTHCARE.DAILY_ACTIVITY a JOIN DEMO.HEALTHCARE.DEPARTMENTS d USING(dept_id)
 JOIN DEMO.HEALTHCARE.SUPPLIES s ON s.primary_dept=d.dept_name
 WHERE a.date_day >= DATEADD(day,-28,CURRENT_DATE()) GROUP BY 1,2,s.supply_category)
SELECT u.hospital_id, u.supply_id, ROUND(u.avg_daily,1) avg_daily_use,
 ROUND(u.avg_daily*0.5*SQRT(s.lead_time_days)+u.avg_daily) safety_stock,
 ROUND(u.avg_daily*s.lead_time_days + u.avg_daily*0.5*SQRT(s.lead_time_days)+u.avg_daily) reorder_point,
 GREATEST(0, ROUND(u.avg_daily * CASE WHEN UNIFORM(1,100,RANDOM())<=6 THEN 0 WHEN UNIFORM(1,100,RANDOM())<=16 THEN UNIFORM(1,2,RANDOM())
   WHEN UNIFORM(1,100,RANDOM())<=12 THEN UNIFORM(45,80,RANDOM()) ELSE UNIFORM(10,30,RANDOM()) END)) on_hand_units,
 IFF(UNIFORM(1,100,RANDOM())<=30, ROUND(u.avg_daily*UNIFORM(7,14,RANDOM())),0) on_order_units,
 CURRENT_TIMESTAMP()::TIMESTAMP_NTZ last_updated
FROM use u JOIN DEMO.HEALTHCARE.SUPPLIES s USING(supply_id);

-- 180-day supply value / shortage history by hospital x supply category
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.SUPPLY_HISTORY AS
SELECT c.date_day, i.hospital_id, s.supply_category,
 SUM(i.avg_daily_use*(18+UNIFORM(-6,6,RANDOM())+5*SIN(DATEDIFF(day,'2024-01-01',c.date_day)/14) - 6*c.flu_index)*s.unit_cost_try) inventory_value_try,
 SUM(IFF(UNIFORM(1,100,RANDOM())<=4+ROUND(6*c.flu_index),1,0)) shortage_items
FROM DEMO.HEALTHCARE.SUPPLY_INVENTORY i JOIN DEMO.HEALTHCARE.SUPPLIES s USING(supply_id)
JOIN DEMO.HEALTHCARE.CALENDAR c ON c.date_day BETWEEN DATEADD(day,-180,CURRENT_DATE()) AND DATEADD(day,-1,CURRENT_DATE())
GROUP BY 1,2,3;

-- Hourly ED arrivals and waits per hospital, last 365 days (late-morning and evening peaks)
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.ED_HOURLY AS
WITH e AS (SELECT date_day, hospital_id, admissions FROM DEMO.HEALTHCARE.DAILY_ACTIVITY WHERE dept_id=1
 AND date_day BETWEEN DATEADD(day,-365,CURRENT_DATE()) AND DATEADD(day,-1,CURRENT_DATE()))
SELECT e.date_day, e.hospital_id, h.hr,
 ROUND(e.admissions*2.6 * (0.25 + EXP(-POWER(h.hr-11,2)/12)*0.9 + EXP(-POWER(h.hr-19,2)/8)*0.8)/13.5 * (0.85+UNIFORM(0,30,RANDOM())/100)) arrivals,
 ROUND(30 + 120*(0.25 + EXP(-POWER(h.hr-11,2)/12)*0.9 + EXP(-POWER(h.hr-19,2)/8)*0.8)/1.6 * (0.8+UNIFORM(0,40,RANDOM())/100)) avg_wait_min,
 ROUND(0.08+UNIFORM(0,8,RANDOM())/100,3) left_without_seen_rate
FROM e CROSS JOIN (SELECT SEQ4() hr FROM TABLE(GENERATOR(ROWCOUNT=>24))) h;

-- Digital-twin hospital floor: 14 zones per hospital (SVG 810 x 560)
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.HOSPITAL_ZONES AS
SELECT h.hospital_id, z.* FROM DEMO.HEALTHCARE.HOSPITALS h CROSS JOIN (SELECT * FROM VALUES
 ('Z01','ED Triage',1,'triage',40,60,170,110),('Z02','ED Treatment Bays',1,'ed',220,60,200,110),('Z03','Imaging & Neurology',6,'ward',430,60,150,110),
 ('Z04','Intensive Care Unit',2,'critical',600,60,170,180),('Z05','Ward A · Internal & Pulmonary',3,'ward',40,190,180,150),
 ('Z06','Ward B · Cardiology',5,'ward',230,190,170,150),('Z07','Ward C · Geriatrics',12,'ward',410,190,170,150),
 ('Z08','Operating Theatres',8,'or',600,260,170,130),('Z09','Pediatrics',10,'ward',40,360,170,120),('Z10','Maternity',11,'ward',220,360,170,120),
 ('Z11','Oncology & Ortho',7,'ward',400,360,180,120),('Z12','Pharmacy & Supply',NULL,'pharmacy',600,410,170,70),
 ('Z13','Discharge Lounge',NULL,'discharge',40,500,540,40),('Z14','Ambulance Bay',NULL,'entrance',600,500,170,40)
 AS t(zone_id,zone_name,dept_id,zone_type,x,y,w,h)) z;

-- Live tables fed by SP_STREAM_HC_EVENTS while the app is open
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.LIVE_PATIENT_EVENTS (event_id STRING, event_ts TIMESTAMP_NTZ, hospital_id INT, dept_id INT,
 event_type STRING, acuity_level INT, arrival_mode STRING, est_revenue_try NUMBER(12,2));
CREATE OR REPLACE TABLE DEMO.HEALTHCARE.LIVE_ZONE_SENSORS (event_ts TIMESTAMP_NTZ, hospital_id INT, zone_id STRING,
 occupancy_pct FLOAT, patients INT, waiting INT, wait_min INT, supply_fill_pct FLOAT, alert STRING);

-- Actions raised from the app (open overflow beds, staff call-in, supply order)
CREATE TABLE IF NOT EXISTS DEMO.HEALTHCARE.HC_ACTIONS (
  action_id STRING DEFAULT UUID_STRING(),
  created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  hospital_id INT, dept_id INT, supply_id INT, action_type STRING, quantity INT, est_cost_try NUMBER(14,2),
  status STRING DEFAULT 'SUBMITTED', source STRING DEFAULT 'Care Control Tower');


-- >>>>>>>>>>>>>>>>>>>> 04_analytic_views.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Health hospital-network demo — 04: analytic views used by the app, the agent and the notebook

CREATE OR REPLACE VIEW DEMO.HEALTHCARE.V_ACTIVITY_ENRICHED AS
SELECT a.date_day, a.hospital_id, h.hospital_name, h.city, h.region, h.tier, a.dept_id, d.dept_name, d.service_line, d.is_elective,
 a.admissions, a.discharges, a.occupied_beds, a.bed_capacity, ROUND(DIV0(a.occupied_beds,a.bed_capacity),3) occupancy_rate,
 a.revenue_try, a.cost_try, a.revenue_try-a.cost_try margin_try, a.ed_avg_wait_min, a.in_campaign,
 c.holiday, c.is_weekend, c.flu_index, c.avg_temp_c
FROM DEMO.HEALTHCARE.DAILY_ACTIVITY a JOIN DEMO.HEALTHCARE.HOSPITALS h USING(hospital_id) JOIN DEMO.HEALTHCARE.DEPARTMENTS d USING(dept_id)
JOIN DEMO.HEALTHCARE.CALENDAR c ON c.date_day=a.date_day;

CREATE OR REPLACE VIEW DEMO.HEALTHCARE.V_BED_STATUS AS
SELECT b.hospital_id, h.hospital_name, h.city, h.region, b.dept_id, d.dept_name, d.service_line,
 b.bed_capacity, b.overflow_beds_open, b.occupied_beds, b.bed_capacity+b.overflow_beds_open-b.occupied_beds available_beds,
 ROUND(DIV0(b.occupied_beds, b.bed_capacity+b.overflow_beds_open),3) occupancy_rate,
 b.nurses_on_shift, b.nurses_required, b.nurses_required-b.nurses_on_shift nurse_gap,
 ROUND(DIV0(b.occupied_beds, b.nurses_on_shift),1) patients_per_nurse,
 b.avg_daily_admissions, b.expected_discharges_today,
 CASE WHEN DIV0(b.occupied_beds,b.bed_capacity+b.overflow_beds_open)>=0.95 THEN 'Critical'
      WHEN DIV0(b.occupied_beds,b.bed_capacity+b.overflow_beds_open)>=0.88 THEN 'High'
      WHEN DIV0(b.occupied_beds,b.bed_capacity+b.overflow_beds_open)<0.6 THEN 'Low' ELSE 'Normal' END capacity_status,
 b.last_updated
FROM DEMO.HEALTHCARE.BED_STATE b JOIN DEMO.HEALTHCARE.HOSPITALS h USING(hospital_id) JOIN DEMO.HEALTHCARE.DEPARTMENTS d USING(dept_id);

CREATE OR REPLACE VIEW DEMO.HEALTHCARE.V_SUPPLY_STATUS AS
SELECT i.hospital_id, h.hospital_name, h.region, i.supply_id, s.supply_name, s.supply_category, s.supplier, s.primary_dept, s.lead_time_days,
 i.on_hand_units, i.on_order_units, i.reorder_point, i.safety_stock, i.avg_daily_use,
 ROUND(DIV0(i.on_hand_units, i.avg_daily_use),1) days_of_supply,
 ROUND(i.on_hand_units*s.unit_cost_try,2) inventory_value_try,
 CASE WHEN i.on_hand_units=0 THEN 'Out of Stock' WHEN i.on_hand_units < i.safety_stock THEN 'Critical'
      WHEN i.on_hand_units < i.reorder_point THEN 'Reorder' WHEN DIV0(i.on_hand_units,i.avg_daily_use) > 40 THEN 'Overstock' ELSE 'Healthy' END supply_status,
 ROUND(GREATEST(0, i.reorder_point*2 - i.on_hand_units - i.on_order_units)) suggested_order_qty,
 ROUND(GREATEST(0, i.reorder_point*2 - i.on_hand_units - i.on_order_units)*s.unit_cost_try,2) suggested_order_cost_try,
 i.last_updated
FROM DEMO.HEALTHCARE.SUPPLY_INVENTORY i JOIN DEMO.HEALTHCARE.SUPPLIES s USING(supply_id) JOIN DEMO.HEALTHCARE.HOSPITALS h USING(hospital_id);

SELECT capacity_status, COUNT(*) FROM DEMO.HEALTHCARE.V_BED_STATUS GROUP BY 1;
SELECT supply_status, COUNT(*) FROM DEMO.HEALTHCARE.V_SUPPLY_STATUS GROUP BY 1;


-- >>>>>>>>>>>>>>>>>>>> 05_streaming_procedure.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Health hospital-network demo — 05: live streaming procedure
-- Called by the app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N patient-flow events, updates bed occupancy, consumes supplies (with occasional auto-delivery),
-- writes one sensor snapshot per hospital zone with alerts, and trims old live rows.

CREATE OR REPLACE PROCEDURE DEMO.HEALTHCARE.SP_STREAM_HC_EVENTS(N_EVENTS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates a batch of live patient-flow events and hospital-zone sensor readings; called by the Care Control Tower app while it is open'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  INSERT INTO DEMO.HEALTHCARE.LIVE_PATIENT_EVENTS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), g.hospital_id,
         IFF(g.etype='ED Arrival', 1, g.dept_id), g.etype,
         IFF(g.etype='ED Arrival', ARRAY_CONSTRUCT(1,2,2,3,3,3,4,4,5)[UNIFORM(0,8,RANDOM())]::INT, UNIFORM(2,4,RANDOM())),
         IFF(g.etype='ED Arrival', ARRAY_CONSTRUCT('Walk-in','Walk-in','Walk-in','Ambulance','Referral')[UNIFORM(0,4,RANDOM())]::STRING, 'Internal'),
         IFF(g.etype='Admission', ROUND(d.revenue_per_case_try*(0.8+UNIFORM(0,40,RANDOM())/100),2), 0)
  FROM (SELECT ARRAY_CONSTRUCT(1,1,2,2,3,4,5,6,7,8)[UNIFORM(0,9,RANDOM())]::INT hospital_id, UNIFORM(2,12,RANDOM()) dept_id,
               ARRAY_CONSTRUCT('ED Arrival','ED Arrival','ED Arrival','Admission','Admission','Admission','Discharge','Discharge','Discharge','Transfer')[UNIFORM(0,9,RANDOM())]::STRING etype
        FROM TABLE(GENERATOR(ROWCOUNT=>:N_EVENTS))) g
  JOIN DEMO.HEALTHCARE.DEPARTMENTS d ON d.dept_id=g.dept_id;

  -- Net bed movement in the last tick, with mean reversion so occupancy stays plausible
  MERGE INTO DEMO.HEALTHCARE.BED_STATE b USING (
     SELECT hospital_id, dept_id, SUM(IFF(event_type='Admission',1,0)) adm, SUM(IFF(event_type='Discharge',1,0)) dis
     FROM DEMO.HEALTHCARE.LIVE_PATIENT_EVENTS WHERE event_ts >= DATEADD(second,-6,:ts) AND event_type IN ('Admission','Discharge') GROUP BY 1,2) s
  ON b.hospital_id=s.hospital_id AND b.dept_id=s.dept_id
  WHEN MATCHED THEN UPDATE SET
    occupied_beds = LEAST(b.bed_capacity+b.overflow_beds_open+2, GREATEST(0, b.occupied_beds + s.adm - s.dis
                    - IFF(b.occupied_beds > b.bed_capacity*0.97 AND UNIFORM(1,100,RANDOM())<=40, 1, 0))),
    last_updated = :ts;

  -- Supply consumption by hospital, with a 30% chance of a delivery when an item runs out
  UPDATE DEMO.HEALTHCARE.SUPPLY_INVENTORY i SET
    on_hand_units = IFF(i.on_hand_units <= 1 AND UNIFORM(1,100,RANDOM())<=30, i.on_hand_units + i.on_order_units + ROUND(i.avg_daily_use*10),
                        GREATEST(0, i.on_hand_units - IFF(UNIFORM(1,100,RANDOM())<=25, CEIL(i.avg_daily_use/40), 0))),
    last_updated = :ts;

  INSERT INTO DEMO.HEALTHCARE.LIVE_ZONE_SENSORS
  SELECT :ts, z.hospital_id, z.zone_id, z.occ_pct, z.patients, z.waiting, z.wait_min, z.fill,
    CASE WHEN z.zone_type='critical' AND z.occ_pct >= 90 THEN 'ICU near capacity'
         WHEN z.zone_type IN ('triage','ed') AND z.wait_min >= 240 THEN 'ED wait breach (>4h)'
         WHEN z.zone_type='pharmacy' AND z.fill < 35 THEN 'Supply shortage - order now'
         WHEN z.zone_type='ward' AND z.occ_pct >= 97 THEN 'Ward full - open overflow beds' ELSE NULL END
  FROM (
    SELECT z.hospital_id, z.zone_id, z.zone_type,
      ROUND(LEAST(110, GREATEST(0, COALESCE(100*DIV0(b.occupied_beds, b.bed_capacity+b.overflow_beds_open), 50+UNIFORM(-20,20,RANDOM()))
            * (0.96 + UNIFORM(0,8,RANDOM())/100))),1) occ_pct,
      COALESCE(b.occupied_beds, UNIFORM(2,25,RANDOM())) patients,
      IFF(z.zone_type IN ('triage','ed','discharge'), ROUND(CASE z.zone_type WHEN 'triage' THEN 14 WHEN 'ed' THEN 9 ELSE 6 END * hs.size_factor
            * (0.3+EXP(-POWER(HOUR(:ts)-11,2)/12)*0.9+EXP(-POWER(HOUR(:ts)-19,2)/8)*0.8) * (0.5+UNIFORM(0,100,RANDOM())/100)), 0) waiting,
      IFF(z.zone_type IN ('triage','ed'), ROUND((40 + 160*GREATEST(0, DIV0(b.occupied_beds,b.bed_capacity)-0.75)*2)
            * (0.3+EXP(-POWER(HOUR(:ts)-11,2)/12)*0.9+EXP(-POWER(HOUR(:ts)-19,2)/8)*0.8) * (0.6+UNIFORM(0,80,RANDOM())/100)
            + IFF(UNIFORM(1,100,RANDOM())<=4, 120, 0)), NULL) wait_min,
      IFF(z.zone_type='pharmacy', ROUND(GREATEST(3, LEAST(100, f.fill*(0.9+MOD(z.hospital_id*7,5)*0.05) + UNIFORM(-2,2,RANDOM()))),1), NULL) fill
    FROM DEMO.HEALTHCARE.HOSPITAL_ZONES z
    JOIN DEMO.HEALTHCARE.HOSPITALS hs ON hs.hospital_id=z.hospital_id
    LEFT JOIN DEMO.HEALTHCARE.BED_STATE b ON b.hospital_id=z.hospital_id AND b.dept_id=COALESCE(z.dept_id, IFF(z.zone_type='discharge',3,NULL))
    LEFT JOIN (SELECT hospital_id, 100*AVG(LEAST(1, on_hand_units/NULLIF(reorder_point*1.6,0))) fill
               FROM DEMO.HEALTHCARE.SUPPLY_INVENTORY GROUP BY 1) f ON f.hospital_id=z.hospital_id) z;

  DELETE FROM DEMO.HEALTHCARE.LIVE_PATIENT_EVENTS WHERE event_ts < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.HEALTHCARE.LIVE_ZONE_SENSORS WHERE event_ts < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_EVENTS;
END;
$$;

-- Manual test
CALL DEMO.HEALTHCARE.SP_STREAM_HC_EVENTS(25);


-- >>>>>>>>>>>>>>>>>>>> 06_forecasting_and_capacity_plan.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Health hospital-network demo — 06: admissions forecasting & capacity plan
-- (same SQL as healthcare/Machine Learning/healthcare_forecasting.ipynb)
-- Multi-series SNOWFLAKE.ML.FORECAST per hospital x service line with weekend / holiday / flu / temperature / campaign features.

USE SCHEMA DEMO.HEALTHCARE;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT a.city || ' | ' || a.service_line AS series, a.date_day::TIMESTAMP_NTZ AS ts, SUM(a.admissions)::FLOAT AS admissions,
  MAX(IFF(a.is_weekend,1,0)) AS is_weekend, MAX(IFF(a.holiday IS NOT NULL,1,0)) AS is_holiday,
  MAX(a.flu_index) AS flu_index, MAX(a.avg_temp_c) AS temp_c, MAX(IFF(a.in_campaign,1,0)) AS in_campaign
FROM V_ACTIVITY_ENRICHED a
GROUP BY 1,2;

-- Backtest: train until 60 days ago, score the held-out 60 days
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST HC_ADMISSIONS_BT(
  INPUT_DATA => TABLE(FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'ADMISSIONS');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(HC_ADMISSIONS_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_holiday, flu_index, temp_c, in_campaign FROM FCST_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.admissions actual FROM f JOIN FCST_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT SPLIT_PART(series,' | ',2) service_line, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) AS mape_pct,
  ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) AS wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production model on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST HC_ADMISSIONS_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'ADMISSIONS',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features for the next 90 days
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend, IFF(c.holiday IS NOT NULL,1,0) is_holiday,
  c.flu_index, c.avg_temp_c temp_c, IFF(COUNT(cp.campaign_id)>0,1,0) in_campaign
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN (SELECT cp.campaign_id, cp.start_date, cp.end_date, d.service_line FROM CAMPAIGNS cp JOIN DEPARTMENTS d ON d.dept_name = cp.dept_name) cp
  ON cp.service_line = SPLIT_PART(sr.series,' | ',2) AND c.date_day BETWEEN cp.start_date AND cp.end_date
GROUP BY 1,2,3,4,5,6;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
SELECT series::STRING series, SPLIT_PART(series::STRING,' | ',1) city, SPLIT_PART(series::STRING,' | ',2) service_line, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),1) forecast_admissions, ROUND(GREATEST(lower_bound,0),1) lower_bound, ROUND(upper_bound,1) upper_bound
FROM TABLE(HC_ADMISSIONS_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(HC_ADMISSIONS_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- Forecast-driven capacity plan per hospital x department (next 14 days).
-- Projected occupied beds = beds occupied now x (forecast daily admissions / last-14-day daily admissions).
CREATE OR REPLACE TABLE CAPACITY_PLAN AS
WITH mix AS (
  SELECT hospital_id, dept_id, city, service_line,
    RATIO_TO_REPORT(SUM(admissions)) OVER (PARTITION BY city, service_line) share
  FROM V_ACTIVITY_ENRICHED WHERE date_day >= DATEADD(day,-56,CURRENT_DATE()) GROUP BY 1,2,3,4),
recent AS (
  SELECT hospital_id, dept_id, AVG(admissions) adm_14d FROM DAILY_ACTIVITY
  WHERE date_day >= DATEADD(day,-14,CURRENT_DATE()) GROUP BY 1,2),
fc AS (SELECT city, service_line,
         AVG(IFF(forecast_date <= DATEADD(day,14,CURRENT_DATE()), forecast_admissions, NULL)) daily_fc_14d,
         AVG(IFF(forecast_date <= DATEADD(day,14,CURRENT_DATE()), upper_bound, NULL)) upper_fc_14d
       FROM FORECAST_RESULTS GROUP BY 1,2),
p AS (
  SELECT b.*, m.share*fc.daily_fc_14d fc_adm, m.share*fc.upper_fc_14d fc_upper, r.adm_14d,
    b.occupied_beds * DIV0(m.share*fc.daily_fc_14d, r.adm_14d) proj_beds,
    b.occupied_beds * DIV0(m.share*fc.upper_fc_14d, r.adm_14d) peak_beds
  FROM V_BED_STATUS b
  JOIN mix m ON m.hospital_id=b.hospital_id AND m.dept_id=b.dept_id
  JOIN recent r ON r.hospital_id=b.hospital_id AND r.dept_id=b.dept_id
  JOIN fc ON fc.city=m.city AND fc.service_line=m.service_line)
SELECT hospital_id, hospital_name, city, region, dept_id, dept_name, service_line,
  bed_capacity, occupied_beds, occupancy_rate current_occupancy, nurses_on_shift,
  ROUND(fc_adm,1) forecast_daily_admissions, ROUND(adm_14d,1) recent_daily_admissions,
  ROUND(proj_beds) projected_occupied_beds, ROUND(peak_beds) peak_occupied_beds_p95,
  ROUND(DIV0(proj_beds, bed_capacity),3) projected_occupancy,
  GREATEST(0, ROUND(peak_beds - bed_capacity*0.92)) recommended_overflow_beds,
  GREATEST(0, CEIL(DIV0(proj_beds, IFF(dept_id=2,1.5,4))) - nurses_on_shift) recommended_extra_nurses,
  CASE WHEN DIV0(proj_beds, bed_capacity) >= 0.95 THEN 'URGENT'
       WHEN DIV0(proj_beds, bed_capacity) >= 0.88 THEN 'SOON' ELSE 'OK' END priority
FROM p;

SELECT priority, COUNT(*) departments, SUM(recommended_overflow_beds) overflow_beds, SUM(recommended_extra_nurses) extra_nurses
FROM CAPACITY_PLAN GROUP BY 1 ORDER BY 1 DESC;


-- >>>>>>>>>>>>>>>>>>>> 07_semantic_view_and_agent.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Health hospital-network demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 06_forecasting_and_capacity_plan.sql (FORECAST_RESULTS, CAPACITY_PLAN).

CREATE OR REPLACE SEMANTIC VIEW DEMO.HEALTHCARE.HC_SV
TABLES (
  activity AS DEMO.HEALTHCARE.DAILY_ACTIVITY PRIMARY KEY (date_day, hospital_id, dept_id) COMMENT='Daily admissions, discharges, occupied beds, ED waits and revenue by hospital and department',
  hospitals AS DEMO.HEALTHCARE.HOSPITALS PRIMARY KEY (hospital_id) COMMENT='Hospital master: city, region, tier',
  departments AS DEMO.HEALTHCARE.DEPARTMENTS PRIMARY KEY (dept_id) COMMENT='Department/specialty master with service line, average length of stay, revenue per case',
  cal AS DEMO.HEALTHCARE.CALENDAR PRIMARY KEY (date_day) COMMENT='Calendar with Turkish holidays, flu-season index and temperature',
  beds AS DEMO.HEALTHCARE.V_BED_STATUS PRIMARY KEY (hospital_id, dept_id) COMMENT='Current (live) bed occupancy and nurse staffing per hospital and department',
  supplies AS DEMO.HEALTHCARE.V_SUPPLY_STATUS PRIMARY KEY (hospital_id, supply_id) COMMENT='Current medical supply inventory and status per hospital',
  ed AS DEMO.HEALTHCARE.ED_HOURLY PRIMARY KEY (date_day, hospital_id, hr) COMMENT='Hourly emergency department arrivals and waits, last 365 days',
  capacity AS DEMO.HEALTHCARE.CAPACITY_PLAN PRIMARY KEY (hospital_id, dept_id) COMMENT='Forecast-driven 14-day capacity plan: projected occupancy, overflow beds and extra nurses',
  forecast AS DEMO.HEALTHCARE.FORECAST_RESULTS PRIMARY KEY (city, service_line, forecast_date) COMMENT='90-day ML admissions forecast by hospital city and service line'
)
RELATIONSHIPS (
  act_hospital AS activity(hospital_id) REFERENCES hospitals,
  act_dept AS activity(dept_id) REFERENCES departments,
  act_cal AS activity(date_day) REFERENCES cal,
  bed_hospital AS beds(hospital_id) REFERENCES hospitals,
  bed_dept AS beds(dept_id) REFERENCES departments,
  sup_hospital AS supplies(hospital_id) REFERENCES hospitals,
  ed_hospital AS ed(hospital_id) REFERENCES hospitals,
  ed_cal AS ed(date_day) REFERENCES cal,
  cap_hospital AS capacity(hospital_id) REFERENCES hospitals,
  cap_dept AS capacity(dept_id) REFERENCES departments
)
FACTS (
  activity.admissions AS admissions, activity.discharges AS discharges, activity.occupied_beds AS occupied_beds, activity.bed_capacity AS bed_capacity,
  activity.revenue_try AS revenue_try, activity.cost_try AS cost_try, activity.ed_avg_wait_min AS ed_avg_wait_min,
  beds.cur_capacity AS bed_capacity, beds.cur_occupied AS occupied_beds, beds.available_beds AS available_beds, beds.occupancy_rate AS occupancy_rate,
  beds.nurses_on_shift AS nurses_on_shift, beds.nurse_gap AS nurse_gap,
  supplies.on_hand_units AS on_hand_units, supplies.days_of_supply AS days_of_supply, supplies.inventory_value_try AS inventory_value_try,
  supplies.suggested_order_qty AS suggested_order_qty, supplies.suggested_order_cost_try AS suggested_order_cost_try,
  ed.arrivals AS arrivals, ed.avg_wait_min AS avg_wait_min, ed.left_without_seen_rate AS left_without_seen_rate,
  capacity.projected_occupancy AS projected_occupancy, capacity.recommended_overflow_beds AS recommended_overflow_beds,
  capacity.recommended_extra_nurses AS recommended_extra_nurses, capacity.forecast_daily_admissions AS forecast_daily_admissions,
  forecast.forecast_admissions AS forecast_admissions, forecast.lower_bound AS lower_bound, forecast.upper_bound AS upper_bound
)
DIMENSIONS (
  activity.activity_date AS date_day WITH SYNONYMS=('date','day') COMMENT='Activity date',
  activity.activity_month AS DATE_TRUNC('month', date_day) COMMENT='Activity month',
  activity.activity_week AS DATE_TRUNC('week', date_day) COMMENT='Activity week',
  activity.in_campaign AS in_campaign COMMENT='Whether an elective/screening campaign was running',
  hospitals.hospital_name AS hospital_name WITH SYNONYMS=('hospital','site','facility'), hospitals.city AS city,
  hospitals.region AS region COMMENT='Marmara, Central Anatolia, Aegean, Mediterranean, Black Sea',
  hospitals.tier AS tier COMMENT='Tertiary, Regional, Community',
  departments.dept_name AS dept_name WITH SYNONYMS=('department','specialty','unit','clinic') COMMENT='Emergency, ICU, Internal Medicine, Pulmonology, Cardiology, Neurology, Oncology, General Surgery, Orthopedics, Pediatrics, Maternity, Geriatrics',
  departments.service_line AS service_line COMMENT='Acute, Critical, Medical, Surgical, Women',
  departments.is_elective AS is_elective,
  cal.holiday AS holiday COMMENT='Holiday name e.g. Republic Day, Ramadan Feast, Sacrifice Feast', cal.is_weekend AS is_weekend, cal.flu_index AS flu_index,
  beds.capacity_status AS capacity_status COMMENT='Critical (>=95%), High (>=88%), Normal, Low (<60%)',
  supplies.supply_name AS supply_name WITH SYNONYMS=('item','supply','drug','consumable'), supplies.supply_category AS supply_category,
  supplies.supplier AS supplier WITH SYNONYMS=('vendor'),
  supplies.supply_status AS supply_status COMMENT='Out of Stock, Critical, Reorder, Healthy, Overstock',
  ed.hour_of_day AS hr,
  capacity.priority AS priority COMMENT='Capacity urgency: URGENT, SOON, OK',
  forecast.forecast_date AS forecast_date, forecast.forecast_city AS city, forecast.forecast_service_line AS service_line
)
METRICS (
  activity.total_admissions AS SUM(activity.admissions) WITH SYNONYMS=('admissions','patients admitted','volume'),
  activity.total_discharges AS SUM(activity.discharges),
  activity.total_bed_days AS SUM(activity.occupied_beds) WITH SYNONYMS=('patient days','bed days'),
  activity.avg_occupancy_rate AS DIV0(SUM(activity.occupied_beds), SUM(activity.bed_capacity)) COMMENT='Historical bed occupancy as fraction',
  activity.total_revenue AS SUM(activity.revenue_try) WITH SYNONYMS=('revenue','income') COMMENT='Revenue in Turkish lira (TRY)',
  activity.total_margin AS SUM(activity.revenue_try - activity.cost_try) COMMENT='Operating margin in TRY',
  activity.avg_ed_wait AS AVG(activity.ed_avg_wait_min) COMMENT='Average ED wait (minutes), Emergency department only',
  beds.current_occupied_beds AS SUM(beds.cur_occupied),
  beds.current_bed_capacity AS SUM(beds.cur_capacity),
  beds.current_occupancy_rate AS DIV0(SUM(beds.cur_occupied), SUM(beds.cur_capacity)) COMMENT='Live occupancy right now',
  beds.total_available_beds AS SUM(beds.available_beds) WITH SYNONYMS=('free beds','open beds'),
  beds.total_nurse_gap AS SUM(beds.nurse_gap) WITH SYNONYMS=('staff shortage','nurse shortage'),
  supplies.supply_value AS SUM(supplies.inventory_value_try),
  supplies.shortage_count AS COUNT_IF(supplies.supply_status IN ('Out of Stock','Critical')) WITH SYNONYMS=('shortages','stockouts'),
  supplies.total_order_cost AS SUM(supplies.suggested_order_cost_try),
  ed.total_ed_arrivals AS SUM(ed.arrivals), ed.avg_ed_hourly_wait AS AVG(ed.avg_wait_min),
  capacity.total_overflow_beds AS SUM(capacity.recommended_overflow_beds),
  capacity.total_extra_nurses AS SUM(capacity.recommended_extra_nurses),
  forecast.total_forecast_admissions AS SUM(forecast.forecast_admissions) WITH SYNONYMS=('predicted admissions','forecast')
)
COMMENT='Snow Health hospital operations: admissions, beds, ED, supplies, forecast and capacity plan (synthetic, no PHI)';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.HEALTHCARE.HC_SV DIMENSIONS hospitals.region METRICS activity.total_admissions, activity.avg_occupancy_rate) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.HEALTHCARE.HC_AGENT
COMMENT='Snow Health CoWork: hospital capacity, patient flow, supplies and forecast copilot'
PROFILE='{"display_name":"Snow Health CoWork","color":"blue"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are CoWork, Snow Health's hospital operations copilot for COOs, bed managers, ED leads and supply-chain teams. Lead with the direct answer and key number, then 2-3 concise operational insights and a recommended action (e.g. open overflow beds, call in nurses, order supplies). Format currency as TRY (₺) with K/M suffixes and percentages with one decimal. All data is synthetic and contains no patient-identifiable information."
  orchestration: "Use the hospital analytics tool for all questions about admissions, discharges, bed occupancy, capacity, ED arrivals and wait times, nurse staffing, medical supplies, revenue, the admissions forecast and the capacity plan. For 'right now' questions use the beds and supplies tables. Default time range for historical questions is the last 30 days. For 'where do we need beds' use capacity priority URGENT first."
  sample_questions:
    - question: "Which departments are above 90% occupancy right now?"
    - question: "Forecast admissions for the Medical service line in Istanbul for the next 30 days"
    - question: "Which hospitals need overflow beds in the next two weeks?"
    - question: "Which critical supplies are out of stock or critical, and what would an order cost?"
    - question: "How did flu season affect Pulmonology and Pediatrics admissions this year vs last year?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: hospital_analytics
      description: "Snow Health daily activity (admissions, discharges, bed days, revenue, ED waits by hospital and department), hospitals, departments, calendar with holidays and flu index, live bed occupancy and staffing, medical supply inventory, hourly ED arrivals, 90-day ML admissions forecast, and the 14-day capacity plan."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  hospital_analytics:
    semantic_view: DEMO.HEALTHCARE.HC_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.HEALTHCARE.HC_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which departments are above 90% occupancy right now?"}]}]}') AS resp;
