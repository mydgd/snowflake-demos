-- Falcon Airways demo — 02: daily flight fact (route x cabin x day, 2024-01-01 .. yesterday)
-- Demand = seats x base load x trend x weekday x season x events x promo lift (elasticity) x noise.
-- PAX is capped by seats; DEMAND_PAX keeps the unconstrained demand (spill) for capacity planning.

CREATE OR REPLACE TABLE DEMO.AIRLINE.DAILY_FLIGHTS AS
WITH base AS (
 SELECT r.route_id, r.region, r.dist_km, r.daily_freq, r.yield_factor, r.block_hours, f.fuel_t_per_hr,
  c.cabin_code, c.fare_per_km, c.price_elasticity,
  r.daily_freq * CASE c.cabin_code WHEN 'F' THEN f.seats_f WHEN 'J' THEN f.seats_j ELSE f.seats_y END AS seats,
  CASE c.cabin_code WHEN 'F' THEN 0.55 WHEN 'J' THEN 0.68 ELSE 0.80 END * (0.92 + MOD(r.route_id*7,10)/60) AS base_lf
 FROM DEMO.AIRLINE.ROUTES r JOIN DEMO.AIRLINE.FLEET f USING(aircraft_type) CROSS JOIN DEMO.AIRLINE.CABINS c),
d AS (
 SELECT b.*, k.date_day, k.dow, k.mon, k.event_name, k.dxb_temp_c, p.discount_pct,
  b.base_lf
  * (1 + 0.06*DATEDIFF(day,'2024-01-01',k.date_day)/365)
  * CASE WHEN k.dow IN (5,7) THEN 1.06 WHEN k.dow IN (2,3) THEN 0.93 ELSE 1 END
  * CASE WHEN k.mon IN (11,12,1,2,3) THEN 1.10 WHEN k.mon IN (7,8) THEN IFF(b.region IN ('South Asia','Middle East','Africa'),1.12,0.88)
         WHEN k.mon IN (5,6,9) THEN 0.93 ELSE 1 END
  * CASE k.event_name WHEN 'Ramadan' THEN 0.86 WHEN 'Eid al-Fitr' THEN IFF(b.region IN ('South Asia','Middle East','Africa'),1.35,1.12)
      WHEN 'Eid al-Adha' THEN IFF(b.region IN ('South Asia','Middle East','Africa'),1.30,1.08) WHEN 'UAE National Day' THEN 1.12
      WHEN 'Winter Holidays' THEN 1.20 WHEN 'Dubai Shopping Festival' THEN 1.06
      WHEN 'GITEX Global' THEN IFF(b.cabin_code IN ('F','J'),1.35,1.05) WHEN 'Dubai Airshow' THEN IFF(b.cabin_code IN ('F','J'),1.30,1.04) ELSE 1 END
  * IFF(p.discount_pct IS NOT NULL AND b.cabin_code<>'F', 1 + (-b.price_elasticity)*p.discount_pct*0.6, 1) AS lf_raw
 FROM base b JOIN DEMO.AIRLINE.CALENDAR k ON k.date_day BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())
 LEFT JOIN DEMO.AIRLINE.FARE_PROMOTIONS p ON p.region=b.region AND k.date_day BETWEEN p.start_date AND p.end_date),
n AS (
 SELECT d.*, ROUND(seats*lf_raw*(0.88+UNIFORM(0,24,RANDOM())/100)) AS demand_pax,
  -- delays: summer heat/sandstorms, peak events and weekends add minutes
  GREATEST(0, ROUND(UNIFORM(0,14,RANDOM()) + IFF(dxb_temp_c>38,6,0) + IFF(event_name IN ('Eid al-Fitr','Eid al-Adha','Winter Holidays'),8,0)
     + IFF(UNIFORM(1,100,RANDOM())<=4, UNIFORM(40,180,RANDOM()),0) - 4)) AS avg_delay_min
 FROM d)
SELECT date_day, route_id, cabin_code, daily_freq AS flights, seats, demand_pax,
 LEAST(seats, demand_pax) AS pax,
 ROUND(LEAST(seats, demand_pax)/NULLIF(seats,0),4) AS load_factor,
 ROUND(LEAST(seats, demand_pax)*dist_km*fare_per_km*yield_factor*(1-IFF(cabin_code='F',0,COALESCE(discount_pct,0)))*(0.93+UNIFORM(0,14,RANDOM())/100),2) AS revenue_usd,
 -- fuel cost allocated by cabin seat share (~USD 780 per tonne)
 ROUND(daily_freq*block_hours*fuel_t_per_hr*780*seats/NULLIF(SUM(seats) OVER (PARTITION BY route_id, date_day),0),2) AS fuel_cost_usd,
 avg_delay_min, ROUND(IFF(avg_delay_min<=15, 0.93, GREATEST(0.35, 0.93-(avg_delay_min-15)/120)),3) AS otp_pct,
 COALESCE(discount_pct,0) AS discount_pct, discount_pct IS NOT NULL AS on_promo
FROM n;

SELECT COUNT(*), SUM(pax), SUM(revenue_usd), AVG(load_factor), MIN(date_day), MAX(date_day) FROM DEMO.AIRLINE.DAILY_FLIGHTS;
