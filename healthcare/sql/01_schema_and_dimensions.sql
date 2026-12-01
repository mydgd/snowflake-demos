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
