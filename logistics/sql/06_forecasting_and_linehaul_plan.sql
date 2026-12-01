-- Snow Logistics demo — 06: forecasting & linehaul plan (same SQL as logistics/Machine Learning/logistics_forecasting.ipynb)
-- Multi-series SNOWFLAKE.ML.FORECAST per origin region x customer segment (24 series) with
-- weekend / peak / closure-holiday / campaign / weather / diesel features.

USE SCHEMA DEMO.LOGISTICS;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT s.origin_region || ' | ' || s.segment AS series, s.date_day::TIMESTAMP_NTZ AS ts, SUM(s.parcels)::FLOAT AS parcels,
  MAX(IFF(c.is_weekend,1,0)) is_weekend,
  MAX(IFF(c.holiday IN ('Black Friday','Cyber Monday','Christmas Peak','Singles Day'),1,0)) is_peak,
  MAX(IFF(c.holiday IN ('Christmas','New Year','Labour Day','Easter'),1,0)) is_closure,
  MAX(IFF(c.holiday='Summer Slowdown',1,0)) is_summer,
  MAX(IFF(s.on_campaign,1,0)) on_campaign, MAX(c.weather_severity) weather_severity, MAX(c.diesel_eur_l) diesel_eur_l
FROM V_SHIPMENTS_ENRICHED s JOIN CALENDAR c ON c.date_day = s.date_day
GROUP BY 1,2;

-- Backtest: train until 60 days ago, score the held-out 60 days
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST LOGISTICS_VOLUME_BT(
  INPUT_DATA => TABLE(FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'PARCELS');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(LOGISTICS_VOLUME_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_peak, is_closure, is_summer, on_campaign, weather_severity, diesel_eur_l
                        FROM FCST_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.parcels actual FROM f JOIN FCST_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT SPLIT_PART(series,' | ',2) segment, ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) AS wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production model on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST LOGISTICS_VOLUME_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'PARCELS',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features for the next 90 days (calendar, campaigns, seasonal weather, last diesel price)
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend,
  IFF(c.holiday IN ('Black Friday','Cyber Monday','Christmas Peak','Singles Day'),1,0) is_peak,
  IFF(c.holiday IN ('Christmas','New Year','Labour Day','Easter'),1,0) is_closure,
  IFF(c.holiday='Summer Slowdown',1,0) is_summer,
  IFF(MAX(cp.campaign_id) IS NOT NULL,1,0) on_campaign, c.weather_severity, c.diesel_eur_l
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN SHIPPER_CAMPAIGNS cp ON cp.segment = SPLIT_PART(sr.series,' | ',2) AND c.date_day BETWEEN cp.start_date AND cp.end_date
GROUP BY sr.series, c.date_day, c.is_weekend, c.holiday, c.weather_severity, c.diesel_eur_l;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
SELECT series::STRING series, SPLIT_PART(series::STRING,' | ',1) region, SPLIT_PART(series::STRING,' | ',2) segment, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),0) forecast_parcels, ROUND(GREATEST(lower_bound,0),0) lower_bound, ROUND(upper_bound,0) upper_bound
FROM TABLE(LOGISTICS_VOLUME_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(LOGISTICS_VOLUME_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- Forecast-driven linehaul plan per lane: next-14-day daily parcels vs contracted capacity (recent volume + 5%)
-- 900 parcels per trailer departure, extra departures per day = trucks to book from subcontractors.
CREATE OR REPLACE TABLE LINEHAUL_PLAN AS
WITH mix AS (
  SELECT lane_id, origin_region region, segment, SUM(parcels) p,
    RATIO_TO_REPORT(SUM(parcels)) OVER (PARTITION BY origin_region, segment) share
  FROM V_SHIPMENTS_ENRICHED WHERE date_day >= DATEADD(day,-28,CURRENT_DATE()) AND NOT is_weekend GROUP BY 1,2,3),
fc AS (SELECT region, segment, AVG(forecast_parcels) daily_fc
       FROM FORECAST_RESULTS WHERE forecast_date <= DATEADD(day,14,CURRENT_DATE()) AND DAYOFWEEKISO(forecast_date) <= 5 GROUP BY 1,2),
lane AS (SELECT m.lane_id, m.region, SUM(m.share*fc.daily_fc) daily_parcels_fc, SUM(m.p)/20 daily_parcels_recent
         FROM mix m JOIN fc ON fc.region=m.region AND fc.segment=m.segment GROUP BY 1,2),
trucks AS (SELECT lane_id, COUNT(*) trucks_on_lane FROM FLEET GROUP BY 1),
calc AS (
  SELECT l.*, ln.lane_code, ln.corridor, ln.distance_km, ln.transit_hours, COALESCE(t.trucks_on_lane,0) trucks_on_lane,
    CEIL(l.daily_parcels_fc/900) departures_required, CEIL(l.daily_parcels_recent*1.05/900) departures_contracted
  FROM lane l JOIN LANES ln USING(lane_id) LEFT JOIN trucks t USING(lane_id))
SELECT lane_id, lane_code, corridor, region, distance_km, transit_hours,
  ROUND(daily_parcels_recent) daily_parcels_recent, ROUND(daily_parcels_fc) daily_parcels_fc,
  ROUND(100*DIV0(daily_parcels_fc - daily_parcels_recent, daily_parcels_recent),1) growth_pct,
  departures_required, departures_contracted, trucks_on_lane,
  GREATEST(0, departures_required - departures_contracted) extra_trucks_needed,
  ROUND(GREATEST(0, departures_required - departures_contracted) * distance_km * 1.85, 0) est_cost_eur,
  CASE WHEN departures_required - departures_contracted >= 8 THEN 'URGENT'
       WHEN departures_required - departures_contracted >= 5 THEN 'SOON' ELSE 'OK' END priority
FROM calc;

SELECT priority, COUNT(*) lanes, SUM(extra_trucks_needed) trucks FROM LINEHAUL_PLAN GROUP BY 1 ORDER BY 1 DESC;
