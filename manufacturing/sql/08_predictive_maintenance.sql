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
