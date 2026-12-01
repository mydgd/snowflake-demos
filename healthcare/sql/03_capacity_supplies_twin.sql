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
