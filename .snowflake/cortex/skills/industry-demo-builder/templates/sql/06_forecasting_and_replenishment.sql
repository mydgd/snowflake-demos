-- Snow Mart retail demo — 06: forecasting & replenishment (same SQL as retail/Machine Learning/retail_forecasting.ipynb)
-- Multi-series SNOWFLAKE.ML.FORECAST per region x category with weekend / holiday / promo / temperature features.

USE SCHEMA DEMO.RETAIL;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT s.region || ' | ' || s.category AS series, s.date_day::TIMESTAMP_NTZ AS ts, SUM(s.units_sold)::FLOAT AS units,
  MAX(IFF(c.is_weekend,1,0)) AS is_weekend, MAX(IFF(c.holiday IS NOT NULL,1,0)) AS is_holiday,
  MAX(s.discount_pct) AS promo_discount, MAX(c.avg_temp_c) AS temp_c
FROM V_SALES_ENRICHED s JOIN CALENDAR c ON c.date_day = s.date_day
GROUP BY 1,2;

-- Backtest: train until 60 days ago, score the held-out 60 days
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST RETAIL_DEMAND_BT(
  INPUT_DATA => TABLE(FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'UNITS');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(RETAIL_DEMAND_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_holiday, promo_discount, temp_c FROM FCST_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.units actual FROM f JOIN FCST_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT SPLIT_PART(series,' | ',2) category, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) AS mape_pct,
  ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) AS wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production model on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST RETAIL_DEMAND_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'UNITS',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features for the next 90 days
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend, IFF(c.holiday IS NOT NULL,1,0) is_holiday,
  COALESCE(MAX(p.discount_pct),0) promo_discount, c.avg_temp_c temp_c
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN PROMOTIONS p ON p.category = SPLIT_PART(sr.series,' | ',2) AND c.date_day BETWEEN p.start_date AND p.end_date
GROUP BY 1,2,3,4,6;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
SELECT series::STRING series, SPLIT_PART(series::STRING,' | ',1) region, SPLIT_PART(series::STRING,' | ',2) category, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),1) forecast_units, ROUND(GREATEST(lower_bound,0),1) lower_bound, ROUND(upper_bound,1) upper_bound
FROM TABLE(RETAIL_DEMAND_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(RETAIL_DEMAND_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- Forecast-driven replenishment plan per store x SKU
CREATE OR REPLACE TABLE REPLENISHMENT_PLAN AS
WITH mix AS (
  SELECT store_id, product_id, region, category, SUM(units_sold) u,
    RATIO_TO_REPORT(SUM(units_sold)) OVER (PARTITION BY region, category) share
  FROM V_SALES_ENRICHED WHERE date_day >= DATEADD(day,-56,CURRENT_DATE()) GROUP BY 1,2,3,4),
fc AS (SELECT region, category, SUM(forecast_units)/COUNT(DISTINCT forecast_date) daily_fc,
        SUM(IFF(forecast_date <= DATEADD(day,30,CURRENT_DATE()), forecast_units, 0)) fc_30d FROM FORECAST_RESULTS GROUP BY 1,2)
SELECT v.store_id, v.store_name, v.region, v.product_id, v.sku, v.product_name, v.category, v.supplier, v.lead_time_days,
  v.on_hand_units, v.on_order_units, ROUND(m.share*fc.daily_fc,2) forecast_daily_units, ROUND(m.share*fc.fc_30d) forecast_30d_units,
  ROUND(DIV0(v.on_hand_units, m.share*fc.daily_fc),1) days_until_stockout,
  DATEADD(day, LEAST(365,FLOOR(DIV0(v.on_hand_units, m.share*fc.daily_fc))), CURRENT_DATE()) projected_stockout_date,
  GREATEST(0, ROUND(m.share*fc.daily_fc*(v.lead_time_days+14) + v.safety_stock - v.on_hand_units - v.on_order_units)) recommended_order_qty,
  CASE WHEN DIV0(v.on_hand_units, m.share*fc.daily_fc) < v.lead_time_days THEN 'URGENT' WHEN DIV0(v.on_hand_units, m.share*fc.daily_fc) < v.lead_time_days+7 THEN 'SOON' ELSE 'OK' END priority
FROM V_INVENTORY_STATUS v JOIN mix m ON m.store_id=v.store_id AND m.product_id=v.product_id
JOIN fc ON fc.region=m.region AND fc.category=m.category;

SELECT priority, COUNT(*) skus, SUM(recommended_order_qty) units_to_order FROM REPLENISHMENT_PLAN GROUP BY 1 ORDER BY 1 DESC;
