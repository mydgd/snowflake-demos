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
