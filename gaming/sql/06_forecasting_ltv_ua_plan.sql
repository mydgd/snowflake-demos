-- Snow Studios mobile gaming demo — 06: forecasting, LTV prediction, UA budget plan
-- Same SQL as gaming/Machine Learning/gaming_forecasting.ipynb.
-- Multi-series SNOWFLAKE.ML.FORECAST per region × title for DAU and revenue with weekend / holiday / live-ops features.
USE SCHEMA DEMO.MOBILE_GAMING;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT k.region || ' | ' || k.title_name AS series, k.kpi_date::TIMESTAMP_NTZ AS ts,
       SUM(k.dau)::FLOAT AS dau, SUM(k.total_revenue_usd)::FLOAT AS revenue,
       MAX(IFF(k.is_weekend,1,0)) AS is_weekend, MAX(IFF(k.holiday IS NOT NULL,1,0)) AS is_holiday,
       MAX(IFF(k.liveops_event IS NOT NULL,1,0)) AS liveops_active
FROM V_DAILY_KPIS_ENRICHED k
WHERE k.kpi_date >= '2025-03-01'   -- skip the launch ramp of the synthetic panel
GROUP BY 1,2;

CREATE OR REPLACE VIEW FCST_TRAIN_DAU AS SELECT series, ts, dau, is_weekend, is_holiday, liveops_active FROM FCST_TRAIN;
CREATE OR REPLACE VIEW FCST_TRAIN_REV AS SELECT series, ts, revenue, is_weekend, is_holiday, liveops_active FROM FCST_TRAIN;

-- Backtest: train until 60 days ago, score the held-out 60 days (DAU)
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN_DAU WHERE ts < DATEADD(day,-60,CURRENT_DATE());
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST GAMING_DAU_BT(
  INPUT_DATA => TABLE(FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'DAU');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(GAMING_DAU_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_holiday, liveops_active FROM FCST_TRAIN_DAU WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.dau AS actual FROM f JOIN FCST_TRAIN_DAU t ON t.series = f.series AND t.ts = f.ts;

SELECT SPLIT_PART(series,' | ',2) title, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) mape_pct,
       ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production models on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST GAMING_DAU_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN_DAU), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'DAU',
  CONFIG_OBJECT => {'on_error':'skip'});
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST GAMING_REVENUE_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN_REV), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'REVENUE',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features for the next 90 days (calendar + live-ops plan)
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.cal_date::TIMESTAMP_NTZ AS ts, IFF(c.is_weekend,1,0) AS is_weekend, IFF(c.holiday IS NOT NULL,1,0) AS is_holiday,
       IFF(MAX(l.event_name) IS NOT NULL,1,0) AS liveops_active
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN TITLES t ON t.title_name = SPLIT_PART(sr.series,' | ',2)
JOIN CALENDAR c ON c.cal_date > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.cal_date <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN LIVEOPS_DAILY l ON l.title_id = t.title_id AND l.cal_date = c.cal_date
GROUP BY 1,2,3,4;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
WITH d AS (SELECT series::STRING series, ts::DATE dt, forecast, lower_bound, upper_bound
           FROM TABLE(GAMING_DAU_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'))),
     r AS (SELECT series::STRING series, ts::DATE dt, forecast, lower_bound, upper_bound
           FROM TABLE(GAMING_REVENUE_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT d.series, SPLIT_PART(d.series,' | ',1) AS region, SPLIT_PART(d.series,' | ',2) AS title_name, d.dt AS forecast_date,
       ROUND(GREATEST(d.forecast,0)) AS forecast_dau, ROUND(GREATEST(d.lower_bound,0)) AS dau_lower, ROUND(d.upper_bound) AS dau_upper,
       ROUND(GREATEST(r.forecast,0),2) AS forecast_revenue_usd, ROUND(GREATEST(r.lower_bound,0),2) AS revenue_lower, ROUND(r.upper_bound,2) AS revenue_upper
FROM d JOIN r ON r.series = d.series AND r.dt = d.dt;

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(GAMING_DAU_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- LTV prediction: D180 / D7 multiplier learned on mature cohorts (≥180 days), applied to every segment
CREATE OR REPLACE TABLE LTV_PREDICTIONS COMMENT = 'Predicted D180 LTV per title × network × country × platform vs CPI' AS
WITH seg AS (
  SELECT title_id, network_id, country_code, platform,
         COUNT(*) players, AVG(cpi_usd) avg_cpi,
         AVG(rev_d7) ltv_d7, AVG(IFF(age_days > 30, rev_d30, NULL)) ltv_d30,
         AVG(IFF(age_days >= 180, ltv_to_date_usd, NULL)) ltv_d180_actual,
         AVG(IFF(age_days >= 180, rev_d7, NULL)) ltv_d7_mature
  FROM PLAYER_SUMMARY GROUP BY ALL),
mult AS (SELECT title_id, network_id, SUM(ltv_d180_actual*players)/NULLIF(SUM(ltv_d7_mature*players),0) m180 FROM seg GROUP BY 1,2)
SELECT s.title_id, t.title_name, s.network_id, n.network_name, s.country_code, s.platform, s.players,
       ROUND(s.avg_cpi,2) cpi_usd, ROUND(s.ltv_d7,3) ltv_d7_usd, ROUND(s.ltv_d30,3) ltv_d30_usd,
       ROUND(m.m180,2) ltv_multiplier_d180,
       ROUND(s.ltv_d7 * m.m180, 3) predicted_ltv_d180_usd,
       ROUND(DIV0(s.ltv_d7 * m.m180, s.avg_cpi), 2) predicted_roas_d180,
       ROUND(s.ltv_d7 * m.m180 - s.avg_cpi, 3) predicted_margin_per_user_usd
FROM seg s JOIN mult m USING (title_id, network_id)
JOIN TITLES t ON t.title_id = s.title_id JOIN UA_NETWORKS n ON n.network_id = s.network_id;

-- UA budget plan per campaign from predicted ROAS net of the 30% store fee (last 30 days of spend)
CREATE OR REPLACE TABLE UA_BUDGET_PLAN COMMENT = 'Recommended daily budget per paid campaign based on predicted D180 ROAS net of store fees' AS
WITH recent AS (SELECT campaign_id, SUM(spend_usd)/30 daily_spend, SUM(installs)/30 daily_installs
                FROM UA_DAILY WHERE ua_date >= DATEADD(day,-30,CURRENT_DATE()) GROUP BY 1),
c AS (
  SELECT c.campaign_id, c.campaign_name, l.network_name, l.title_name, c.country_code,
         ROUND(SUM(r.daily_spend),2) current_daily_spend_usd, ROUND(SUM(r.daily_installs)) daily_installs,
         ROUND(AVG(l.predicted_ltv_d180_usd),3) predicted_ltv_d180_usd, ROUND(AVG(l.cpi_usd),2) cpi_usd,
         ROUND(AVG(l.predicted_roas_d180),2) predicted_roas_d180,
         ROUND(AVG(l.predicted_roas_d180) * 0.7, 2) net_roas_d180   -- after 30% app-store fee
  FROM CAMPAIGNS c JOIN recent r USING (campaign_id)
  JOIN LTV_PREDICTIONS l ON l.title_id = c.title_id AND l.network_id = c.network_id AND l.country_code = c.country_code
  GROUP BY ALL)
SELECT c.*,
       CASE WHEN net_roas_d180 >= 2.0 THEN 'SCALE UP' WHEN net_roas_d180 >= 1.2 THEN 'MAINTAIN' ELSE 'CUT' END recommendation,
       ROUND(current_daily_spend_usd * CASE WHEN net_roas_d180 >= 2.0 THEN 1.3 WHEN net_roas_d180 >= 1.2 THEN 1.0 ELSE 0.5 END, 2) recommended_daily_spend_usd
FROM c;

SELECT recommendation, COUNT(*) campaigns, SUM(current_daily_spend_usd) current_spend, SUM(recommended_daily_spend_usd) new_spend
FROM UA_BUDGET_PLAN GROUP BY 1;
