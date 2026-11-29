-- Falcon Airways demo — 06: demand forecasting & capacity plan (same SQL as airline/Machine Learning/falcon_forecasting.ipynb)
-- Multi-series SNOWFLAKE.ML.FORECAST per region x cabin on unconstrained demand, with weekend / event / Ramadan / promo / heat features.

USE SCHEMA DEMO.AIRLINE;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT f.region || ' | ' || f.cabin_code AS series, f.date_day::TIMESTAMP_NTZ AS ts, SUM(f.demand_pax)::FLOAT AS demand_pax,
  MAX(IFF(f.is_weekend,1,0)) AS is_weekend,
  MAX(IFF(f.event_name IN ('Eid al-Fitr','Eid al-Adha','UAE National Day','Winter Holidays'),1,0)) AS is_peak_holiday,
  MAX(IFF(f.event_name IN ('GITEX Global','Dubai Airshow'),1,0)) AS is_trade_event,
  MAX(IFF(f.event_name='Ramadan',1,0)) AS is_ramadan,
  MAX(IFF(f.mon IN (7,8),1,0)) AS is_summer,
  MAX(f.discount_pct) AS promo_discount, MAX(f.dxb_temp_c) AS temp_c
FROM V_FLIGHTS_ENRICHED f
GROUP BY 1,2;

-- Backtest: train until 60 days ago, score the held-out 60 days
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST FALCON_DEMAND_BT(
  INPUT_DATA => TABLE(FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'DEMAND_PAX');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(FALCON_DEMAND_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_peak_holiday, is_trade_event, is_ramadan, is_summer, promo_discount, temp_c
                        FROM FCST_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.demand_pax actual FROM f JOIN FCST_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT SPLIT_PART(series,' | ',1) region, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) AS mape_pct,
  ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) AS wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production model on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST FALCON_DEMAND_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'DEMAND_PAX',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features for the next 90 days
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend,
  IFF(c.event_name IN ('Eid al-Fitr','Eid al-Adha','UAE National Day','Winter Holidays'),1,0) is_peak_holiday,
  IFF(c.event_name IN ('GITEX Global','Dubai Airshow'),1,0) is_trade_event,
  IFF(c.event_name='Ramadan',1,0) is_ramadan, IFF(c.mon IN (7,8),1,0) is_summer,
  COALESCE(MAX(p.discount_pct),0) promo_discount, c.dxb_temp_c temp_c
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN FARE_PROMOTIONS p ON p.region = SPLIT_PART(sr.series,' | ',1) AND c.date_day BETWEEN p.start_date AND p.end_date
GROUP BY 1,2,3,4,5,6,7,9;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
SELECT series::STRING series, SPLIT_PART(series::STRING,' | ',1) region, SPLIT_PART(series::STRING,' | ',2) cabin_code, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),1) forecast_pax, ROUND(GREATEST(lower_bound,0),1) lower_bound, ROUND(upper_bound,1) upper_bound
FROM TABLE(FALCON_DEMAND_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(FALCON_DEMAND_MODEL!EXPLAIN_FEATURE_IMPORTANCE()) WHERE score <> 'NaN'::FLOAT;

-- Forecast-driven capacity plan per route x cabin for the next 30 days
CREATE OR REPLACE TABLE CAPACITY_PLAN AS
WITH mix AS (
  SELECT route_id, route_code, dest_city, region, aircraft_type, cabin_code, SUM(demand_pax) d, AVG(seats) seats_per_day,
    RATIO_TO_REPORT(SUM(demand_pax)) OVER (PARTITION BY region, cabin_code) share
  FROM V_FLIGHTS_ENRICHED WHERE date_day >= DATEADD(day,-56,CURRENT_DATE()) GROUP BY 1,2,3,4,5,6),
fc AS (SELECT region, cabin_code, AVG(IFF(forecast_date <= DATEADD(day,30,CURRENT_DATE()), forecast_pax, NULL)) daily_fc_30d,
        MAX(forecast_pax) peak_daily_fc FROM FORECAST_RESULTS GROUP BY 1,2),
r AS (
  SELECT m.*, ROUND(m.share*fc.daily_fc_30d,1) forecast_daily_demand, ROUND(m.share*fc.peak_daily_fc,1) forecast_peak_demand,
    ROUND(m.share*fc.daily_fc_30d/NULLIF(m.seats_per_day,0),3) forecast_load_factor
  FROM mix m JOIN fc ON fc.region=m.region AND fc.cabin_code=m.cabin_code)
SELECT route_id, route_code, dest_city, region, aircraft_type, cabin_code, ROUND(seats_per_day) seats_per_day,
  forecast_daily_demand, forecast_peak_demand, forecast_load_factor,
  GREATEST(0, ROUND((forecast_daily_demand - seats_per_day)*30)) spill_pax_30d,
  CASE WHEN forecast_load_factor >= 1.05 THEN IFF(aircraft_type IN ('A380'),'ADD FREQUENCY','UPGAUGE AIRCRAFT')
       WHEN forecast_load_factor >= 0.95 THEN 'RAISE FARES / PROTECT INVENTORY'
       WHEN forecast_load_factor < 0.65 THEN 'DOWNGAUGE / RUN PROMO' ELSE 'KEEP' END recommended_action,
  CASE WHEN forecast_load_factor >= 1.05 OR forecast_load_factor < 0.60 THEN 'URGENT' WHEN forecast_load_factor >= 0.95 OR forecast_load_factor < 0.65 THEN 'SOON' ELSE 'OK' END priority
FROM r;

SELECT priority, recommended_action, COUNT(*) route_cabins, SUM(spill_pax_30d) spill_pax FROM CAPACITY_PLAN GROUP BY 1,2 ORDER BY 1 DESC;
