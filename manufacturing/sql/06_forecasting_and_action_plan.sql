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
