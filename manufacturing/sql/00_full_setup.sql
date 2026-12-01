-- =====================================================================
-- manufacturing demo - FULL SETUP (all numbered scripts in one file)
-- Run top-to-bottom in a new account as SYSADMIN.
-- =====================================================================
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE DATABASE IF NOT EXISTS DEMO;


-- >>>>>>>>>>>>>>>>>>>> 01_schema_and_sap_master.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Factory manufacturing demo — 01: schema + SAP master data (synthetic, SAP table/field names)
-- SAP ERP side of the story: plants (T001W), work centres/lines (CRHD), equipment (EQUI), materials (MARA), BOM (STPO).
-- Run as SYSADMIN on ADAPTIVE_WH.

CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
CREATE SCHEMA IF NOT EXISTS DEMO.MANUFACTURING COMMENT='Snow Factory: SAP ERP + IoT machine telemetry manufacturing demo';

-- T001W: 4 plants in Turkey
CREATE OR REPLACE TABLE DEMO.MANUFACTURING.SAP_T001W COMMENT='SAP plants (T001W)' AS
SELECT * FROM VALUES
 ('1000','Snow Factory Bursa','Bursa','Marmara','TR',40.1826,29.0665,1.00),
 ('2000','Snow Factory Kocaeli','Kocaeli','Marmara','TR',40.7654,29.9408,0.95),
 ('3000','Snow Factory Izmir','Izmir','Aegean','TR',38.4237,27.1428,0.85),
 ('4000','Snow Factory Ankara','Ankara','Central Anatolia','TR',39.9334,32.8597,0.75)
 AS t(WERKS, NAME1, ORT01, REGIO, LAND1, LAT, LON, PLANT_FACTOR);

-- CRHD: 3 production lines (work centres) per plant
CREATE OR REPLACE TABLE DEMO.MANUFACTURING.SAP_CRHD COMMENT='SAP work centres = production lines (CRHD)' AS
SELECT (p.n-1)*3 + l.t AS LINE_ID, 'L'||p.WERKS||'-0'||l.t AS ARBPL, p.WERKS, p.ORT01||' '||l.line_type||' Line' AS KTEXT,
       l.line_type AS LINE_TYPE, 3 AS SHIFTS_PER_DAY, 0.85 AS OEE_TARGET
FROM (SELECT WERKS, ORT01, ROW_NUMBER() OVER (ORDER BY WERKS) n FROM DEMO.MANUFACTURING.SAP_T001W) p
CROSS JOIN (SELECT * FROM VALUES (1,'Machining'),(2,'Stamping & Welding'),(3,'Final Assembly') AS v(t,line_type)) l;

-- EQUI: 4 machines per line (48), mapped to digital-twin zones, with alarm limits
CREATE OR REPLACE TABLE DEMO.MANUFACTURING.SAP_EQUI COMMENT='SAP equipment master (EQUI)' AS
WITH m AS (SELECT * FROM VALUES
 (1,1,'CNC Machining Center','Z03','DMG Mori',70),(1,2,'CNC Machining Center','Z03','Mazak',70),(1,3,'CNC Lathe','Z04','Okuma',70),(1,4,'CNC Lathe','Z04','Mazak',70),
 (2,1,'Hydraulic Press','Z05','Schuler',80),(2,2,'Hydraulic Press','Z05','Schuler',80),(2,3,'Robotic Welder','Z06','KUKA',85),(2,4,'Robotic Welder','Z06','ABB',85),
 (3,1,'Paint Robot','Z07','Durr',45),(3,2,'Assembly Cell','Z08','Bosch Rexroth',55),(3,3,'Assembly Cell','Z09','Bosch Rexroth',55),(3,4,'End-of-Line Test Bench','Z10','Siemens',50)
 AS v(t,k,eqtype,zone_id,herst,temp_limit))
SELECT (c.LINE_ID-1)*4 + m.k AS EQUIPMENT_ID, TO_VARCHAR(10000000 + (c.LINE_ID-1)*4 + m.k) AS EQUNR,
 m.eqtype||' '||c.WERKS||'-'||c.LINE_ID||'.'||m.k AS EQKTX, m.eqtype AS EQTYP, m.herst AS HERST,
 2012 + MOD(c.LINE_ID*3+m.k,11) AS BAUJJ, c.WERKS, c.ARBPL, c.LINE_ID, m.zone_id AS ZONE_ID,
 m.temp_limit AS TEMP_LIMIT_C, 7.1 AS VIB_LIMIT_MM_S, 4.5 AS VIB_WARN_MM_S
FROM DEMO.MANUFACTURING.SAP_CRHD c JOIN m ON m.t = CASE c.LINE_TYPE WHEN 'Machining' THEN 1 WHEN 'Stamping & Welding' THEN 2 ELSE 3 END;

-- MARA: 24 produced materials (HALB semi-finished from machining/stamping, FERT finished from assembly) + 16 raw materials (ROH)
CREATE OR REPLACE TABLE DEMO.MANUFACTURING.SAP_MARA COMMENT='SAP material master (MARA/MAKT/MBEW)' AS
WITH fam AS (SELECT * FROM VALUES
 ('Machining','HALB','Drive Shaft',85,60),('Machining','HALB','Gear Set',120,75),
 ('Stamping & Welding','HALB','Mounting Bracket',18,20),('Stamping & Welding','HALB','Motor Housing',64,28),
 ('Final Assembly','FERT','Gearbox Unit',640,180),('Final Assembly','FERT','Hydraulic Pump',420,150)
 AS v(line_type,mtart,family,price,cycle)),
fg AS (SELECT f.*, g.n FROM fam f CROSS JOIN (SELECT SEQ4()+1 n FROM TABLE(GENERATOR(ROWCOUNT=>4))) g),
raw AS (SELECT * FROM VALUES
 ('Steel Bar C45',2.1,14,'Borcelik'),('Steel Coil DC01',1.4,21,'Erdemir'),('Aluminium Ingot',3.2,28,'Assan Aluminyum'),('Cast Iron Blank',6.5,21,'Dokumas'),
 ('Bearing 6205',4.8,35,'SKF'),('Seal Kit',2.2,21,'Freudenberg'),('Powder Paint RAL7016',9.5,14,'Akzo Nobel'),('Fastener Set M8',0.6,10,'Norm Civata'),
 ('Electric Motor 2kW',96,42,'Gamak'),('Gasket Set',1.9,14,'ElringKlinger'),('Copper Wire',8.4,21,'Sarkuysan'),('Welding Wire ER70S',3.1,10,'Gedik'),
 ('Hydraulic Oil ISO46',2.7,7,'Petrol Ofisi'),('Packaging Crate',5.5,7,'Olmuksan'),('PCB Controller',38,56,'Vestel Elektronik'),('O-Ring Kit',0.9,14,'Trelleborg')
 AS v(maktx,price,lead,vendor))
SELECT ROW_NUMBER() OVER (ORDER BY line_type, family, n) AS MATERIAL_ID,
 IFF(mtart='FERT','FG-','SF-')||LPAD(ROW_NUMBER() OVER (ORDER BY line_type, family, n),4,'0') AS MATNR,
 family||' '||ARRAY_CONSTRUCT('S','M','L','XL')[n-1]::STRING AS MAKTX, mtart AS MTART, family AS MATKL, line_type AS LINE_TYPE,
 ROUND(price*(0.8+n*0.12),2) AS STPRS_SALES, ROUND(price*(0.8+n*0.12)*0.62,2) AS STD_COST,
 ROUND(cycle*(0.85+n*0.1)) AS CYCLE_TIME_SEC, NULL::INT AS PLIFZ, NULL::STRING AS VENDOR
FROM fg
UNION ALL
SELECT 24 + ROW_NUMBER() OVER (ORDER BY maktx), 'RM-'||LPAD(24 + ROW_NUMBER() OVER (ORDER BY maktx),4,'0'), maktx, 'ROH', 'Raw Material', NULL,
 NULL, price, NULL, lead, vendor
FROM raw;

-- STPO: simplified BOM — raw material consumption per unit of each product family
CREATE OR REPLACE TABLE DEMO.MANUFACTURING.SAP_STPO COMMENT='SAP BOM items (STPO), per product family' AS
SELECT f.MATKL AS PARENT_FAMILY, r.MATNR AS COMPONENT_MATNR, r.MAKTX AS COMPONENT_NAME, f.qty AS MENGE
FROM (SELECT * FROM VALUES
 ('Drive Shaft','Steel Bar C45',3.2),('Drive Shaft','Bearing 6205',2),('Drive Shaft','Hydraulic Oil ISO46',0.1),
 ('Gear Set','Steel Bar C45',4.5),('Gear Set','Cast Iron Blank',1),('Gear Set','Hydraulic Oil ISO46',0.15),
 ('Mounting Bracket','Steel Coil DC01',1.8),('Mounting Bracket','Welding Wire ER70S',0.05),('Mounting Bracket','Fastener Set M8',1),
 ('Motor Housing','Aluminium Ingot',3.5),('Motor Housing','Steel Coil DC01',1.2),('Motor Housing','Welding Wire ER70S',0.1),
 ('Gearbox Unit','Seal Kit',1),('Gearbox Unit','Gasket Set',1),('Gearbox Unit','Powder Paint RAL7016',0.4),('Gearbox Unit','Fastener Set M8',2),('Gearbox Unit','Packaging Crate',1),('Gearbox Unit','O-Ring Kit',1),
 ('Hydraulic Pump','Electric Motor 2kW',1),('Hydraulic Pump','PCB Controller',1),('Hydraulic Pump','Copper Wire',0.6),('Hydraulic Pump','Powder Paint RAL7016',0.3),('Hydraulic Pump','Packaging Crate',1),('Hydraulic Pump','O-Ring Kit',2)
 AS v(MATKL,comp,qty)) f
JOIN DEMO.MANUFACTURING.SAP_MARA r ON r.MAKTX = f.comp AND r.MTART='ROH';

-- Factory calendar: Turkish public holidays, Bayram, summer shutdown (2024-01-01 .. today + 90)
CREATE OR REPLACE TABLE DEMO.MANUFACTURING.CALENDAR COMMENT='Factory calendar with holidays and shutdowns' AS
SELECT d AS DATE_DAY, YEAR(d) YR, MONTH(d) MON, DAYOFWEEKISO(d) DOW, DAYOFWEEKISO(d)=6 AS IS_SATURDAY, DAYOFWEEKISO(d)=7 AS IS_SUNDAY,
 CASE WHEN MONTH(d)=1 AND DAY(d)=1 THEN 'New Year'
      WHEN MONTH(d)=4 AND DAY(d)=23 THEN 'National Sovereignty Day' WHEN MONTH(d)=5 AND DAY(d)=1 THEN 'Labour Day'
      WHEN MONTH(d)=5 AND DAY(d)=19 THEN 'Youth Day' WHEN MONTH(d)=7 AND DAY(d)=15 THEN 'Democracy Day'
      WHEN MONTH(d)=8 AND DAY(d)=30 THEN 'Victory Day' WHEN MONTH(d)=10 AND DAY(d)=29 THEN 'Republic Day'
      WHEN d BETWEEN '2024-04-10' AND '2024-04-12' OR d BETWEEN '2025-03-30' AND '2025-04-01' OR d BETWEEN '2026-03-20' AND '2026-03-22' THEN 'Ramadan Bayram'
      WHEN d BETWEEN '2024-06-16' AND '2024-06-19' OR d BETWEEN '2025-06-06' AND '2025-06-09' OR d BETWEEN '2026-05-27' AND '2026-05-30' THEN 'Sacrifice Bayram'
      ELSE NULL END AS HOLIDAY,
 (MONTH(d)=8 AND DAY(d) BETWEEN 1 AND 10) OR (MONTH(d)=12 AND DAY(d) BETWEEN 27 AND 31) AS IS_SHUTDOWN
FROM (SELECT DATEADD(day,SEQ4(),'2024-01-01')::DATE d FROM TABLE(GENERATOR(ROWCOUNT=>1200)))
WHERE d <= DATEADD(day,90,CURRENT_DATE());


-- >>>>>>>>>>>>>>>>>>>> 02_production_confirmations.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Factory manufacturing demo — 02: SAP PP production confirmations (AFRU) and production orders (AFKO)
-- Line x material x day, 2024-01-01 .. yesterday (Sundays off).
-- planned qty (MRP demand) = base x trend x season x day factor (Saturday, holidays, Bayram, shutdown) x noise
-- OEE drivers per line-day: unplanned downtime, performance (speed loss), scrap rate.
-- Planted stories: line 2 (Bursa Stamping) rising downtime last 60 days; line 7 (Izmir Machining) scrap spike last 30 days;
--                  line 11 (Ankara Stamping) extra downtime last 30 days. IoT telemetry (03) shows the matching machine degradation.

CREATE OR REPLACE TABLE DEMO.MANUFACTURING.SAP_AFRU COMMENT='SAP production order confirmations (AFRU), daily per line and material' AS
WITH lm AS (
 SELECT c.LINE_ID, c.WERKS, c.ARBPL, m.MATERIAL_ID, m.MATNR, m.CYCLE_TIME_SEC, m.STD_COST, m.STPRS_SALES,
  1150*60/(m.CYCLE_TIME_SEC*8) * p.PLANT_FACTOR * (0.7 + MOD(m.MATERIAL_ID*7 + c.LINE_ID*3, 7)/10) AS base_qty
 FROM DEMO.MANUFACTURING.SAP_CRHD c JOIN DEMO.MANUFACTURING.SAP_T001W p USING(WERKS)
 JOIN DEMO.MANUFACTURING.SAP_MARA m ON m.LINE_TYPE = c.LINE_TYPE),
ld AS (
 SELECT c.LINE_ID, k.DATE_DAY,
  CASE WHEN k.IS_SHUTDOWN THEN 0.1 WHEN k.HOLIDAY LIKE '%Bayram' THEN 0.05 WHEN k.HOLIDAY IS NOT NULL THEN 0.3
       WHEN k.DOW=7 THEN 0 WHEN k.DOW=6 THEN 0.4 ELSE 1 END AS day_factor,
  (1 + 0.08*DATEDIFF(day,'2024-01-01',k.DATE_DAY)/365) * (1 + 0.10*COS((DAYOFYEAR(k.DATE_DAY)-45)/365*2*PI()) + IFF(k.MON IN (10,11),0.08,0)) AS season_trend,
  LEAST(0.6, 0.04 + UNIFORM(0,60,RANDOM())/1000 + IFF(UNIFORM(1,100,RANDOM())<=3, UNIFORM(15,40,RANDOM())/100, 0)
   + IFF(c.LINE_ID=2 AND k.DATE_DAY >= DATEADD(day,-60,CURRENT_DATE()), 0.06 + 0.12*DATEDIFF(day,DATEADD(day,-60,CURRENT_DATE()),k.DATE_DAY)/60, 0)
   + IFF(c.LINE_ID=11 AND k.DATE_DAY >= DATEADD(day,-30,CURRENT_DATE()), 0.06, 0)) AS downtime_frac,
  0.86 + UNIFORM(0,10,RANDOM())/100 - IFF(c.LINE_ID=2 AND k.DATE_DAY >= DATEADD(day,-60,CURRENT_DATE()), 0.05, 0) AS perf,
  0.008 + UNIFORM(0,12,RANDOM())/1000 + IFF(UNIFORM(1,100,RANDOM())<=2, 0.03, 0)
   + IFF(c.LINE_ID=7 AND k.DATE_DAY >= DATEADD(day,-30,CURRENT_DATE()), 0.03 + UNIFORM(0,15,RANDOM())/1000, 0) AS scrap_rate
 FROM DEMO.MANUFACTURING.SAP_CRHD c
 JOIN DEMO.MANUFACTURING.CALENDAR k ON k.DATE_DAY BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())),
q AS (
 SELECT ld.DATE_DAY, lm.*, ld.downtime_frac, ld.perf, ld.scrap_rate,
  ROUND(lm.base_qty * ld.season_trend * ld.day_factor * (0.85 + UNIFORM(0,30,RANDOM())/100)) AS planned_qty
 FROM lm JOIN ld USING(LINE_ID) WHERE ld.day_factor > 0),
r AS (
 SELECT q.*, q.planned_qty*q.CYCLE_TIME_SEC/60/0.88 AS planned_min FROM q WHERE planned_qty > 0),
s AS (
 SELECT r.*, r.planned_min*r.downtime_frac AS downtime_min, r.planned_min*(1-r.downtime_frac) AS run_min,
  FLOOR(r.planned_min*(1-r.downtime_frac)*60/r.CYCLE_TIME_SEC*r.perf) AS produced FROM r)
SELECT ROW_NUMBER() OVER (ORDER BY DATE_DAY, LINE_ID, MATERIAL_ID) AS RUECK,
 '1'||LPAD(LINE_ID,2,'0')||LPAD(MATERIAL_ID,2,'0')||TO_CHAR(DATE_DAY,'YY')||LPAD(WEEKISO(DATE_DAY),2,'0') AS AUFNR,
 DATE_DAY AS BUDAT, WERKS, ARBPL, LINE_ID, MATNR, MATERIAL_ID,
 planned_qty AS GAMNG, produced - ROUND(produced*scrap_rate) AS LMNGA, ROUND(produced*scrap_rate) AS XMNGA,
 ROUND(planned_min,1) AS PLANNED_MIN, ROUND(run_min,1) AS ISM01_RUN_MIN, ROUND(downtime_min,1) AS ZZ_DOWNTIME_MIN,
 CYCLE_TIME_SEC, STD_COST, STPRS_SALES
FROM s;

-- AFKO: weekly production orders per line x material (header), REL = current week, TECO = completed
CREATE OR REPLACE TABLE DEMO.MANUFACTURING.SAP_AFKO COMMENT='SAP production order headers (AFKO/AFPO)' AS
SELECT AUFNR, 'PP01' AS AUART, WERKS, ARBPL, LINE_ID, MATNR, MIN(BUDAT) AS GSTRP, MAX(BUDAT) AS GLTRP,
 SUM(GAMNG) AS GAMNG, SUM(LMNGA) AS IGMNG, SUM(XMNGA) AS IASMG,
 IFF(MAX(BUDAT) >= DATE_TRUNC('week', DATEADD(day,-1,CURRENT_DATE())), 'REL', 'TECO') AS STATUS
FROM DEMO.MANUFACTURING.SAP_AFRU GROUP BY 1,2,3,4,5,6;

SELECT COUNT(*), SUM(LMNGA), SUM(XMNGA)/SUM(LMNGA+XMNGA) scrap_rate, SUM(ISM01_RUN_MIN)/SUM(PLANNED_MIN) availability, MIN(BUDAT), MAX(BUDAT)
FROM DEMO.MANUFACTURING.SAP_AFRU;


-- >>>>>>>>>>>>>>>>>>>> 03_sap_mm_qm_pm_and_iot.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Factory manufacturing demo — 03: SAP MM/QM/PM tables + non-SAP IoT telemetry, digital twin, live + action tables
-- SAP side : MARD (raw stock), MSEG (goods movements), QALS (inspection lots), AUFK (maintenance orders)
-- IoT side : IOT_DEVICE_REGISTRY (OPC-UA/MQTT gateways -> SAP EQUNR) and IOT_MACHINE_TELEMETRY (raw JSON payloads, VARIANT)
-- Planted IoT degradation: EQUIPMENT_ID 5 (Bursa press, 30 days), 26 (Izmir CNC, 14 days), 42 (Ankara press, 14 days);
-- their last preventive maintenance in SAP is overdue -> the SAP + IoT join tells the story.

USE SCHEMA DEMO.MANUFACTURING;

-- MARD: raw material stock per plant, consumption derived from the last 56 days of production x BOM
CREATE OR REPLACE TABLE SAP_MARD COMMENT='SAP plant stock for raw materials (MARD) with MRP parameters' AS
WITH cons AS (
 SELECT a.WERKS, b.COMPONENT_MATNR AS MATNR, SUM((a.LMNGA+a.XMNGA)*b.MENGE)/56 AS avg_daily
 FROM SAP_AFRU a JOIN SAP_MARA m ON m.MATNR=a.MATNR JOIN SAP_STPO b ON b.PARENT_FAMILY=m.MATKL
 WHERE a.BUDAT >= DATEADD(day,-56,CURRENT_DATE()) GROUP BY 1,2)
SELECT c.WERKS, c.MATNR, r.MAKTX, r.VENDOR AS LIFNR_NAME, r.PLIFZ, ROUND(c.avg_daily,1) AS AVG_DAILY_CONSUMPTION,
 ROUND(c.avg_daily*SQRT(r.PLIFZ)*0.6) AS EISBE,
 ROUND(c.avg_daily*r.PLIFZ + c.avg_daily*SQRT(r.PLIFZ)*0.6) AS MINBE,
 GREATEST(0, ROUND(c.avg_daily * CASE WHEN UNIFORM(1,100,RANDOM())<=6 THEN 0 WHEN UNIFORM(1,100,RANDOM())<=18 THEN UNIFORM(1,5,RANDOM())
   WHEN UNIFORM(1,100,RANDOM())<=12 THEN UNIFORM(90,150,RANDOM()) ELSE r.PLIFZ + UNIFORM(0,100,RANDOM())/100*(r.PLIFZ+20) END)) AS LABST,
 IFF(UNIFORM(1,100,RANDOM())<=40, ROUND(c.avg_daily*UNIFORM(10,30,RANDOM())), 0) AS BSTMG_ON_ORDER,
 r.STD_COST, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ AS LAST_UPDATED
FROM cons c JOIN SAP_MARA r ON r.MATNR=c.MATNR;

-- MSEG: goods movements, last 60 days (101 GR from production order / vendor PO, 261 GI to production order)
CREATE OR REPLACE TABLE SAP_MSEG COMMENT='SAP material document items (MSEG): goods receipts and issues' AS
SELECT '49'||LPAD(ROW_NUMBER() OVER (ORDER BY BUDAT, WERKS, MATNR, BWART),8,'0') AS MBLNR, * FROM (
 SELECT BUDAT, WERKS, MATNR, '101' AS BWART, 'GR from production order' AS BWART_TXT, LMNGA AS MENGE, AUFNR, NULL::STRING AS LIFNR_NAME
 FROM SAP_AFRU WHERE BUDAT >= DATEADD(day,-60,CURRENT_DATE()) AND LMNGA > 0
 UNION ALL
 SELECT a.BUDAT, a.WERKS, b.COMPONENT_MATNR, '261', 'GI to production order', ROUND(SUM((a.LMNGA+a.XMNGA)*b.MENGE),1), NULL, NULL
 FROM SAP_AFRU a JOIN SAP_MARA m ON m.MATNR=a.MATNR JOIN SAP_STPO b ON b.PARENT_FAMILY=m.MATKL
 WHERE a.BUDAT >= DATEADD(day,-60,CURRENT_DATE()) GROUP BY 1,2,3
 UNION ALL
 SELECT k.DATE_DAY, d.WERKS, d.MATNR, '101', 'GR from purchase order', ROUND(d.AVG_DAILY_CONSUMPTION*7*(0.8+UNIFORM(0,40,RANDOM())/100)), NULL, d.LIFNR_NAME
 FROM SAP_MARD d JOIN CALENDAR k ON k.DATE_DAY BETWEEN DATEADD(day,-60,CURRENT_DATE()) AND DATEADD(day,-1,CURRENT_DATE())
 WHERE MOD(DATEDIFF(day,'2024-01-01',k.DATE_DAY) + TRY_TO_NUMBER(SUBSTR(d.MATNR,4)), 7) = 0);

-- QALS: inspection lots per production confirmation, last 120 days (2% sampling, usage decision A/R)
CREATE OR REPLACE TABLE SAP_QALS COMMENT='SAP QM inspection lots (QALS) with usage decision' AS
WITH s AS (
 SELECT a.*, GREATEST(5, ROUND((a.LMNGA+a.XMNGA)*0.02)) AS sample_qty FROM SAP_AFRU a WHERE a.BUDAT >= DATEADD(day,-120,CURRENT_DATE()))
SELECT '89'||LPAD(ROW_NUMBER() OVER (ORDER BY BUDAT, LINE_ID, MATERIAL_ID),10,'0') AS PRUEFLOS, '04' AS ART, BUDAT AS ENSTEHDAT,
 WERKS AS WERK, ARBPL, LINE_ID, MATNR, AUFNR, sample_qty AS LOSMENGE,
 ROUND(sample_qty * DIV0(XMNGA, LMNGA+XMNGA) * (0.7+UNIFORM(0,60,RANDOM())/100)) AS DEFECT_QTY,
 IFF(DIV0(XMNGA, LMNGA+XMNGA) > 0.03, 'R', 'A') AS VCODE,
 IFF(DIV0(XMNGA, LMNGA+XMNGA) > 0.03, ARRAY_CONSTRUCT('Dimension out of tolerance','Surface defect','Burr','Weld porosity','Leak test fail')[UNIFORM(0,4,RANDOM())]::STRING, NULL) AS DEFECT_CODE_TXT
FROM s;

-- AUFK: plant maintenance orders. PM02 preventive every 45 days per machine (+ planned future), PM01 corrective breakdowns.
-- Preventive orders for equipment 5, 26 and 42 were postponed in the last 75 days -> overdue PM.
CREATE OR REPLACE TABLE SAP_AUFK COMMENT='SAP plant maintenance orders (AUFK/AFIH)' AS
WITH pm AS (
 SELECT e.EQUNR, e.EQUIPMENT_ID, e.WERKS, e.EQTYP, 'PM02' AS AUART, 'Preventive maintenance - '||e.EQTYP AS KTEXT,
  DATEADD(day, MOD(e.EQUIPMENT_ID*7,45) + g.n*45, '2024-01-01')::DATE AS GSTRP, ROUND(UNIFORM(20,60,RANDOM())/10,1) AS DOWNTIME_HOURS,
  ROUND(UNIFORM(800,2500,RANDOM())) AS COST_USD
 FROM SAP_EQUI e CROSS JOIN (SELECT SEQ4() n FROM TABLE(GENERATOR(ROWCOUNT=>26))) g),
cm AS (
 SELECT e.EQUNR, e.EQUIPMENT_ID, e.WERKS, e.EQTYP, 'PM01', ARRAY_CONSTRUCT('Bearing failure','Hydraulic leak','Spindle overheating','Servo drive fault','Sensor failure','Tool breakage')[UNIFORM(0,5,RANDOM())]::STRING,
  DATEADD(day, FLOOR(UNIFORM(0,999,RANDOM())/1000*DATEDIFF(day,'2024-01-01',CURRENT_DATE())), '2024-01-01')::DATE, ROUND(UNIFORM(40,160,RANDOM())/10,1), ROUND(UNIFORM(2500,12000,RANDOM()))
 FROM SAP_EQUI e CROSS JOIN (SELECT SEQ4() n FROM TABLE(GENERATOR(ROWCOUNT=>5))) g
 UNION ALL
 SELECT EQUNR, EQUIPMENT_ID, WERKS, EQTYP, 'PM01', 'Hydraulic pressure drop - unplanned stop', DATEADD(day,-UNIFORM(5,40,RANDOM()),CURRENT_DATE()), 9.5, 8400
 FROM SAP_EQUI CROSS JOIN (SELECT SEQ4() n FROM TABLE(GENERATOR(ROWCOUNT=>2))) g WHERE EQUIPMENT_ID IN (5,42)),
u AS (SELECT * FROM pm WHERE GSTRP <= DATEADD(day,60,CURRENT_DATE())
        AND NOT (EQUIPMENT_ID IN (5,26,42) AND GSTRP BETWEEN DATEADD(day,-75,CURRENT_DATE()) AND DATEADD(day,10,CURRENT_DATE()))
      UNION ALL SELECT * FROM cm)
SELECT '40'||LPAD(ROW_NUMBER() OVER (ORDER BY GSTRP, EQUNR),8,'0') AS AUFNR, AUART, EQUNR, EQUIPMENT_ID, WERKS, KTEXT, GSTRP,
 IFF(GSTRP < CURRENT_DATE(), DATEADD(hour, CEIL(DOWNTIME_HOURS), GSTRP::TIMESTAMP_NTZ), NULL) AS GETRI_FINISHED,
 IFF(GSTRP < CURRENT_DATE(), 'TECO', 'CRTD') AS STATUS, DOWNTIME_HOURS, IFF(GSTRP < CURRENT_DATE(), COST_USD, NULL) AS ACTUAL_COST_USD
FROM u;

-- IoT device registry: the non-SAP world (OPC-UA / MQTT edge gateways) mapped to SAP equipment numbers
CREATE OR REPLACE TABLE IOT_DEVICE_REGISTRY COMMENT='Non-SAP IoT device registry, maps sensor devices to SAP EQUNR' AS
SELECT 'edge-'||WERKS||'-'||LPAD(EQUIPMENT_ID,3,'0') AS DEVICE_ID, EQUNR, WERKS,
 IFF(MOD(EQUIPMENT_ID,3)=0,'MQTT','OPC-UA') AS PROTOCOL, 'gw-'||WERKS||'-0'||(1+MOD(LINE_ID,3)) AS GATEWAY_ID,
 'v2.'||MOD(EQUIPMENT_ID,4)||'.1' AS FIRMWARE, ARRAY_CONSTRUCT('temperature','vibration','speed','power','cycle_count') AS SENSORS,
 DATEADD(day,-UNIFORM(200,900,RANDOM()),CURRENT_DATE()) AS INSTALLED_ON
FROM SAP_EQUI;

-- IoT telemetry: hourly raw JSON payloads for the last 30 days (48 machines x 720 h)
CREATE OR REPLACE TABLE IOT_MACHINE_TELEMETRY COMMENT='Raw IoT machine telemetry (JSON payloads from edge gateways)' AS
WITH h AS (SELECT DATEADD(hour,-SEQ4()-1,DATE_TRUNC('hour',CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)) ts FROM TABLE(GENERATOR(ROWCOUNT=>720))),
b AS (
 SELECT r.DEVICE_ID, r.GATEWAY_ID, e.EQUIPMENT_ID, e.EQTYP, h.ts,
  CASE WHEN DAYOFWEEKISO(h.ts)=7 OR (DAYOFWEEKISO(h.ts)=6 AND HOUR(h.ts) NOT BETWEEN 8 AND 15) THEN 'IDLE'
       WHEN UNIFORM(1,1000,RANDOM())<=8 THEN 'STOPPED' ELSE 'RUNNING' END AS st,
  CASE e.EQTYP WHEN 'CNC Machining Center' THEN 48 WHEN 'CNC Lathe' THEN 46 WHEN 'Hydraulic Press' THEN 55 WHEN 'Robotic Welder' THEN 62 WHEN 'Paint Robot' THEN 30 WHEN 'Assembly Cell' THEN 35 ELSE 32 END AS t0,
  CASE e.EQTYP WHEN 'CNC Machining Center' THEN 1.8 WHEN 'CNC Lathe' THEN 2.0 WHEN 'Hydraulic Press' THEN 3.0 WHEN 'Robotic Welder' THEN 1.5 WHEN 'Paint Robot' THEN 0.8 WHEN 'Assembly Cell' THEN 1.0 ELSE 0.9 END AS v0,
  CASE e.EQTYP WHEN 'CNC Machining Center' THEN 8000 WHEN 'CNC Lathe' THEN 3000 WHEN 'Hydraulic Press' THEN 30 WHEN 'Robotic Welder' THEN 0 WHEN 'Paint Robot' THEN 0 WHEN 'Assembly Cell' THEN 0 ELSE 1500 END AS rpm0,
  CASE e.EQTYP WHEN 'CNC Machining Center' THEN 22 WHEN 'CNC Lathe' THEN 18 WHEN 'Hydraulic Press' THEN 75 WHEN 'Robotic Welder' THEN 12 WHEN 'Paint Robot' THEN 8 WHEN 'Assembly Cell' THEN 5 ELSE 4 END AS kw0,
  CASE e.EQTYP WHEN 'Hydraulic Press' THEN 110 WHEN 'Robotic Welder' THEN 70 WHEN 'CNC Lathe' THEN 30 WHEN 'CNC Machining Center' THEN 25 ELSE 12 END AS parts0,
  CASE WHEN e.EQUIPMENT_ID=5 THEN GREATEST(0, DATEDIFF(hour, DATEADD(day,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), h.ts))/720
       WHEN e.EQUIPMENT_ID IN (26,42) THEN GREATEST(0, DATEDIFF(hour, DATEADD(day,-14,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), h.ts))/336 ELSE 0 END AS deg
 FROM IOT_DEVICE_REGISTRY r JOIN SAP_EQUI e USING(EQUNR) CROSS JOIN h),
m AS (
 SELECT b.*,
  ROUND(IFF(st='IDLE', 24 + UNIFORM(-20,20,RANDOM())/10, t0*(0.95+UNIFORM(0,10,RANDOM())/100) + deg*IFF(EQUIPMENT_ID=26,18,14)),1) AS temp_c,
  ROUND(IFF(st='IDLE', 0.2 + UNIFORM(0,10,RANDOM())/100, v0*(0.85+UNIFORM(0,30,RANDOM())/100) + deg*IFF(EQUIPMENT_ID=5,5.5,IFF(EQUIPMENT_ID=26,4.0,3.5))),2) AS vib,
  ROUND(IFF(st='RUNNING', rpm0*(0.95+UNIFORM(0,10,RANDOM())/100), 0)) AS rpm,
  ROUND(IFF(st='RUNNING', kw0*(0.9+UNIFORM(0,20,RANDOM())/100)*(1+deg*0.12), 1.0),1) AS kw,
  IFF(st='RUNNING', ROUND(parts0*(0.85+UNIFORM(0,25,RANDOM())/100)*(1-deg*0.2)), 0) AS parts
 FROM b)
SELECT DEVICE_ID, ts AS EVENT_TS, DATEADD(second,UNIFORM(1,40,RANDOM()),ts) AS INGESTED_AT,
 OBJECT_CONSTRUCT('deviceId',DEVICE_ID,'gateway',GATEWAY_ID,'ts',TO_VARCHAR(ts,'YYYY-MM-DD"T"HH24:MI:SS"Z"'),'schema','telemetry.v2','status',st,
  'metrics',OBJECT_CONSTRUCT('temperature_c',temp_c,'vibration_mm_s',vib,'speed_rpm',rpm,'power_kw',kw,'parts_count',parts)) AS RAW_PAYLOAD
FROM m;

-- Digital-twin plant floor: 12 zones per plant (SVG 810 x 560 canvas)
CREATE OR REPLACE TABLE PLANT_ZONES COMMENT='Digital-twin floor layout per plant' AS
SELECT p.WERKS, z.* FROM SAP_T001W p CROSS JOIN (SELECT * FROM VALUES
 ('Z01','Receiving Dock','dock',40,40,140,110),('Z02','Raw Material Warehouse','storage',40,170,140,200),
 ('Z03','CNC Machining Cell','machine',200,40,180,150),('Z04','CNC Turning Cell','machine',200,210,180,160),
 ('Z05','Press Shop','machine',400,40,170,150),('Z06','Robotic Welding','machine',400,210,170,160),
 ('Z07','Paint Shop','machine',590,40,180,110),('Z08','Assembly Cell A','machine',590,170,180,100),('Z09','Assembly Cell B','machine',590,290,180,80),
 ('Z10','End-of-Line Test & QA','machine',400,390,370,130),('Z11','Finished Goods Warehouse','storage',200,390,180,130),('Z12','Shipping Dock','dock',40,390,140,130)
 AS t(ZONE_ID,ZONE_NAME,ZONE_TYPE,X,Y,W,H)) z;

-- Live tables fed by SP_STREAM_MFG_EVENTS while the app is open
CREATE OR REPLACE TABLE LIVE_MACHINE_TELEMETRY (EVENT_TS TIMESTAMP_NTZ, DEVICE_ID STRING, EQUNR STRING, EQUIPMENT_ID INT, WERKS STRING, LINE_ID INT, ZONE_ID STRING,
  RAW_PAYLOAD VARIANT, TEMPERATURE_C FLOAT, VIBRATION_MM_S FLOAT, POWER_KW FLOAT, PARTS_COUNT INT, STATUS STRING, ALERT STRING);
CREATE OR REPLACE TABLE LIVE_QUALITY_CHECKS (CHECK_ID STRING, EVENT_TS TIMESTAMP_NTZ, WERKS STRING, LINE_ID INT, MATNR STRING, CHARACTERISTIC STRING,
  MEASURED_VALUE FLOAT, LOWER_TOL FLOAT, UPPER_TOL FLOAT, RESULT STRING, DEFECT_TYPE STRING);
CREATE OR REPLACE TABLE LIVE_ZONE_STATUS (EVENT_TS TIMESTAMP_NTZ, WERKS STRING, ZONE_ID STRING, UTILIZATION_PCT FLOAT, TEMPERATURE_C FLOAT, MAX_VIBRATION FLOAT,
  FILL_PCT FLOAT, TRUCKS INT, STATUS STRING, ALERT STRING);

-- Maintenance notifications raised from the app (written back to SAP PM as QMEL M2 notifications by integration)
CREATE TABLE IF NOT EXISTS PM_NOTIFICATIONS (
  QMNUM STRING DEFAULT UUID_STRING(), CREATED_AT TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  QMART STRING DEFAULT 'M2', EQUNR STRING, WERKS STRING, PRIORITY STRING, QMTXT STRING,
  STATUS STRING DEFAULT 'OUTBOUND_TO_SAP', SOURCE STRING DEFAULT 'Snow Factory Control Tower');

SELECT 'MARD' t, COUNT(*) FROM SAP_MARD UNION ALL SELECT 'MSEG', COUNT(*) FROM SAP_MSEG UNION ALL SELECT 'QALS', COUNT(*) FROM SAP_QALS
UNION ALL SELECT 'AUFK', COUNT(*) FROM SAP_AUFK UNION ALL SELECT 'IOT', COUNT(*) FROM IOT_MACHINE_TELEMETRY;


-- >>>>>>>>>>>>>>>>>>>> 04_harmonised_views.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Factory manufacturing demo — 04: harmonised SAP + IoT analytic views (used by the app, agent and notebook)

USE SCHEMA DEMO.MANUFACTURING;

-- SAP production confirmations with business-friendly names
CREATE OR REPLACE VIEW V_PRODUCTION_ENRICHED COMMENT='SAP AFRU confirmations joined to plants, lines, materials and calendar' AS
SELECT a.BUDAT AS PROD_DATE, a.WERKS AS PLANT_CODE, p.NAME1 AS PLANT_NAME, p.ORT01 AS CITY, p.REGIO AS REGION,
 a.LINE_ID, c.ARBPL AS WORK_CENTER, c.KTEXT AS LINE_NAME, c.LINE_TYPE, a.MATERIAL_ID, a.MATNR AS MATERIAL, m.MAKTX AS MATERIAL_NAME, m.MATKL AS PRODUCT_FAMILY, m.MTART AS MATERIAL_TYPE,
 a.AUFNR AS PRODUCTION_ORDER, a.GAMNG AS PLANNED_QTY, a.LMNGA AS GOOD_QTY, a.XMNGA AS SCRAP_QTY, a.LMNGA + a.XMNGA AS PRODUCED_QTY,
 a.PLANNED_MIN, a.ISM01_RUN_MIN AS RUN_MIN, a.ZZ_DOWNTIME_MIN AS DOWNTIME_MIN, ROUND((a.LMNGA + a.XMNGA)*a.CYCLE_TIME_SEC/60,1) AS IDEAL_MIN,
 ROUND(a.LMNGA*a.STPRS_SALES,2) AS OUTPUT_VALUE, ROUND(a.XMNGA*a.STD_COST,2) AS SCRAP_COST, k.HOLIDAY, k.IS_SHUTDOWN
FROM SAP_AFRU a JOIN SAP_T001W p ON p.WERKS=a.WERKS JOIN SAP_CRHD c ON c.LINE_ID=a.LINE_ID
JOIN SAP_MARA m ON m.MATNR=a.MATNR JOIN CALENDAR k ON k.DATE_DAY=a.BUDAT;

-- Daily OEE per line = Availability x Performance x Quality
CREATE OR REPLACE VIEW V_LINE_OEE_DAILY COMMENT='Daily OEE per production line' AS
SELECT PROD_DATE, PLANT_CODE, PLANT_NAME, LINE_ID, LINE_NAME, LINE_TYPE,
 SUM(PLANNED_QTY) PLANNED_QTY, SUM(GOOD_QTY) GOOD_QTY, SUM(SCRAP_QTY) SCRAP_QTY, SUM(DOWNTIME_MIN) DOWNTIME_MIN, SUM(OUTPUT_VALUE) OUTPUT_VALUE, SUM(SCRAP_COST) SCRAP_COST,
 ROUND(DIV0(SUM(RUN_MIN),SUM(PLANNED_MIN)),4) AVAILABILITY, ROUND(DIV0(SUM(IDEAL_MIN),SUM(RUN_MIN)),4) PERFORMANCE,
 ROUND(DIV0(SUM(GOOD_QTY),SUM(PRODUCED_QTY)),4) QUALITY,
 ROUND(DIV0(SUM(RUN_MIN),SUM(PLANNED_MIN))*DIV0(SUM(IDEAL_MIN),SUM(RUN_MIN))*DIV0(SUM(GOOD_QTY),SUM(PRODUCED_QTY)),4) OEE
FROM V_PRODUCTION_ENRICHED GROUP BY 1,2,3,4,5,6;

-- Non-SAP IoT: flatten the raw JSON payload and attach SAP equipment context via the device registry
CREATE OR REPLACE VIEW V_IOT_TELEMETRY COMMENT='Flattened IoT telemetry joined to SAP equipment (EQUI) through the device registry' AS
SELECT t.EVENT_TS, t.DEVICE_ID, r.PROTOCOL, r.GATEWAY_ID, e.EQUNR, e.EQUIPMENT_ID, e.EQKTX AS EQUIPMENT_NAME, e.EQTYP AS EQUIPMENT_TYPE, e.WERKS AS PLANT_CODE, e.LINE_ID, e.ZONE_ID,
 t.RAW_PAYLOAD:status::STRING AS MACHINE_STATUS,
 t.RAW_PAYLOAD:metrics.temperature_c::FLOAT AS TEMPERATURE_C, t.RAW_PAYLOAD:metrics.vibration_mm_s::FLOAT AS VIBRATION_MM_S,
 t.RAW_PAYLOAD:metrics.speed_rpm::FLOAT AS SPEED_RPM, t.RAW_PAYLOAD:metrics.power_kw::FLOAT AS POWER_KW, t.RAW_PAYLOAD:metrics.parts_count::INT AS PARTS_COUNT,
 e.TEMP_LIMIT_C, e.VIB_LIMIT_MM_S
FROM IOT_MACHINE_TELEMETRY t JOIN IOT_DEVICE_REGISTRY r ON r.DEVICE_ID=t.DEVICE_ID JOIN SAP_EQUI e ON e.EQUNR=r.EQUNR;

-- Hero view: IoT condition (non-SAP) + SAP PM maintenance history in one place
CREATE OR REPLACE VIEW V_MACHINE_HEALTH COMMENT='Machine health: IoT condition signals combined with SAP PM maintenance history' AS
WITH iot AS (
 SELECT EQUNR,
  AVG(IFF(EVENT_TS >= DATEADD(hour,-72,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), TEMPERATURE_C, NULL)) temp_recent,
  AVG(IFF(EVENT_TS >= DATEADD(hour,-72,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), VIBRATION_MM_S, NULL)) vib_recent,
  AVG(IFF(EVENT_TS >= DATEADD(hour,-72,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), POWER_KW, NULL)) kw_recent,
  AVG(IFF(EVENT_TS < DATEADD(day,-21,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), VIBRATION_MM_S, NULL)) vib_baseline,
  AVG(IFF(EVENT_TS < DATEADD(day,-21,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), TEMPERATURE_C, NULL)) temp_baseline,
  COUNT_IF(MACHINE_STATUS='STOPPED' AND EVENT_TS >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)) stops_7d
 FROM V_IOT_TELEMETRY WHERE MACHINE_STATUS='RUNNING' OR MACHINE_STATUS='STOPPED' GROUP BY 1),
pm AS (
 SELECT EQUNR, MAX(IFF(AUART='PM02' AND STATUS='TECO', GSTRP, NULL)) last_pm, MIN(IFF(AUART='PM02' AND STATUS='CRTD', GSTRP, NULL)) next_pm,
  COUNT_IF(AUART='PM01' AND GSTRP >= DATEADD(day,-90,CURRENT_DATE())) breakdowns_90d,
  SUM(IFF(AUART='PM01' AND GSTRP >= DATEADD(day,-365,CURRENT_DATE()), ACTUAL_COST_USD, 0)) breakdown_cost_365d,
  SUM(IFF(GSTRP >= DATEADD(day,-365,CURRENT_DATE()) AND STATUS='TECO', DOWNTIME_HOURS, 0)) maint_downtime_h_365d
 FROM SAP_AUFK GROUP BY 1),
s AS (
 SELECT e.EQUIPMENT_ID, e.EQUNR, e.EQKTX AS EQUIPMENT_NAME, e.EQTYP AS EQUIPMENT_TYPE, e.HERST AS MANUFACTURER, e.BAUJJ AS BUILD_YEAR,
  e.WERKS AS PLANT_CODE, p.NAME1 AS PLANT_NAME, e.LINE_ID, c.KTEXT AS LINE_NAME, e.ZONE_ID, r.DEVICE_ID,
  ROUND(i.temp_recent,1) TEMP_RECENT_C, ROUND(i.temp_baseline,1) TEMP_BASELINE_C, e.TEMP_LIMIT_C,
  ROUND(i.vib_recent,2) VIB_RECENT_MM_S, ROUND(i.vib_baseline,2) VIB_BASELINE_MM_S, e.VIB_LIMIT_MM_S, ROUND(i.kw_recent,1) POWER_RECENT_KW, i.stops_7d STOPS_7D,
  pm.last_pm LAST_PM_DATE, pm.next_pm NEXT_PM_DATE, DATEDIFF(day, pm.last_pm, CURRENT_DATE()) DAYS_SINCE_PM, COALESCE(pm.breakdowns_90d,0) BREAKDOWNS_90D,
  COALESCE(pm.breakdown_cost_365d,0) BREAKDOWN_COST_365D, COALESCE(pm.maint_downtime_h_365d,0) MAINT_DOWNTIME_H_365D,
  ROUND(GREATEST(5, LEAST(100, 100 - 70*GREATEST(0, i.vib_recent/e.VIB_LIMIT_MM_S - 0.3) - 60*GREATEST(0, i.temp_recent/e.TEMP_LIMIT_C - 0.7)
    - IFF(DATEDIFF(day, pm.last_pm, CURRENT_DATE()) > 60, 10, 0) - 5*COALESCE(pm.breakdowns_90d,0)))) HEALTH_SCORE
 FROM SAP_EQUI e JOIN SAP_T001W p ON p.WERKS=e.WERKS JOIN SAP_CRHD c ON c.LINE_ID=e.LINE_ID
 JOIN IOT_DEVICE_REGISTRY r ON r.EQUNR=e.EQUNR LEFT JOIN iot i ON i.EQUNR=e.EQUNR LEFT JOIN pm ON pm.EQUNR=e.EQUNR)
SELECT s.*,
 CASE WHEN HEALTH_SCORE < 40 THEN 'Critical' WHEN HEALTH_SCORE < 70 THEN 'Warning' ELSE 'Healthy' END AS RISK_LEVEL,
 ROUND(LEAST(0.95, (100-HEALTH_SCORE)/100*1.1),2) AS FAILURE_PROB_7D,
 CASE WHEN HEALTH_SCORE < 40 THEN 'Raise PM notification - stop and inspect within 24h'
      WHEN HEALTH_SCORE < 70 THEN 'Schedule maintenance within 7 days'
      WHEN DAYS_SINCE_PM > 60 THEN 'Preventive maintenance overdue'
      ELSE 'Monitor' END AS RECOMMENDED_ACTION
FROM s;

-- Raw material stock status (SAP MARD + MARA)
CREATE OR REPLACE VIEW V_RAW_MATERIAL_STATUS COMMENT='Raw material stock coverage and reorder status per plant' AS
SELECT d.WERKS AS PLANT_CODE, p.NAME1 AS PLANT_NAME, d.MATNR AS MATERIAL, d.MAKTX AS MATERIAL_NAME, d.LIFNR_NAME AS VENDOR, d.PLIFZ AS LEAD_TIME_DAYS,
 d.LABST AS ON_HAND_QTY, d.BSTMG_ON_ORDER AS ON_ORDER_QTY, d.EISBE AS SAFETY_STOCK, d.MINBE AS REORDER_POINT, d.AVG_DAILY_CONSUMPTION,
 ROUND(DIV0(d.LABST, d.AVG_DAILY_CONSUMPTION),1) AS DAYS_OF_COVER, ROUND(d.LABST*d.STD_COST,2) AS STOCK_VALUE,
 CASE WHEN d.LABST=0 THEN 'Out of Stock' WHEN d.LABST < d.EISBE THEN 'Critical' WHEN d.LABST < d.MINBE THEN 'Reorder'
      WHEN DIV0(d.LABST, d.AVG_DAILY_CONSUMPTION) > 90 THEN 'Overstock' ELSE 'Healthy' END AS STOCK_STATUS,
 ROUND(GREATEST(0, d.MINBE*2 - d.LABST - d.BSTMG_ON_ORDER)) AS SUGGESTED_ORDER_QTY,
 ROUND(IFF(d.LABST < d.MINBE, GREATEST(0, d.AVG_DAILY_CONSUMPTION*d.PLIFZ - d.LABST)*d.STD_COST, 0),2) AS VALUE_AT_RISK
FROM SAP_MARD d JOIN SAP_T001W p ON p.WERKS=d.WERKS;

-- Quality (SAP QM) vs machine condition (IoT) per line and day — last 30 days
CREATE OR REPLACE VIEW V_QUALITY_VS_IOT COMMENT='SAP inspection lot defect rate next to IoT vibration/temperature per line and day' AS
WITH q AS (SELECT ENSTEHDAT AS D, LINE_ID, SUM(LOSMENGE) SAMPLED, SUM(DEFECT_QTY) DEFECTS, COUNT_IF(VCODE='R') REJECTED_LOTS, COUNT(*) LOTS
           FROM SAP_QALS WHERE ENSTEHDAT >= DATEADD(day,-30,CURRENT_DATE()) GROUP BY 1,2),
i AS (SELECT EVENT_TS::DATE D, LINE_ID, AVG(VIBRATION_MM_S) VIB, MAX(VIBRATION_MM_S) VIB_MAX, AVG(TEMPERATURE_C) TEMP
      FROM V_IOT_TELEMETRY WHERE MACHINE_STATUS='RUNNING' GROUP BY 1,2)
SELECT q.D AS INSPECTION_DATE, q.LINE_ID, c.KTEXT AS LINE_NAME, c.WERKS AS PLANT_CODE, q.LOTS, q.REJECTED_LOTS, ROUND(DIV0(q.DEFECTS,q.SAMPLED),4) AS DEFECT_RATE,
 ROUND(i.VIB,2) AS AVG_VIBRATION_MM_S, ROUND(i.VIB_MAX,2) AS MAX_VIBRATION_MM_S, ROUND(i.TEMP,1) AS AVG_TEMPERATURE_C
FROM q JOIN SAP_CRHD c ON c.LINE_ID=q.LINE_ID LEFT JOIN i ON i.D=q.D AND i.LINE_ID=q.LINE_ID;

SELECT RISK_LEVEL, COUNT(*), LISTAGG(EQUIPMENT_ID||':'||HEALTH_SCORE, ', ') FROM V_MACHINE_HEALTH GROUP BY 1;


-- >>>>>>>>>>>>>>>>>>>> 05_streaming_procedure.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Factory manufacturing demo — 05: live streaming procedure
-- Called by the app (POST /api/live) every ~5 s while the app is open and LIVE is on. Zero cost when nobody watches.
-- Each call: 1) one IoT JSON reading per machine (48) with inline alerts, 2) N in-line quality checks,
--            3) raw-material consumption on SAP_MARD (with occasional goods receipt), 4) one status row per twin zone, 5) trims.

CREATE OR REPLACE PROCEDURE DEMO.MANUFACTURING.SP_STREAM_MFG_EVENTS(N_CHECKS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates live IoT machine telemetry, quality checks and twin zone status for the Snow Factory app'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  -- 1) IoT telemetry: baseline from the last 72 h per machine (degraded machines stay hot), random spikes and stops
  INSERT INTO DEMO.MANUFACTURING.LIVE_MACHINE_TELEMETRY
  SELECT :ts, x.DEVICE_ID, x.EQUNR, x.EQUIPMENT_ID, x.WERKS, x.LINE_ID, x.ZONE_ID,
    OBJECT_CONSTRUCT('deviceId',x.DEVICE_ID,'ts',TO_VARCHAR(:ts,'YYYY-MM-DD"T"HH24:MI:SS"Z"'),'schema','telemetry.v2','status',x.st,
      'metrics',OBJECT_CONSTRUCT('temperature_c',x.temp,'vibration_mm_s',x.vib,'power_kw',x.kw,'parts_count',x.parts)),
    x.temp, x.vib, x.kw, x.parts, x.st,
    CASE WHEN x.st='STOPPED' THEN 'Line stop - machine stopped'
         WHEN x.temp > x.TEMP_LIMIT_C THEN 'Overheating'
         WHEN x.vib > x.VIB_LIMIT_MM_S THEN 'Vibration anomaly' ELSE NULL END
  FROM (
    SELECT h.DEVICE_ID, h.EQUNR, h.EQUIPMENT_ID, h.PLANT_CODE WERKS, h.LINE_ID, h.ZONE_ID, h.TEMP_LIMIT_C, h.VIB_LIMIT_MM_S,
      IFF(UNIFORM(1,1000,RANDOM())<=6,'STOPPED','RUNNING') st,
      ROUND(h.TEMP_RECENT_C*(0.97+UNIFORM(0,60,RANDOM())/1000) + IFF(UNIFORM(1,100,RANDOM())<=2, 22, 0),1) temp,
      ROUND(h.VIB_RECENT_MM_S*(0.85+UNIFORM(0,30,RANDOM())/100) + IFF(UNIFORM(1,100,RANDOM())<=2, 4.5, 0),2) vib,
      ROUND(h.POWER_RECENT_KW*(0.9+UNIFORM(0,20,RANDOM())/100),1) kw,
      UNIFORM(0,3,RANDOM()) + IFF(h.EQUIPMENT_TYPE IN ('Hydraulic Press','Robotic Welder'),3,0) parts
    FROM DEMO.MANUFACTURING.V_MACHINE_HEALTH h) x;

  -- 2) In-line quality checks (critical dimension 50.00 mm +/- 0.05); Izmir machining (line 7) drifts
  INSERT INTO DEMO.MANUFACTURING.LIVE_QUALITY_CHECKS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), v.WERKS, v.LINE_ID, v.MATNR, 'Critical dimension (mm)', v.meas, 49.95, 50.05,
    IFF(v.meas BETWEEN 49.95 AND 50.05,'PASS','FAIL'),
    IFF(v.meas BETWEEN 49.95 AND 50.05, NULL, IFF(v.meas > 50.05,'Oversize','Undersize'))
  FROM (
    SELECT c.WERKS, c.LINE_ID, m.MATNR, ROUND(50 + IFF(c.LINE_ID=7, 0.02 + g.z*0.03, g.z*0.016), 3) meas
    FROM (SELECT UNIFORM(1,12,RANDOM()) line_id, UNIFORM(1,8,RANDOM()) k, NORMAL(0,1,RANDOM()) z FROM TABLE(GENERATOR(ROWCOUNT=>:N_CHECKS))) g
    JOIN DEMO.MANUFACTURING.SAP_CRHD c ON c.LINE_ID=g.line_id
    JOIN (SELECT MATNR, LINE_TYPE, ROW_NUMBER() OVER (PARTITION BY LINE_TYPE ORDER BY MATNR) rn FROM DEMO.MANUFACTURING.SAP_MARA WHERE LINE_TYPE IS NOT NULL) m
      ON m.LINE_TYPE=c.LINE_TYPE AND m.rn=g.k) v;

  -- 3) Raw material consumption (accelerated) with a 5% chance of a goods receipt when below safety stock
  UPDATE DEMO.MANUFACTURING.SAP_MARD
  SET LABST = IFF(LABST < EISBE AND UNIFORM(1,100,RANDOM())<=5, LABST + MINBE, GREATEST(0, ROUND(LABST - AVG_DAILY_CONSUMPTION*UNIFORM(0,20,RANDOM())/1000))),
      LAST_UPDATED = :ts;

  -- 4) Digital-twin zone status: machine zones from this tick's telemetry, storage from stock, docks from truck counts
  INSERT INTO DEMO.MANUFACTURING.LIVE_ZONE_STATUS
  SELECT :ts, z.WERKS, z.ZONE_ID,
    CASE WHEN z.ZONE_TYPE='machine' THEN ROUND(100*DIV0(t.running, t.n)*(0.72+UNIFORM(0,23,RANDOM())/100),1) ELSE NULL END,
    t.temp, t.vib,
    CASE WHEN z.ZONE_ID='Z02' THEN ROUND(f.fill,1) WHEN z.ZONE_ID='Z11' THEN ROUND(55+UNIFORM(0,300,RANDOM())/10,1) ELSE NULL END,
    IFF(z.ZONE_TYPE='dock', UNIFORM(0,6,RANDOM()), NULL),
    CASE WHEN t.alert IS NOT NULL THEN 'ALERT' WHEN t.vib > 4.5 THEN 'WARNING' WHEN z.ZONE_ID='Z02' AND f.fill < 30 THEN 'WARNING' ELSE 'OK' END,
    COALESCE(t.alert, IFF(z.ZONE_ID='Z02' AND f.fill < 30, 'Raw material low - expedite PO', NULL))
  FROM DEMO.MANUFACTURING.PLANT_ZONES z
  LEFT JOIN (SELECT WERKS, ZONE_ID, COUNT(*) n, COUNT_IF(STATUS='RUNNING') running, ROUND(AVG(TEMPERATURE_C),1) temp, MAX(VIBRATION_MM_S) vib, MAX(ALERT) alert
             FROM DEMO.MANUFACTURING.LIVE_MACHINE_TELEMETRY WHERE EVENT_TS = :ts GROUP BY 1,2) t ON t.WERKS=z.WERKS AND t.ZONE_ID=z.ZONE_ID
  LEFT JOIN (SELECT WERKS, 100*AVG(LEAST(1, LABST/NULLIF(MINBE*2,0))) fill FROM DEMO.MANUFACTURING.SAP_MARD GROUP BY 1) f ON f.WERKS=z.WERKS;

  -- 5) Keep live tables small
  DELETE FROM DEMO.MANUFACTURING.LIVE_MACHINE_TELEMETRY WHERE EVENT_TS < DATEADD(hour,-2,:ts);
  DELETE FROM DEMO.MANUFACTURING.LIVE_QUALITY_CHECKS WHERE EVENT_TS < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.MANUFACTURING.LIVE_ZONE_STATUS WHERE EVENT_TS < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_CHECKS;
END;
$$;

-- Manual test
CALL DEMO.MANUFACTURING.SP_STREAM_MFG_EVENTS(20);


-- >>>>>>>>>>>>>>>>>>>> 06_forecasting_and_action_plan.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Factory manufacturing demo — 06: forecasting + production action plan
-- Same SQL as manufacturing/Machine Learning/mfg_forecasting.ipynb
-- Multi-series SNOWFLAKE.ML.FORECAST: one series per production line (12), target = MRP planned quantity (demand on the line),
-- features = Saturday / Sunday / holiday / shutdown from the factory calendar.

USE SCHEMA DEMO.MANUFACTURING;

-- Daily required quantity per line (Sundays and shutdown days filled with 0 so the series is regular)
CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT c.KTEXT AS SERIES, k.DATE_DAY::TIMESTAMP_NTZ AS TS, COALESCE(SUM(a.GAMNG),0)::FLOAT AS PLANNED_QTY,
  IFF(k.IS_SATURDAY,1,0) AS IS_SATURDAY, IFF(k.IS_SUNDAY,1,0) AS IS_SUNDAY,
  IFF(k.HOLIDAY IS NOT NULL,1,0) AS IS_HOLIDAY, IFF(k.IS_SHUTDOWN,1,0) AS IS_SHUTDOWN
FROM SAP_CRHD c JOIN CALENDAR k ON k.DATE_DAY BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())
LEFT JOIN SAP_AFRU a ON a.LINE_ID=c.LINE_ID AND a.BUDAT=k.DATE_DAY
GROUP BY 1,2,4,5,6,7;

-- Backtest: train until 60 days ago, score the held-out 60 days
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN WHERE TS < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST MFG_DEMAND_BT(
  INPUT_DATA => TABLE(FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'PLANNED_QTY');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(MFG_DEMAND_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT SERIES, TS, IS_SATURDAY, IS_SUNDAY, IS_HOLIDAY, IS_SHUTDOWN FROM FCST_TRAIN WHERE TS >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, GREATEST(f.forecast,0) forecast, t.PLANNED_QTY actual FROM f JOIN FCST_TRAIN t ON t.SERIES=f.series AND t.TS=f.ts;

SELECT series, ROUND(100*SUM(ABS(forecast-actual))/NULLIF(SUM(actual),0),1) AS wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production model on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST MFG_DEMAND_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'PLANNED_QTY',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features for the next 90 days
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.SERIES, k.DATE_DAY::TIMESTAMP_NTZ TS, IFF(k.IS_SATURDAY,1,0) IS_SATURDAY, IFF(k.IS_SUNDAY,1,0) IS_SUNDAY,
  IFF(k.HOLIDAY IS NOT NULL,1,0) IS_HOLIDAY, IFF(k.IS_SHUTDOWN,1,0) IS_SHUTDOWN
FROM (SELECT DISTINCT SERIES FROM FCST_TRAIN) sr
JOIN CALENDAR k ON k.DATE_DAY > (SELECT MAX(TS) FROM FCST_TRAIN) AND k.DATE_DAY <= DATEADD(day,90,(SELECT MAX(TS) FROM FCST_TRAIN));

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
SELECT f.series::STRING LINE_NAME, c.LINE_ID, c.WERKS PLANT_CODE, c.LINE_TYPE, f.ts::DATE FORECAST_DATE,
  ROUND(GREATEST(f.forecast,0)) FORECAST_QTY, ROUND(GREATEST(f.lower_bound,0)) LOWER_BOUND, ROUND(GREATEST(f.upper_bound,0)) UPPER_BOUND
FROM TABLE(MFG_DEMAND_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')) f
JOIN SAP_CRHD c ON c.KTEXT = f.series::STRING;

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(MFG_DEMAND_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- Forecast vs capacity per line for the next 30 days, combined with IoT machine health -> recommended action
CREATE OR REPLACE TABLE PRODUCTION_ACTION_PLAN AS
WITH days AS (
  SELECT SUM(CASE WHEN IS_SHUTDOWN THEN 0.1 WHEN HOLIDAY IS NOT NULL THEN 0.3 WHEN DOW=7 THEN 0 WHEN DOW=6 THEN 0.4 ELSE 1 END) working_days
  FROM CALENDAR WHERE DATE_DAY BETWEEN CURRENT_DATE() AND DATEADD(day,29,CURRENT_DATE())),
cap0 AS (  -- demonstrated weekday capacity (P90 good qty, last 90 days) scaled by recent OEE vs 90-day OEE
  SELECT o.LINE_ID,
    APPROX_PERCENTILE(IFF(DAYOFWEEKISO(o.PROD_DATE) BETWEEN 1 AND 5 AND o.PROD_DATE >= DATEADD(day,-90,CURRENT_DATE()), o.GOOD_QTY, NULL), 0.9) p90_qty,
    AVG(IFF(o.PROD_DATE >= DATEADD(day,-14,CURRENT_DATE()) AND DAYOFWEEKISO(o.PROD_DATE)<=5, o.OEE, NULL)) oee_14d,
    AVG(IFF(o.PROD_DATE >= DATEADD(day,-90,CURRENT_DATE()) AND DAYOFWEEKISO(o.PROD_DATE)<=5, o.OEE, NULL)) oee_90d
  FROM V_LINE_OEE_DAILY o WHERE o.PROD_DATE >= DATEADD(day,-90,CURRENT_DATE()) GROUP BY 1),
cap AS (  -- 10% sustainable headroom over demonstrated output, x working days in the next 30 days
  SELECT c0.*, c0.p90_qty * 1.10 * LEAST(1.05, DIV0(c0.oee_14d, c0.oee_90d)) * d.working_days cap_30d FROM cap0 c0 CROSS JOIN days d),
fc AS (SELECT LINE_ID, SUM(FORECAST_QTY) fc_30d, SUM(UPPER_BOUND) fc_30d_upper FROM FORECAST_RESULTS
       WHERE FORECAST_DATE BETWEEN CURRENT_DATE() AND DATEADD(day,29,CURRENT_DATE()) GROUP BY 1),
h AS (SELECT LINE_ID, MIN(HEALTH_SCORE) min_health, COUNT_IF(RISK_LEVEL='Critical') critical_machines, COUNT_IF(RISK_LEVEL='Warning') warning_machines,
        MIN_BY(EQUIPMENT_NAME, HEALTH_SCORE) worst_machine, MIN_BY(EQUNR, HEALTH_SCORE) worst_equnr FROM V_MACHINE_HEALTH GROUP BY 1)
SELECT l.LINE_ID, l.KTEXT LINE_NAME, l.WERKS PLANT_CODE, p.NAME1 PLANT_NAME, l.LINE_TYPE,
  fc.fc_30d FORECAST_30D_QTY, fc.fc_30d_upper FORECAST_30D_UPPER,
  ROUND(cap.cap_30d) CAPACITY_30D_QTY,
  ROUND(cap.oee_14d,3) OEE_14D, ROUND(cap.oee_90d,3) OEE_90D,
  ROUND(DIV0(fc.fc_30d, cap.cap_30d),3) UTILIZATION,
  ROUND(fc.fc_30d - cap.cap_30d) CAPACITY_GAP_QTY,
  GREATEST(0, CEIL(DIV0(fc.fc_30d - cap.cap_30d, cap.p90_qty*1.1/3))) EXTRA_SHIFTS_NEEDED,
  h.min_health MIN_MACHINE_HEALTH, h.critical_machines CRITICAL_MACHINES, h.warning_machines WARNING_MACHINES, h.worst_machine WORST_MACHINE, h.worst_equnr WORST_EQUNR,
  CASE WHEN h.critical_machines > 0 THEN 'Maintenance first: '||h.worst_machine||', then recover volume with extra shifts'
       WHEN DIV0(fc.fc_30d, cap.cap_30d) > 1 THEN 'Add Saturday/Sunday shifts or move load to a sister plant'
       WHEN h.warning_machines > 0 THEN 'Schedule maintenance for '||h.worst_machine||' in a low-load window'
       WHEN DIV0(fc.fc_30d, cap.cap_30d) > 0.92 THEN 'Tight capacity - protect uptime'
       ELSE 'On plan' END RECOMMENDED_ACTION,
  CASE WHEN h.critical_machines > 0 OR DIV0(fc.fc_30d, cap.cap_30d) > 1.05 THEN 'URGENT'
       WHEN h.warning_machines > 0 OR DIV0(fc.fc_30d, cap.cap_30d) > 0.92 THEN 'SOON' ELSE 'OK' END PRIORITY
FROM SAP_CRHD l JOIN SAP_T001W p ON p.WERKS=l.WERKS JOIN cap ON cap.LINE_ID=l.LINE_ID JOIN fc ON fc.LINE_ID=l.LINE_ID
JOIN h ON h.LINE_ID=l.LINE_ID;

SELECT LINE_NAME, FORECAST_30D_QTY, CAPACITY_30D_QTY, UTILIZATION, PRIORITY, RECOMMENDED_ACTION FROM PRODUCTION_ACTION_PLAN ORDER BY LINE_ID;


-- >>>>>>>>>>>>>>>>>>>> 07_semantic_view_and_agent.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Factory manufacturing demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- One semantic layer over SAP (PP/QM/PM/MM) and non-SAP IoT data. Requires 06 (FORECAST_RESULTS, PRODUCTION_ACTION_PLAN)
-- and the predictive maintenance notebook (PDM_PREDICTIONS, PDM_COMPONENT_HEALTH from MFG_FAILURE_MODEL).

CREATE OR REPLACE SEMANTIC VIEW DEMO.MANUFACTURING.MFG_SV
TABLES (
  plants AS DEMO.MANUFACTURING.SAP_T001W PRIMARY KEY (WERKS) COMMENT='SAP plants (T001W)',
  lines AS DEMO.MANUFACTURING.SAP_CRHD PRIMARY KEY (LINE_ID) COMMENT='Production lines / SAP work centres (CRHD)',
  production AS DEMO.MANUFACTURING.V_PRODUCTION_ENRICHED PRIMARY KEY (PROD_DATE, LINE_ID, MATERIAL_ID) COMMENT='Daily SAP production confirmations (AFRU) per line and material: planned, good, scrap, run and downtime minutes',
  quality AS DEMO.MANUFACTURING.SAP_QALS PRIMARY KEY (PRUEFLOS) COMMENT='SAP QM inspection lots with usage decision, last 120 days',
  machines AS DEMO.MANUFACTURING.V_MACHINE_HEALTH PRIMARY KEY (EQUIPMENT_ID) COMMENT='Machine health per SAP equipment: IoT temperature/vibration (non-SAP) + SAP PM maintenance history',
  maint_orders AS DEMO.MANUFACTURING.SAP_AUFK PRIMARY KEY (AUFNR) COMMENT='SAP plant maintenance orders (PM01 corrective breakdowns, PM02 preventive)',
  iot_quality AS DEMO.MANUFACTURING.V_QUALITY_VS_IOT PRIMARY KEY (INSPECTION_DATE, LINE_ID) COMMENT='Daily defect rate (SAP QM) next to IoT vibration and temperature per line, last 30 days',
  raw_stock AS DEMO.MANUFACTURING.V_RAW_MATERIAL_STATUS PRIMARY KEY (PLANT_CODE, MATERIAL) COMMENT='Raw material stock per plant (SAP MARD) with coverage and status',
  forecast AS DEMO.MANUFACTURING.FORECAST_RESULTS PRIMARY KEY (LINE_ID, FORECAST_DATE) COMMENT='90-day ML forecast of required output per line (units)',
  action_plan AS DEMO.MANUFACTURING.PRODUCTION_ACTION_PLAN PRIMARY KEY (LINE_ID) COMMENT='Next-30-day forecast vs capacity per line with machine health and recommended action',
  predictions AS DEMO.MANUFACTURING.PDM_PREDICTIONS PRIMARY KEY (EQUIPMENT_ID) COMMENT='ML predictive maintenance (MFG_FAILURE_MODEL): 7-day breakdown probability per machine with top SHAP drivers',
  components AS DEMO.MANUFACTURING.PDM_COMPONENT_HEALTH PRIMARY KEY (EQUIPMENT_ID, COMPONENT_ID) COMMENT='Component-level failure probability and health per machine, derived from the ML model SHAP drivers'
)
RELATIONSHIPS (
  line_plant AS lines(WERKS) REFERENCES plants,
  prod_line AS production(LINE_ID) REFERENCES lines,
  qual_line AS quality(LINE_ID) REFERENCES lines,
  mach_line AS machines(LINE_ID) REFERENCES lines,
  mo_machine AS maint_orders(EQUIPMENT_ID) REFERENCES machines,
  iq_line AS iot_quality(LINE_ID) REFERENCES lines,
  stock_plant AS raw_stock(PLANT_CODE) REFERENCES plants,
  fc_line AS forecast(LINE_ID) REFERENCES lines,
  ap_line AS action_plan(LINE_ID) REFERENCES lines,
  pred_machine AS predictions(EQUIPMENT_ID) REFERENCES machines,
  comp_machine AS components(EQUIPMENT_ID) REFERENCES machines
)
FACTS (
  production.planned_qty AS PLANNED_QTY, production.good_qty AS GOOD_QTY, production.scrap_qty AS SCRAP_QTY, production.produced_qty AS PRODUCED_QTY,
  production.planned_min AS PLANNED_MIN, production.run_min AS RUN_MIN, production.downtime_min AS DOWNTIME_MIN, production.ideal_min AS IDEAL_MIN,
  production.output_value AS OUTPUT_VALUE, production.scrap_cost AS SCRAP_COST,
  quality.sample_qty AS LOSMENGE, quality.defect_qty AS DEFECT_QTY,
  machines.health_score_f AS HEALTH_SCORE, machines.vib_recent AS VIB_RECENT_MM_S, machines.temp_recent AS TEMP_RECENT_C, machines.failure_prob AS FAILURE_PROB_7D,
  machines.days_since_pm_f AS DAYS_SINCE_PM, machines.breakdown_cost AS BREAKDOWN_COST_365D,
  maint_orders.mo_downtime_hours AS DOWNTIME_HOURS, maint_orders.mo_cost AS ACTUAL_COST_USD,
  iot_quality.defect_rate_f AS DEFECT_RATE, iot_quality.avg_vibration AS AVG_VIBRATION_MM_S, iot_quality.avg_temperature AS AVG_TEMPERATURE_C,
  raw_stock.on_hand_qty AS ON_HAND_QTY, raw_stock.days_of_cover_f AS DAYS_OF_COVER, raw_stock.stock_value AS STOCK_VALUE, raw_stock.value_at_risk AS VALUE_AT_RISK,
  raw_stock.suggested_order_qty AS SUGGESTED_ORDER_QTY,
  forecast.forecast_qty AS FORECAST_QTY, forecast.lower_bound AS LOWER_BOUND, forecast.upper_bound AS UPPER_BOUND,
  action_plan.forecast_30d AS FORECAST_30D_QTY, action_plan.capacity_30d AS CAPACITY_30D_QTY, action_plan.capacity_gap AS CAPACITY_GAP_QTY,
  action_plan.utilization_f AS UTILIZATION, action_plan.extra_shifts AS EXTRA_SHIFTS_NEEDED,
  predictions.ml_failure_prob AS FAILURE_PROB_7D, predictions.est_days_to_failure AS EST_DAYS_TO_FAILURE,
  components.component_failure_prob AS COMPONENT_FAILURE_PROB, components.component_health AS COMPONENT_HEALTH
)
DIMENSIONS (
  plants.plant_code AS WERKS WITH SYNONYMS=('plant','werks','factory code') COMMENT='SAP plant code: 1000 Bursa, 2000 Kocaeli, 3000 Izmir, 4000 Ankara',
  plants.plant_name AS NAME1 WITH SYNONYMS=('factory','site'), plants.city AS ORT01, plants.region AS REGIO COMMENT='Marmara, Aegean, Central Anatolia',
  lines.line_name AS KTEXT WITH SYNONYMS=('line','production line','work center'), lines.work_center AS ARBPL,
  lines.line_type AS LINE_TYPE COMMENT='Machining, Stamping & Welding, Final Assembly',
  production.prod_date AS PROD_DATE WITH SYNONYMS=('date','posting date','day') COMMENT='Production confirmation date',
  production.prod_month AS DATE_TRUNC('month', PROD_DATE), production.prod_week AS DATE_TRUNC('week', PROD_DATE),
  production.material AS MATERIAL WITH SYNONYMS=('matnr','part number'), production.material_name AS MATERIAL_NAME WITH SYNONYMS=('product','part'),
  production.product_family AS PRODUCT_FAMILY COMMENT='Drive Shaft, Gear Set, Mounting Bracket, Motor Housing, Gearbox Unit, Hydraulic Pump',
  production.material_type AS MATERIAL_TYPE COMMENT='HALB semi-finished, FERT finished',
  production.production_order AS PRODUCTION_ORDER WITH SYNONYMS=('aufnr','order'), production.holiday AS HOLIDAY,
  quality.inspection_date AS ENSTEHDAT, quality.usage_decision AS VCODE COMMENT='A = accepted, R = rejected',
  quality.defect_code AS DEFECT_CODE_TXT COMMENT='Dimension out of tolerance, Surface defect, Burr, Weld porosity, Leak test fail',
  machines.equipment_name AS EQUIPMENT_NAME WITH SYNONYMS=('machine','asset','equipment'), machines.equnr AS EQUNR WITH SYNONYMS=('equipment number'),
  machines.equipment_type AS EQUIPMENT_TYPE, machines.manufacturer AS MANUFACTURER, machines.device_id AS DEVICE_ID WITH SYNONYMS=('iot device','sensor'),
  machines.risk_level AS RISK_LEVEL COMMENT='Critical, Warning, Healthy', machines.recommended_action AS RECOMMENDED_ACTION,
  machines.last_pm_date AS LAST_PM_DATE, machines.next_pm_date AS NEXT_PM_DATE,
  maint_orders.order_type AS AUART COMMENT='PM01 corrective (breakdown), PM02 preventive', maint_orders.order_text AS KTEXT,
  maint_orders.order_status AS STATUS COMMENT='TECO completed, CRTD planned', maint_orders.order_start AS GSTRP,
  iot_quality.iq_date AS INSPECTION_DATE,
  raw_stock.raw_material AS MATERIAL_NAME WITH SYNONYMS=('raw material','component'), raw_stock.vendor AS VENDOR WITH SYNONYMS=('supplier'),
  raw_stock.stock_status AS STOCK_STATUS COMMENT='Out of Stock, Critical, Reorder, Healthy, Overstock',
  forecast.forecast_date AS FORECAST_DATE,
  action_plan.priority AS PRIORITY COMMENT='URGENT, SOON, OK', action_plan.plan_action AS RECOMMENDED_ACTION, action_plan.worst_machine AS WORST_MACHINE,
  predictions.ml_risk_band AS RISK_BAND WITH SYNONYMS=('predicted risk','ML risk') COMMENT='ML risk band: High, Medium, Low',
  predictions.driver_1 AS DRIVER_1 WITH SYNONYMS=('main driver','top reason') COMMENT='Top SHAP driver of the predicted failure', predictions.driver_2 AS DRIVER_2, predictions.driver_3 AS DRIVER_3,
  predictions.score_date AS SCORE_DATE,
  components.component_name AS COMPONENT_NAME WITH SYNONYMS=('part','component') COMMENT='e.g. Spindle bearing, Hydraulic pump, Main cylinder seals',
  components.component_driver AS DRIVER COMMENT='Sensor group driving the component: VIB, TEMP, POWER, STOPS'
)
METRICS (
  production.total_good_qty AS SUM(production.good_qty) WITH SYNONYMS=('output','production volume','yield'),
  production.total_planned_qty AS SUM(production.planned_qty) WITH SYNONYMS=('demand','planned quantity'),
  production.total_scrap_qty AS SUM(production.scrap_qty),
  production.scrap_rate AS DIV0(SUM(production.scrap_qty), SUM(production.produced_qty)) COMMENT='Scrap as fraction of produced',
  production.availability AS DIV0(SUM(production.run_min), SUM(production.planned_min)),
  production.performance AS DIV0(SUM(production.ideal_min), SUM(production.run_min)),
  production.quality_rate AS DIV0(SUM(production.good_qty), SUM(production.produced_qty)),
  production.oee AS DIV0(SUM(production.run_min), SUM(production.planned_min)) * DIV0(SUM(production.ideal_min), SUM(production.run_min)) * DIV0(SUM(production.good_qty), SUM(production.produced_qty))
    WITH SYNONYMS=('overall equipment effectiveness') COMMENT='OEE = availability x performance x quality',
  production.total_downtime_hours AS SUM(production.downtime_min)/60 WITH SYNONYMS=('unplanned downtime'),
  production.total_output_value AS SUM(production.output_value) COMMENT='Good output at sales price (USD)',
  production.total_scrap_cost AS SUM(production.scrap_cost) COMMENT='Scrap at standard cost (USD)',
  production.plan_attainment AS DIV0(SUM(production.good_qty), SUM(production.planned_qty)),
  quality.rejected_lots AS COUNT_IF(quality.usage_decision = 'R'), quality.inspection_lots AS COUNT(quality.inspection_date),
  quality.defect_rate AS DIV0(SUM(quality.defect_qty), SUM(quality.sample_qty)),
  machines.avg_health_score AS AVG(machines.health_score_f), machines.critical_machines AS COUNT_IF(machines.risk_level = 'Critical'),
  machines.machines_at_risk AS COUNT_IF(machines.risk_level <> 'Healthy'),
  machines.max_vibration AS MAX(machines.vib_recent),
  maint_orders.maintenance_cost AS SUM(maint_orders.mo_cost), maint_orders.breakdowns AS COUNT_IF(maint_orders.order_type = 'PM01'),
  maint_orders.maintenance_downtime_hours AS SUM(maint_orders.mo_downtime_hours),
  iot_quality.avg_line_vibration AS AVG(iot_quality.avg_vibration), iot_quality.avg_defect_rate AS AVG(iot_quality.defect_rate_f),
  raw_stock.total_stock_value AS SUM(raw_stock.stock_value), raw_stock.total_value_at_risk AS SUM(raw_stock.value_at_risk),
  raw_stock.stockouts AS COUNT_IF(raw_stock.on_hand_qty = 0),
  forecast.total_forecast_qty AS SUM(forecast.forecast_qty) WITH SYNONYMS=('forecast','predicted demand'),
  action_plan.total_capacity_gap AS SUM(action_plan.capacity_gap), action_plan.total_extra_shifts AS SUM(action_plan.extra_shifts),
  predictions.avg_failure_prob AS AVG(predictions.ml_failure_prob) WITH SYNONYMS=('failure probability','breakdown risk'),
  predictions.high_risk_machines AS COUNT_IF(predictions.ml_risk_band = 'High') WITH SYNONYMS=('machines likely to fail'),
  components.weakest_component_health AS MIN(components.component_health)
)
COMMENT='Snow Factory: SAP production, quality, maintenance and stock + IoT machine condition + ML failure predictions + forecast and action plan';

-- Quick checks
SELECT * FROM SEMANTIC_VIEW(DEMO.MANUFACTURING.MFG_SV DIMENSIONS plants.plant_name METRICS production.oee, production.scrap_rate WHERE production.prod_date >= DATEADD(day,-30,CURRENT_DATE())) ORDER BY 2;

CREATE OR REPLACE AGENT DEMO.MANUFACTURING.MFG_AGENT
COMMENT='Snow Factory CoWork: production, OEE, quality, maintenance (SAP) and IoT machine health'
PROFILE='{"display_name":"Snow Factory CoWork","color":"orange"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are Snow Factory's manufacturing operations copilot (CoWork) for plant managers, maintenance and quality engineers and production planners. Data combines SAP ERP (production confirmations, quality inspection lots, maintenance orders, stock) with non-SAP IoT machine telemetry. Lead with the direct answer and the key number, then 2-3 concise insights and one recommended action. Show OEE, availability, scrap and utilization as percentages. Currency USD with K/M suffixes. Mention when an answer combines SAP and IoT data. Use charts for trends and comparisons."
  orchestration: "Use the manufacturing analytics tool for every question about plants, lines, OEE, output, scrap, downtime, quality, inspection lots, machines, IoT vibration/temperature, machine health, maintenance orders, raw material stock, forecast and the production action plan. Default time range for production questions is the last 30 days unless specified. For 'what should I do' questions use the action plan priority URGENT first and machine risk level Critical first. For 'which machines will fail' or predictive maintenance questions use the ML predictions (failure probability, risk band, drivers) and the components table for which part is at risk."
  sample_questions:
    - question: "Which line has the lowest OEE in the last 30 days and why?"
    - question: "Which machines are at risk and when was their last preventive maintenance?"
    - question: "Is there a link between vibration and defect rate on the Izmir machining line?"
    - question: "Which lines are over capacity in the next 30 days?"
    - question: "Which machines will fail in the next 7 days and which component is at risk?"
    - question: "Which raw materials are out of stock or critical by plant?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: mfg_analytics
      description: "Snow Factory manufacturing data: SAP production confirmations (OEE, output, scrap, downtime) by plant, line, material and day; SAP QM inspection lots; SAP PM maintenance orders; IoT machine health (vibration, temperature, failure probability); IoT vs quality per line and day; ML 7-day breakdown predictions per machine with SHAP drivers and component health; raw material stock; 90-day output forecast; 30-day production action plan."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  mfg_analytics:
    semantic_view: DEMO.MANUFACTURING.MFG_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.MANUFACTURING.MFG_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which machines are critical and what is their vibration?"}]}]}') AS resp;


-- >>>>>>>>>>>>>>>>>>>> 08_predictive_maintenance.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Factory manufacturing demo — 08: predictive maintenance data
-- Training data for the failure model: daily IoT condition features per machine (non-SAP) labelled with
-- SAP PM01 breakdown orders (SAP_AUFK). Sensors drift upward in the 3-14 days before most breakdowns;
-- some breakdowns have no warning and some drift episodes end without failure, so the problem is realistic.
-- The notebook manufacturing/Machine Learning/mfg_predictive_maintenance.ipynb trains, registers and scores the model.

USE SCHEMA DEMO.MANUFACTURING;

-- Daily IoT condition features, 2024-01-01 .. yesterday (48 machines x ~1,060 days)
CREATE OR REPLACE TABLE IOT_DAILY_FEATURES COMMENT='Daily IoT condition features per machine (aggregated edge telemetry)' AS
WITH d AS (
 SELECT e.EQUIPMENT_ID, e.EQUNR, e.EQTYP, e.WERKS, e.LINE_ID, e.BAUJJ, e.TEMP_LIMIT_C, k.DATE_DAY, k.DOW, k.HOLIDAY, k.IS_SHUTDOWN,
  CASE e.EQTYP WHEN 'CNC Machining Center' THEN 48 WHEN 'CNC Lathe' THEN 46 WHEN 'Hydraulic Press' THEN 55 WHEN 'Robotic Welder' THEN 62 WHEN 'Paint Robot' THEN 30 WHEN 'Assembly Cell' THEN 35 ELSE 32 END AS t0,
  CASE e.EQTYP WHEN 'CNC Machining Center' THEN 1.8 WHEN 'CNC Lathe' THEN 2.0 WHEN 'Hydraulic Press' THEN 3.0 WHEN 'Robotic Welder' THEN 1.5 WHEN 'Paint Robot' THEN 0.8 WHEN 'Assembly Cell' THEN 1.0 ELSE 0.9 END AS v0,
  CASE e.EQTYP WHEN 'CNC Machining Center' THEN 22 WHEN 'CNC Lathe' THEN 18 WHEN 'Hydraulic Press' THEN 75 WHEN 'Robotic Welder' THEN 12 WHEN 'Paint Robot' THEN 8 WHEN 'Assembly Cell' THEN 5 ELSE 4 END AS kw0,
  0 AS _x
 FROM SAP_EQUI e JOIN CALENDAR k ON k.DATE_DAY BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())),
-- days until the next SAP breakdown (PM01) and since the last preventive maintenance (PM02)
ftf AS (SELECT d.EQUNR, d.DATE_DAY, MIN(DATEDIFF(day, d.DATE_DAY, a.GSTRP)) days_to_fail FROM d
        JOIN SAP_AUFK a ON a.EQUNR=d.EQUNR AND a.AUART='PM01' AND a.GSTRP > d.DATE_DAY GROUP BY 1,2),
fpm AS (SELECT d.EQUNR, d.DATE_DAY, MIN(DATEDIFF(day, a.GSTRP, d.DATE_DAY)) days_since_pm FROM d
        JOIN SAP_AUFK a ON a.EQUNR=d.EQUNR AND a.AUART='PM02' AND a.GSTRP <= d.DATE_DAY GROUP BY 1,2),
d2 AS (SELECT d.*, ftf.days_to_fail, fpm.days_since_pm FROM d
       LEFT JOIN ftf ON ftf.EQUNR=d.EQUNR AND ftf.DATE_DAY=d.DATE_DAY LEFT JOIN fpm ON fpm.EQUNR=d.EQUNR AND fpm.DATE_DAY=d.DATE_DAY),
r AS (
 SELECT d2.*,
  -- warning horizon per failure: ~80% of breakdowns show a 3-14 day precursor (hash keeps it stable per failure)
  IFF(MOD(ABS(HASH(EQUNR, DATEADD(day, days_to_fail, DATE_DAY))), 10) < 8, 3 + MOD(ABS(HASH(EQUNR, DATEADD(day, days_to_fail, DATE_DAY), 'h')), 12), 0) AS horizon,
  -- false-alarm drift episodes (~4% of days) and the three machines degrading right now
  IFF(MOD(ABS(HASH(EQUNR, DATE_TRUNC('week', DATE_DAY))), 100) < 4, 0.35, 0) AS noise_drift,
  CASE WHEN EQUIPMENT_ID = 5 THEN GREATEST(0, 1 - DATEDIFF(day, DATE_DAY, CURRENT_DATE())/30)
       WHEN EQUIPMENT_ID IN (26, 42) THEN GREATEST(0, 1 - DATEDIFF(day, DATE_DAY, CURRENT_DATE())/14) ELSE 0 END AS current_deg
 FROM d2),
s AS (
 SELECT r.*,
  GREATEST(current_deg, noise_drift, COALESCE(IFF(horizon > 0 AND days_to_fail <= horizon, 1 - days_to_fail/(horizon + 1), 0), 0)) AS drift,
  CASE WHEN IS_SHUTDOWN OR DOW = 7 THEN 0 WHEN HOLIDAY IS NOT NULL THEN 6 WHEN DOW = 6 THEN 8 ELSE 22 END AS run_h
 FROM r)
SELECT EQUIPMENT_ID, EQUNR, EQTYP, WERKS, LINE_ID, DATE_DAY,
 run_h AS RUN_HOURS,
 ROUND(IFF(run_h = 0, 0.2, v0*(0.9+UNIFORM(0,20,RANDOM())/100) * (1 + drift*1.8) + LEAST(1, COALESCE(days_since_pm,0)/120)*0.3), 2) AS VIB_AVG,
 ROUND(IFF(run_h = 0, 0.4, v0*(1.3+UNIFORM(0,40,RANDOM())/100) * (1 + drift*2.4)), 2) AS VIB_MAX,
 ROUND(IFF(run_h = 0, 24, t0*(0.96+UNIFORM(0,8,RANDOM())/100) + drift*14), 1) AS TEMP_AVG,
 ROUND(IFF(run_h = 0, 25, t0*(1.06+UNIFORM(0,8,RANDOM())/100) + drift*20), 1) AS TEMP_MAX,
 ROUND(IFF(run_h = 0, 1, kw0*(0.92+UNIFORM(0,16,RANDOM())/100) * (1 + drift*0.15)), 1) AS POWER_AVG,
 IFF(run_h = 0, 0, UNIFORM(0,2,RANDOM()) + ROUND(drift*UNIFORM(0,6,RANDOM()))) AS STOPS,
 COALESCE(days_since_pm, DATEDIFF(day,'2024-01-01',DATE_DAY)) AS DAYS_SINCE_PM,
 YEAR(DATE_DAY) - BAUJJ AS MACHINE_AGE_YEARS,
 days_to_fail AS DAYS_TO_FAILURE,
 IFF(days_to_fail BETWEEN 1 AND 7, 1, 0) AS FAIL_NEXT_7D
FROM s;

-- Training set: running days only, plus 7-day trend features (change vs the previous week)
CREATE OR REPLACE VIEW PDM_TRAINING_SET COMMENT='Feature + label set for the failure model (IoT features, SAP labels)' AS
SELECT f.EQUIPMENT_ID, f.EQUNR, f.EQTYP, f.WERKS, f.LINE_ID, f.DATE_DAY,
 f.VIB_AVG, f.VIB_MAX, f.TEMP_AVG, f.TEMP_MAX, f.POWER_AVG, f.STOPS, f.DAYS_SINCE_PM, f.MACHINE_AGE_YEARS,
 ROUND(f.VIB_AVG - AVG(f.VIB_AVG) OVER (PARTITION BY f.EQUNR ORDER BY f.DATE_DAY ROWS BETWEEN 14 PRECEDING AND 7 PRECEDING), 3) AS VIB_TREND_7D,
 ROUND(f.TEMP_AVG - AVG(f.TEMP_AVG) OVER (PARTITION BY f.EQUNR ORDER BY f.DATE_DAY ROWS BETWEEN 14 PRECEDING AND 7 PRECEDING), 2) AS TEMP_TREND_7D,
 SUM(f.STOPS) OVER (PARTITION BY f.EQUNR ORDER BY f.DATE_DAY ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS STOPS_7D,
 ROUND(f.VIB_AVG / NULLIF(AVG(f.VIB_AVG) OVER (PARTITION BY f.EQTYP), 0), 3) AS VIB_RATIO_TYPE,
 ROUND(f.TEMP_MAX / NULLIF(e.TEMP_LIMIT_C, 0), 3) AS TEMP_LIMIT_RATIO,
 f.DAYS_TO_FAILURE, f.FAIL_NEXT_7D
FROM IOT_DAILY_FEATURES f JOIN SAP_EQUI e ON e.EQUNR = f.EQUNR
WHERE f.RUN_HOURS > 0;

-- Components per machine type with their position in the 3D model (unit cube coordinates) and the sensor feature that drives them
CREATE OR REPLACE TABLE EQUIPMENT_COMPONENTS COMMENT='Machine components (SAP sub-equipment) with 3D hotspot positions and driving sensor feature' AS
SELECT e.EQUIPMENT_ID, e.EQUNR, e.EQTYP, c.* FROM SAP_EQUI e JOIN (SELECT * FROM VALUES
 ('CNC Machining Center','C1','Spindle bearing','VIB',0.0,1.25,0.3,0.40),('CNC Machining Center','C2','Spindle motor','TEMP',0.0,1.75,0.3,0.25),('CNC Machining Center','C3','Ball screw / axis drive','STOPS',0.6,0.9,0.0,0.15),('CNC Machining Center','C4','Coolant pump','POWER',-0.8,0.35,-0.4,0.10),('CNC Machining Center','C5','Tool changer','STOPS',-0.6,1.4,0.2,0.10),
 ('CNC Lathe','C1','Main spindle bearing','VIB',-0.6,1.05,0.0,0.40),('CNC Lathe','C2','Spindle motor','TEMP',-0.9,1.05,-0.3,0.25),('CNC Lathe','C3','Turret drive','STOPS',0.3,1.2,0.25,0.15),('CNC Lathe','C4','Hydraulic chuck','POWER',-0.35,1.05,0.0,0.10),('CNC Lathe','C5','Coolant pump','POWER',0.8,0.35,-0.3,0.10),
 ('Hydraulic Press','C1','Hydraulic pump','POWER',-0.85,0.45,0.0,0.30),('Hydraulic Press','C2','Main cylinder seals','VIB',0.0,1.9,0.0,0.30),('Hydraulic Press','C3','Slide guide bearings','VIB',0.55,1.25,0.0,0.20),('Hydraulic Press','C4','Oil cooler','TEMP',0.85,0.45,0.3,0.10),('Hydraulic Press','C5','Main motor','TEMP',-0.85,0.95,0.0,0.10),
 ('Robotic Welder','C1','Axis 2 gearbox','VIB',0.0,0.95,0.0,0.35),('Robotic Welder','C2','Servo motor axis 3','TEMP',0.35,1.45,0.0,0.25),('Robotic Welder','C3','Wire feeder','STOPS',-0.5,0.5,0.4,0.15),('Robotic Welder','C4','Welding torch','TEMP',0.85,1.25,0.0,0.15),('Robotic Welder','C5','Base bearing','VIB',0.0,0.3,0.0,0.10),
 ('Paint Robot','C1','Wrist gearbox','VIB',0.75,1.3,0.0,0.30),('Paint Robot','C2','Paint pump','POWER',-0.5,0.5,0.4,0.25),('Paint Robot','C3','Servo motor axis 1','TEMP',0.0,0.5,0.0,0.25),('Paint Robot','C4','Atomizer bell','STOPS',0.95,1.1,0.0,0.20),
 ('Assembly Cell','C1','Conveyor drive','VIB',0.0,0.55,0.0,0.35),('Assembly Cell','C2','Press-fit station','POWER',-0.5,1.0,0.0,0.25),('Assembly Cell','C3','Screwdriver spindles','STOPS',0.5,1.0,0.0,0.25),('Assembly Cell','C4','Control cabinet','TEMP',0.9,0.8,-0.4,0.15),
 ('End-of-Line Test Bench','C1','Test motor','TEMP',-0.4,0.95,0.0,0.35),('End-of-Line Test Bench','C2','Load bearing','VIB',0.2,0.95,0.0,0.35),('End-of-Line Test Bench','C3','Hydraulic test unit','POWER',0.75,0.5,0.3,0.30)
 AS t(EQTYP_K, COMPONENT_ID, COMPONENT_NAME, DRIVER, POS_X, POS_Y, POS_Z, BASE_WEIGHT)) c ON c.EQTYP_K = e.EQTYP;

SELECT COUNT(*) rows_, SUM(FAIL_NEXT_7D) positives, ROUND(AVG(FAIL_NEXT_7D),4) pos_rate FROM PDM_TRAINING_SET;

-- ---------------------------------------------------------------------------------------------
-- After the notebook has trained and registered MFG_FAILURE_MODEL (V1), the model can be called from plain SQL,
-- e.g. for a daily scoring task. Output tables written by the notebook: PDM_PREDICTIONS, PDM_COMPONENT_HEALTH,
-- PDM_RISK_HISTORY, PDM_MODEL_METRICS, PDM_FEATURE_IMPORTANCE.
WITH f AS (SELECT * FROM DEMO.MANUFACTURING.PDM_TRAINING_SET WHERE DATE_DAY = (SELECT MAX(DATE_DAY) FROM DEMO.MANUFACTURING.PDM_TRAINING_SET))
SELECT f.EQUNR, ROUND(MODEL(DEMO.MANUFACTURING.MFG_FAILURE_MODEL, V1)!PREDICT_PROBA(
  f.VIB_AVG, f.VIB_MAX, f.TEMP_AVG, f.TEMP_MAX, f.POWER_AVG, f.STOPS, f.DAYS_SINCE_PM, f.MACHINE_AGE_YEARS,
  f.VIB_TREND_7D, f.TEMP_TREND_7D, f.STOPS_7D, f.VIB_RATIO_TYPE, f.TEMP_LIMIT_RATIO):output_feature_1::FLOAT, 4) AS FAILURE_PROB_7D
FROM f ORDER BY FAILURE_PROB_7D DESC;
