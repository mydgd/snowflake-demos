-- Snow Bank retail banking demo — 06: forecasting & cash replenishment (same SQL as banking/Machine Learning/banking_forecasting.ipynb)
-- Model 1: ATM cash demand  — multi-series SNOWFLAKE.ML.FORECAST per region x ATM location type (20 series)
-- Model 2: product demand   — multi-series per product category (10 series), with policy rate + campaign features
-- Output: FORECAST_* tables + CASH_REPLENISHMENT_PLAN per ATM.

USE SCHEMA DEMO.BANKING;

-- ===== Model 1: ATM cash demand =====
CREATE OR REPLACE VIEW FCST_ATM_TRAIN AS
SELECT w.region || ' | ' || w.location_type AS series, w.date_day::TIMESTAMP_NTZ AS ts, SUM(w.cash_withdrawn_try)::FLOAT AS cash_try,
  MAX(IFF(c.is_weekend,1,0)) is_weekend, MAX(IFF(c.is_payday,1,0)) is_payday,
  MAX(IFF(c.holiday='Bayram Eve',1,0)) is_bayram_eve, MAX(IFF(c.holiday IN ('Ramazan Bayrami','Kurban Bayrami'),1,0)) is_bayram,
  MAX(IFF(c.holiday IS NOT NULL AND c.holiday NOT IN ('Bayram Eve','Ramazan Bayrami','Kurban Bayrami'),1,0)) is_holiday
FROM V_ATM_WITHDRAWALS_ENRICHED w JOIN CALENDAR c ON c.date_day=w.date_day
GROUP BY 1,2;

-- Backtest: train until 60 days ago, score the held-out 60 days
CREATE OR REPLACE VIEW FCST_ATM_TRAIN_BT AS SELECT * FROM FCST_ATM_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST ATM_CASH_BT(
  INPUT_DATA => TABLE(FCST_ATM_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'CASH_TRY');

CREATE OR REPLACE TABLE FORECAST_ATM_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(ATM_CASH_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_payday, is_bayram_eve, is_bayram, is_holiday FROM FCST_ATM_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.cash_try actual FROM f JOIN FCST_ATM_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT SPLIT_PART(series,' | ',2) location_type, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) mape_pct,
  ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) wape_pct
FROM FORECAST_ATM_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production model on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST ATM_CASH_MODEL(
  INPUT_DATA => TABLE(FCST_ATM_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'CASH_TRY',
  CONFIG_OBJECT => {'on_error':'skip'});

CREATE OR REPLACE VIEW FCST_ATM_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend, IFF(c.is_payday,1,0) is_payday,
  IFF(c.holiday='Bayram Eve',1,0) is_bayram_eve, IFF(c.holiday IN ('Ramazan Bayrami','Kurban Bayrami'),1,0) is_bayram,
  IFF(c.holiday IS NOT NULL AND c.holiday NOT IN ('Bayram Eve','Ramazan Bayrami','Kurban Bayrami'),1,0) is_holiday
FROM (SELECT DISTINCT series FROM FCST_ATM_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_ATM_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_ATM_TRAIN));

CREATE OR REPLACE TABLE FORECAST_ATM_RESULTS AS
SELECT series::STRING series, SPLIT_PART(series::STRING,' | ',1) region, SPLIT_PART(series::STRING,' | ',2) location_type, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),-2) forecast_cash_try, ROUND(GREATEST(lower_bound,0),-2) lower_bound, ROUND(upper_bound,-2) upper_bound
FROM TABLE(ATM_CASH_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_ATM_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

-- ===== Model 2: product demand (transactions per category) =====
CREATE OR REPLACE VIEW FCST_PRODUCT_TRAIN AS
SELECT e.category AS series, e.date_day::TIMESTAMP_NTZ ts, SUM(e.transactions)::FLOAT transactions,
  MAX(IFF(e.is_weekend,1,0)) is_weekend, MAX(IFF(e.is_payday,1,0)) is_payday, MAX(IFF(e.holiday IS NOT NULL,1,0)) is_holiday,
  MAX(e.campaign_uplift_pct) campaign_uplift, MAX(e.policy_rate_pct) policy_rate
FROM V_BANKING_ENRICHED e GROUP BY 1,2;

CREATE OR REPLACE VIEW FCST_PRODUCT_TRAIN_BT AS SELECT * FROM FCST_PRODUCT_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST PRODUCT_DEMAND_BT(
  INPUT_DATA => TABLE(FCST_PRODUCT_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'TRANSACTIONS');

CREATE OR REPLACE TABLE FORECAST_PRODUCT_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(PRODUCT_DEMAND_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_payday, is_holiday, campaign_uplift, policy_rate FROM FCST_PRODUCT_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.transactions actual FROM f JOIN FCST_PRODUCT_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT series category, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) mape_pct,
  ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) wape_pct
FROM FORECAST_PRODUCT_BACKTEST GROUP BY 1 ORDER BY wape_pct;

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST PRODUCT_DEMAND_MODEL(
  INPUT_DATA => TABLE(FCST_PRODUCT_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'TRANSACTIONS',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features: calendar, scheduled campaigns, current policy rate held flat
CREATE OR REPLACE VIEW FCST_PRODUCT_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend, IFF(c.is_payday,1,0) is_payday, IFF(c.holiday IS NOT NULL,1,0) is_holiday,
  COALESCE(MAX(cp.uplift_pct),0) campaign_uplift, c.policy_rate_pct policy_rate
FROM (SELECT DISTINCT series FROM FCST_PRODUCT_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_PRODUCT_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_PRODUCT_TRAIN))
LEFT JOIN CAMPAIGNS cp ON cp.category=sr.series AND c.date_day BETWEEN cp.start_date AND cp.end_date
GROUP BY 1,2,3,4,5,7;

CREATE OR REPLACE TABLE FORECAST_PRODUCT_RESULTS AS
SELECT series::STRING category, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),1) forecast_transactions, ROUND(GREATEST(lower_bound,0),1) lower_bound, ROUND(upper_bound,1) upper_bound
FROM TABLE(PRODUCT_DEMAND_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_PRODUCT_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT 'ATM_CASH' model, series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(ATM_CASH_MODEL!EXPLAIN_FEATURE_IMPORTANCE())
UNION ALL
SELECT 'PRODUCT_DEMAND', series::STRING, feature_name, ROUND(score,4), feature_type FROM TABLE(PRODUCT_DEMAND_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- ===== Forecast-driven cash replenishment plan per ATM =====
CREATE OR REPLACE TABLE CASH_REPLENISHMENT_PLAN AS
WITH mix AS (
  SELECT atm_id, region, location_type, SUM(cash_withdrawn_try) amt,
    RATIO_TO_REPORT(SUM(cash_withdrawn_try)) OVER (PARTITION BY region, location_type) share
  FROM V_ATM_WITHDRAWALS_ENRICHED WHERE date_day >= DATEADD(day,-28,CURRENT_DATE()) GROUP BY 1,2,3),
fc AS (SELECT region, location_type,
        SUM(IFF(forecast_date <= DATEADD(day,7,CURRENT_DATE()), forecast_cash_try,0))/7 daily_fc_7d,
        SUM(IFF(forecast_date <= DATEADD(day,30,CURRENT_DATE()), forecast_cash_try,0)) fc_30d
       FROM FORECAST_ATM_RESULTS GROUP BY 1,2)
SELECT v.atm_id, v.atm_code, v.location_type, v.branch_id, v.branch_name, v.city, v.region, v.lead_time_days,
  v.cash_capacity_try, v.current_cash_try, v.on_order_cash_try, v.cash_status,
  ROUND(m.share*fc.daily_fc_7d,-2) forecast_daily_cash_try, ROUND(m.share*fc.fc_30d,-3) forecast_30d_cash_try,
  ROUND(DIV0(v.current_cash_try, m.share*fc.daily_fc_7d),1) days_until_cash_out,
  DATEADD(day, LEAST(60,FLOOR(DIV0(v.current_cash_try, m.share*fc.daily_fc_7d))), CURRENT_DATE()) projected_cash_out_date,
  ROUND(GREATEST(0, LEAST(v.cash_capacity_try, m.share*fc.daily_fc_7d*(v.lead_time_days+4) + v.safety_cash_try) - v.current_cash_try - v.on_order_cash_try),-3) recommended_order_try,
  CASE WHEN DIV0(v.current_cash_try, m.share*fc.daily_fc_7d) < v.lead_time_days THEN 'URGENT'
       WHEN DIV0(v.current_cash_try, m.share*fc.daily_fc_7d) < v.lead_time_days+1 THEN 'SOON' ELSE 'OK' END priority,
  IFF(v.region IN ('Marmara','Aegean'),'Brinks Guvenlik','Loomis Nakit Tasima') cit_provider
FROM V_ATM_CASH_STATUS v JOIN mix m ON m.atm_id=v.atm_id
JOIN fc ON fc.region=m.region AND fc.location_type=m.location_type;

SELECT priority, COUNT(*) atms, SUM(recommended_order_try) cash_to_order_try FROM CASH_REPLENISHMENT_PLAN GROUP BY 1 ORDER BY 1 DESC;
