-- Snow Logistics demo — 02: daily shipments fact (lane x service level x segment x day, 2024-01-01 .. yesterday, ~510k rows)
-- Volume = lane base x trend x weekday x Q4 peak x EU holiday/peak multipliers x campaign uplift x noise.
-- On-time % falls with weather (Alpine/Pyrenees most), peak load and tighter SLAs. Cost tracks km x diesel price.

CREATE OR REPLACE TABLE DEMO.LOGISTICS.DAILY_SHIPMENTS AS
WITH base AS (
 SELECT l.lane_id, l.corridor, l.distance_km, l.lane_weight, s.service_level, s.sla_hours, s.price_per_parcel_eur, g.segment,
  2600 * l.lane_weight * s.volume_share
  * CASE g.segment WHEN 'E-commerce' THEN 1.6 WHEN 'FMCG' THEN 1.1 WHEN 'Automotive' THEN 0.7 ELSE 0.35 END AS base_parcels
 FROM DEMO.LOGISTICS.LANES l CROSS JOIN DEMO.LOGISTICS.SERVICE_LEVELS s
 CROSS JOIN (SELECT column1 segment FROM VALUES ('E-commerce'),('FMCG'),('Automotive'),('Pharma')) g),
d AS (
 SELECT b.*, c.date_day, c.holiday, c.dow, c.mon, c.weather_severity, c.diesel_eur_l, cp.volume_uplift_pct,
  b.base_parcels
  * (1 + 0.12*DATEDIFF(day,'2024-01-01',c.date_day)/365)
  * CASE WHEN c.dow=7 THEN 0.25 WHEN c.dow=6 THEN 0.55 WHEN c.dow=1 THEN 1.15 ELSE 1.0 END
  * (1 + IFF(b.segment='E-commerce',0.45,0.12)*GREATEST(0,c.mon-9)/3)
  * CASE c.holiday WHEN 'Black Friday' THEN IFF(b.segment='E-commerce',2.8,1.3) WHEN 'Cyber Monday' THEN IFF(b.segment='E-commerce',2.4,1.2)
     WHEN 'Singles Day' THEN IFF(b.segment='E-commerce',1.7,1.05) WHEN 'Christmas Peak' THEN IFF(b.segment='E-commerce',1.9,1.25)
     WHEN 'Christmas' THEN 0.3 WHEN 'New Year' THEN 0.25 WHEN 'Labour Day' THEN 0.45 WHEN 'Easter' THEN 0.5
     WHEN 'Summer Slowdown' THEN IFF(b.segment='Automotive',0.55,0.85) ELSE 1 END
  * IFF(cp.volume_uplift_pct IS NOT NULL, 1+cp.volume_uplift_pct, 1) AS lam
 FROM base b JOIN DEMO.LOGISTICS.CALENDAR c ON c.date_day BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())
 LEFT JOIN DEMO.LOGISTICS.SHIPPER_CAMPAIGNS cp ON cp.segment=b.segment AND c.date_day BETWEEN cp.start_date AND cp.end_date),
v AS (
 SELECT d.*, GREATEST(0, ROUND(lam*(0.75+UNIFORM(0,50,RANDOM())/100))) parcels,
  LEAST(0.995, GREATEST(0.55,
    0.975 - IFF(sla_hours=24,0.035,0)
    - weather_severity*IFF(corridor IN ('Alpine','Pyrenees'),0.16,0.06)
    - IFF(holiday IN ('Black Friday','Cyber Monday','Christmas Peak'),0.07,0)
    + UNIFORM(-25,15,RANDOM())/1000)) otp
 FROM d)
SELECT date_day, lane_id, service_level, segment,
 parcels,
 GREATEST(IFF(parcels>0,1,0), ROUND(parcels/IFF(segment IN ('Automotive','FMCG'),6,14))) shipments,
 ROUND(parcels/IFF(segment IN ('Automotive','FMCG'),18,40),1) pallets,
 ROUND(parcels*price_per_parcel_eur*(0.8+distance_km/2500),2) revenue_eur,
 ROUND(parcels*(1.1 + distance_km*0.0042*diesel_eur_l/1.6)*(0.9+UNIFORM(0,20,RANDOM())/100),2) cost_eur,
 ROUND(parcels*otp) on_time_parcels,
 ROUND(parcels/38*distance_km*0.0009*62,1) co2_kg,
 ROUND(parcels/38*distance_km,0) truck_km,
 volume_uplift_pct IS NOT NULL AS on_campaign
FROM v;

SELECT COUNT(*), SUM(parcels), SUM(revenue_eur), ROUND(SUM(on_time_parcels)/SUM(parcels),3) otp, MIN(date_day), MAX(date_day)
FROM DEMO.LOGISTICS.DAILY_SHIPMENTS;
