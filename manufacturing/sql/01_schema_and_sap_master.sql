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
