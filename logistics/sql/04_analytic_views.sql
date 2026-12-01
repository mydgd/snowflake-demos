-- Snow Logistics demo — 04: analytic views used by the app, the agent and the notebook

CREATE OR REPLACE VIEW DEMO.LOGISTICS.V_SHIPMENTS_ENRICHED AS
SELECT d.date_day, d.lane_id, l.lane_code, l.corridor, l.is_cross_border, l.distance_km,
 o.hub_id origin_hub_id, o.hub_code origin_hub, o.city origin_city, o.country origin_country, o.region origin_region,
 t.hub_code dest_hub, t.city dest_city, t.country dest_country,
 d.service_level, d.segment, d.parcels, d.shipments, d.pallets, d.revenue_eur, d.cost_eur,
 d.revenue_eur - d.cost_eur margin_eur, d.on_time_parcels, d.co2_kg, d.truck_km, d.on_campaign,
 c.holiday, c.is_weekend, c.weather_severity, c.diesel_eur_l
FROM DEMO.LOGISTICS.DAILY_SHIPMENTS d JOIN DEMO.LOGISTICS.LANES l USING(lane_id)
JOIN DEMO.LOGISTICS.HUBS o ON o.hub_id=l.origin_hub_id JOIN DEMO.LOGISTICS.HUBS t ON t.hub_id=l.dest_hub_id
JOIN DEMO.LOGISTICS.CALENDAR c ON c.date_day=d.date_day;

CREATE OR REPLACE VIEW DEMO.LOGISTICS.V_HUB_CAPACITY_STATUS AS
SELECT c.hub_id, h.hub_code, h.hub_name, h.city, h.country, h.region, h.lat, h.lon,
 c.avg_daily_parcels, c.sort_capacity_daily, c.parcels_expected_tomorrow, c.backlog_parcels,
 ROUND((c.parcels_expected_tomorrow + c.backlog_parcels)/c.sort_capacity_daily,3) projected_utilisation,
 c.dock_doors, c.docks_occupied, c.trucks_assigned, c.trucks_available, c.drivers_available,
 GREATEST(0, CEIL((c.parcels_expected_tomorrow + c.backlog_parcels)/900) + 6 - LEAST(c.trucks_available, c.drivers_available)) truck_gap,
 CASE WHEN (c.parcels_expected_tomorrow + c.backlog_parcels)/c.sort_capacity_daily >= 1.0 THEN 'Overloaded'
      WHEN (c.parcels_expected_tomorrow + c.backlog_parcels)/c.sort_capacity_daily >= 0.9 THEN 'Critical'
      WHEN (c.parcels_expected_tomorrow + c.backlog_parcels)/c.sort_capacity_daily >= 0.8 THEN 'Watch'
      WHEN (c.parcels_expected_tomorrow + c.backlog_parcels)/c.sort_capacity_daily < 0.45 THEN 'Underused'
      ELSE 'Healthy' END capacity_status,
 ROUND(GREATEST(0, c.parcels_expected_tomorrow + c.backlog_parcels - c.sort_capacity_daily) * 9.5, 0) revenue_at_risk_eur
FROM DEMO.LOGISTICS.HUB_CAPACITY c JOIN DEMO.LOGISTICS.HUBS h USING(hub_id);

CREATE OR REPLACE VIEW DEMO.LOGISTICS.V_FLEET_POSITIONS AS
SELECT f.truck_id, f.plate, f.truck_type, f.fuel_type, f.status, f.delay_min, f.progress, l.lane_id, l.lane_code, l.corridor,
 o.city origin_city, t.city dest_city,
 ROUND(o.lat + (t.lat-o.lat)*f.progress, 5) lat, ROUND(o.lon + (t.lon-o.lon)*f.progress, 5) lon
FROM DEMO.LOGISTICS.FLEET f JOIN DEMO.LOGISTICS.LANES l USING(lane_id)
JOIN DEMO.LOGISTICS.HUBS o ON o.hub_id=l.origin_hub_id JOIN DEMO.LOGISTICS.HUBS t ON t.hub_id=l.dest_hub_id;

SELECT capacity_status, COUNT(*), SUM(revenue_at_risk_eur) FROM DEMO.LOGISTICS.V_HUB_CAPACITY_STATUS GROUP BY 1;
