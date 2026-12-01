-- Snow Shop product analytics demo — 06: forecasting, LTV prediction, marketing budget + checkout capacity plan
-- Same SQL as "Product Analytics/Machine Learning/snow_shop_forecasting.ipynb".
-- Multi-series SNOWFLAKE.ML.FORECAST per region × platform for daily orders and revenue,
-- with weekend / shopping-event / campaign features (all known in advance from CALENDAR + CAMPAIGNS).
-- Model inputs are fully qualified: ML.FORECAST resolves INPUT_DATA outside the script's USE SCHEMA.
USE SCHEMA DEMO.PRODUCT_ANALYTICS;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT k.region || ' | ' || k.platform AS series, k.kpi_date::TIMESTAMP_NTZ AS ts,
       SUM(k.orders)::FLOAT AS orders, SUM(k.revenue_usd)::FLOAT AS revenue,
       MAX(IFF(k.is_weekend, 1, 0)) AS is_weekend, MAX(c.event_mult) AS event_mult,
       MAX(IFF(k.campaign_name IS NOT NULL, 1, 0)) AS campaign_active
FROM V_DAILY_KPIS_ENRICHED k JOIN CALENDAR c ON c.cal_date = k.kpi_date
WHERE k.kpi_date >= '2025-03-01'   -- skip the launch ramp of the synthetic user base
GROUP BY 1, 2;

CREATE OR REPLACE VIEW FCST_TRAIN_ORD AS SELECT series, ts, orders, is_weekend, event_mult, campaign_active FROM FCST_TRAIN;
CREATE OR REPLACE VIEW FCST_TRAIN_REV AS SELECT series, ts, revenue, is_weekend, event_mult, campaign_active FROM FCST_TRAIN;

-- Backtest: train until 60 days ago, score the held-out 60 days (orders)
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN_ORD WHERE ts < DATEADD(day, -60, CURRENT_DATE());
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST DEMO.PRODUCT_ANALYTICS.SHOP_ORDERS_BT(
  INPUT_DATA => TABLE(DEMO.PRODUCT_ANALYTICS.FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'ORDERS');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(DEMO.PRODUCT_ANALYTICS.SHOP_ORDERS_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, event_mult, campaign_active FROM DEMO.PRODUCT_ANALYTICS.FCST_TRAIN_ORD WHERE ts >= DATEADD(day, -60, CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.orders AS actual FROM f JOIN FCST_TRAIN_ORD t ON t.series = f.series AND t.ts = f.ts;

SELECT series, ROUND(100 * AVG(ABS(forecast - actual) / NULLIF(actual, 0)), 1) mape_pct,
       ROUND(100 * SUM(ABS(forecast - actual)) / SUM(actual), 1) wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production models on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST DEMO.PRODUCT_ANALYTICS.SHOP_ORDERS_MODEL(
  INPUT_DATA => TABLE(DEMO.PRODUCT_ANALYTICS.FCST_TRAIN_ORD), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'ORDERS',
  CONFIG_OBJECT => {'on_error': 'skip'});
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST DEMO.PRODUCT_ANALYTICS.SHOP_REVENUE_MODEL(
  INPUT_DATA => TABLE(DEMO.PRODUCT_ANALYTICS.FCST_TRAIN_REV), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'REVENUE',
  CONFIG_OBJECT => {'on_error': 'skip'});

-- Known future features for the next 90 days (calendar events + campaign plan)
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.cal_date::TIMESTAMP_NTZ AS ts, IFF(c.is_weekend, 1, 0) AS is_weekend, c.event_mult,
       IFF(m.cal_date IS NOT NULL, 1, 0) AS campaign_active
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN CALENDAR c ON c.cal_date > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.cal_date <= DATEADD(day, 90, (SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN CAMPAIGN_DAILY m ON m.cal_date = c.cal_date;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
WITH o AS (SELECT series::STRING series, ts::DATE dt, forecast, lower_bound, upper_bound
           FROM TABLE(DEMO.PRODUCT_ANALYTICS.SHOP_ORDERS_MODEL!FORECAST(INPUT_DATA => TABLE(DEMO.PRODUCT_ANALYTICS.FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'))),
     r AS (SELECT series::STRING series, ts::DATE dt, forecast, lower_bound, upper_bound
           FROM TABLE(DEMO.PRODUCT_ANALYTICS.SHOP_REVENUE_MODEL!FORECAST(INPUT_DATA => TABLE(DEMO.PRODUCT_ANALYTICS.FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT o.series, SPLIT_PART(o.series, ' | ', 1) AS region, SPLIT_PART(o.series, ' | ', 2) AS platform, o.dt AS forecast_date,
       ROUND(GREATEST(o.forecast, 0)) AS forecast_orders, ROUND(GREATEST(o.lower_bound, 0)) AS orders_lower, ROUND(o.upper_bound) AS orders_upper,
       ROUND(GREATEST(r.forecast, 0), 2) AS forecast_revenue_usd, ROUND(GREATEST(r.lower_bound, 0), 2) AS revenue_lower, ROUND(r.upper_bound, 2) AS revenue_upper
FROM o JOIN r ON r.series = o.series AND r.dt = o.dt;

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score, 4) score, feature_type FROM TABLE(DEMO.PRODUCT_ANALYTICS.SHOP_ORDERS_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- LTV prediction: D180 / D30 multiplier learned on mature cohorts (≥ 180 days), applied to every segment
CREATE OR REPLACE TABLE LTV_PREDICTIONS COMMENT = 'Predicted 180-day revenue per user per channel × country × platform vs CAC' AS
WITH seg AS (
  SELECT channel_id, country_code, platform, COUNT(*) users, AVG(cac_usd) avg_cac,
         AVG(IFF(age_days > 30, rev_d30, NULL)) ltv_d30,
         AVG(IFF(age_days >= 180, revenue_usd, NULL)) ltv_d180_actual,
         AVG(IFF(age_days >= 180, rev_d30, NULL)) ltv_d30_mature
  FROM USER_SUMMARY GROUP BY ALL),
mult AS (SELECT channel_id, SUM(ltv_d180_actual * users) / NULLIF(SUM(ltv_d30_mature * users), 0) m180 FROM seg GROUP BY 1)
SELECT s.channel_id, n.channel_name, s.country_code, s.platform, s.users,
       ROUND(s.avg_cac, 2) cac_usd, ROUND(s.ltv_d30, 2) ltv_d30_usd, ROUND(m.m180, 2) ltv_multiplier_d180,
       ROUND(s.ltv_d30 * m.m180, 2) predicted_ltv_d180_usd,
       -- contribution margin ≈ 35% of revenue
       ROUND(DIV0(s.ltv_d30 * m.m180 * 0.35, s.avg_cac), 2) predicted_margin_roas_d180,
       ROUND(s.ltv_d30 * m.m180 * 0.35 - s.avg_cac, 2) predicted_margin_per_user_usd
FROM seg s JOIN mult m USING (channel_id) JOIN CHANNELS n ON n.channel_id = s.channel_id;

-- Marketing budget plan per paid channel × country (last 30 days of spend)
CREATE OR REPLACE TABLE MARKETING_BUDGET_PLAN COMMENT = 'Recommended daily budget per paid channel × country from predicted 180-day margin ROAS' AS
WITH recent AS (SELECT channel_id, country_code, SUM(spend_usd) / 30 daily_spend, SUM(signups) / 30 daily_signups
                FROM MARKETING_DAILY WHERE mkt_date >= DATEADD(day, -30, CURRENT_DATE()) GROUP BY 1, 2),
c AS (
  SELECT l.channel_name, r.country_code, ROUND(r.daily_spend, 2) current_daily_spend_usd, ROUND(r.daily_signups) daily_signups,
         ROUND(SUM(l.predicted_ltv_d180_usd * l.users) / SUM(l.users), 2) predicted_ltv_d180_usd,
         ROUND(SUM(l.cac_usd * l.users) / SUM(l.users), 2) cac_usd,
         ROUND(SUM(l.predicted_margin_roas_d180 * l.users) / SUM(l.users), 2) margin_roas_d180
  FROM recent r JOIN LTV_PREDICTIONS l ON l.channel_id = r.channel_id AND l.country_code = r.country_code
  GROUP BY ALL)
SELECT c.*,
       CASE WHEN margin_roas_d180 >= 1.6 THEN 'SCALE UP' WHEN margin_roas_d180 >= 1.0 THEN 'MAINTAIN' ELSE 'CUT' END recommendation,
       ROUND(current_daily_spend_usd * CASE WHEN margin_roas_d180 >= 1.6 THEN 1.3 WHEN margin_roas_d180 >= 1.0 THEN 1.0 ELSE 0.5 END, 2) recommended_daily_spend_usd
FROM c;

-- Checkout capacity plan: forecast peak day (tomorrow → +30 days, point forecast + 15% safety) per region vs current capacity.
-- PLATFORM_SERVICES.PEAK_RPS_7D is the peak-hour load of a typical (median) day, so it is scaled by peak orders / median daily orders.
CREATE OR REPLACE TABLE CAPACITY_PLAN COMMENT = 'Checkout / payments / cart capacity needed for the forecast peak day per region' AS
WITH f AS (SELECT region, forecast_date, SUM(forecast_orders) orders FROM FORECAST_RESULTS
           WHERE forecast_date > CURRENT_DATE() AND forecast_date <= DATEADD(day, 30, CURRENT_DATE()) GROUP BY 1, 2),
pk AS (SELECT region, MAX_BY(forecast_date, orders) peak_date, MAX(orders) peak_orders, ROUND(MAX(orders) * 1.15) peak_orders_safe FROM f GROUP BY 1),
base AS (SELECT region, MEDIAN(orders) median_orders FROM (SELECT d.kpi_date, c.region, SUM(d.orders) orders FROM DAILY_KPIS d JOIN COUNTRIES c USING (country_code)
          WHERE d.kpi_date >= DATEADD(day, -28, CURRENT_DATE()) GROUP BY 1, 2) GROUP BY 1),
x AS (SELECT s.*, pk.peak_date, pk.peak_orders, pk.peak_orders_safe, ROUND(b.median_orders) median_daily_orders,
             s.peak_rps_7d * pk.peak_orders_safe / NULLIF(b.median_orders, 0) AS req
      FROM PLATFORM_SERVICES s JOIN pk USING (region) JOIN base b USING (region)
      WHERE s.service_name IN ('Checkout', 'Payments', 'Cart'))
SELECT region, service_name, capacity_rps, peak_rps_7d AS typical_peak_rps, peak_date, peak_orders, peak_orders_safe, median_daily_orders,
       ROUND(req) AS required_rps, ROUND(100 * req / capacity_rps, 1) AS peak_utilisation_pct,
       CASE WHEN req / capacity_rps >= 1 THEN 'URGENT - scale before peak' WHEN req / capacity_rps >= 0.8 THEN 'SOON - add headroom' ELSE 'OK' END AS recommendation,
       GREATEST(0, CEIL((req / 0.75 - capacity_rps) / (capacity_rps / node_count))) AS extra_nodes
FROM x;

SELECT recommendation, COUNT(*) FROM CAPACITY_PLAN GROUP BY 1
UNION ALL SELECT 'budget: ' || recommendation, COUNT(*) FROM MARKETING_BUDGET_PLAN GROUP BY 1;
