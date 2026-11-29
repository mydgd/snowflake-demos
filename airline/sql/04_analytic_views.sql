-- Falcon Airways demo — 04: analytic views

-- Daily fact joined to all dimensions (used by notebook, app and semantic view)
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_FLIGHTS_ENRICHED AS
SELECT f.date_day, f.route_id, r.route_code, r.dest_iata, a.city AS dest_city, a.country AS dest_country, r.region, r.dist_km,
 r.aircraft_type, f.cabin_code, c.cabin_name, f.flights, f.seats, f.pax, f.demand_pax, GREATEST(0,f.demand_pax-f.pax) AS spilled_pax,
 f.load_factor, f.revenue_usd, f.fuel_cost_usd,
 -- fuel is ~32% of operating cost
 ROUND(f.fuel_cost_usd/0.32,2) AS total_cost_usd, ROUND(f.revenue_usd - f.fuel_cost_usd/0.32,2) AS operating_profit_usd,
 f.seats*r.dist_km AS ask, f.pax*r.dist_km AS rpk,
 f.avg_delay_min, f.otp_pct, f.discount_pct, f.on_promo,
 k.dow, k.is_weekend, k.mon, k.event_name, k.dxb_temp_c
FROM DEMO.AIRLINE.DAILY_FLIGHTS f
JOIN DEMO.AIRLINE.ROUTES r USING(route_id)
JOIN DEMO.AIRLINE.AIRPORTS a ON a.airport_id=r.route_id
JOIN DEMO.AIRLINE.CABINS c USING(cabin_code)
JOIN DEMO.AIRLINE.CALENDAR k USING(date_day);

-- Today's flights with live status (time-driven), map progress and gate conflicts
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_FLIGHT_STATUS AS
WITH s AS (
 SELECT fs.*, DATEADD(minute, fs.delay_min, fs.sched_ts) AS est_ts, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ AS now_ts,
  a.lat AS dest_lat, a.lon AS dest_lon, a.city AS dest_city, r.region
 FROM DEMO.AIRLINE.FLIGHT_SCHEDULE fs JOIN DEMO.AIRLINE.ROUTES r USING(route_id) JOIN DEMO.AIRLINE.AIRPORTS a ON a.airport_id=fs.route_id)
SELECT s.*,
 CASE WHEN direction='DEP' THEN
   CASE WHEN now_ts < DATEADD(minute,-45,est_ts) THEN IFF(delay_min>=15,'Delayed','Scheduled')
        WHEN now_ts < DATEADD(minute,-10,est_ts) THEN 'Boarding' WHEN now_ts < est_ts THEN 'Final Call'
        WHEN now_ts < DATEADD(minute, block_hours*60, est_ts) THEN 'Airborne' ELSE 'Arrived' END
 ELSE
   CASE WHEN now_ts < DATEADD(minute, -block_hours*60, est_ts) THEN IFF(delay_min>=15,'Delayed','Scheduled')
        WHEN now_ts < est_ts THEN 'Airborne' WHEN now_ts < DATEADD(minute,25,est_ts) THEN 'Landed' ELSE 'At Gate' END END AS status,
 -- 0 = at DXB, 1 = at destination (for the route-network map)
 CASE WHEN direction='DEP' THEN LEAST(1,GREATEST(0, DATEDIFF(second,est_ts,now_ts)/(block_hours*3600)))
      ELSE LEAST(1,GREATEST(0, DATEDIFF(second,now_ts,est_ts)/(block_hours*3600))) END AS route_progress,
 COALESCE(c.n,0) > 0 AS gate_conflict
FROM s
LEFT JOIN (SELECT a.flight_no, COUNT(*) n FROM DEMO.AIRLINE.FLIGHT_SCHEDULE a JOIN DEMO.AIRLINE.FLIGHT_SCHEDULE o
             ON o.gate_id=a.gate_id AND o.flight_no<>a.flight_no
            AND ABS(DATEDIFF(minute, DATEADD(minute,o.delay_min,o.sched_ts), DATEADD(minute,a.delay_min,a.sched_ts))) < 50
           GROUP BY 1) c ON c.flight_no=s.flight_no;

-- Gate board: current/next flight per gate and conflict flag
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_GATE_STATUS AS
SELECT g.gate_id, g.concourse, g.zone_id, g.gx, g.gy, g.max_aircraft,
 n.flight_no, n.direction, n.route_code, n.est_ts, n.status, n.pax_booked, n.gate_conflict,
 CASE WHEN n.flight_no IS NULL THEN 'Free' WHEN n.gate_conflict THEN 'Conflict' WHEN n.status IN ('Boarding','Final Call','At Gate','Landed') THEN 'Occupied' ELSE 'Assigned' END AS gate_state
FROM DEMO.AIRLINE.GATES g
LEFT JOIN (SELECT * FROM DEMO.AIRLINE.V_FLIGHT_STATUS
           WHERE status NOT IN ('Arrived') AND NOT (direction='DEP' AND status='Airborne') AND NOT (direction='ARR' AND status='At Gate' AND now_ts > DATEADD(minute,60,est_ts))
           QUALIFY ROW_NUMBER() OVER (PARTITION BY gate_id ORDER BY est_ts)=1) n ON n.gate_id=g.gate_id;

-- Crew coverage by day and rank
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_CREW_STATUS AS
SELECT date_day, crew_rank, required, available, standby, sick,
 available - sick - required AS gap_before_standby, available - sick + standby - required AS gap_after_standby,
 CASE WHEN available - sick + standby < required THEN 'Shortage' WHEN available - sick < required THEN 'Needs standby' ELSE 'Covered' END AS coverage_status
FROM DEMO.AIRLINE.CREW_ROSTER;

-- Route performance last 28 days (route x cabin), with status bucket
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_ROUTE_PERFORMANCE AS
SELECT route_code, dest_city, region, aircraft_type, cabin_code,
 SUM(pax) pax, SUM(seats) seats, ROUND(SUM(pax)/NULLIF(SUM(seats),0),3) load_factor, SUM(spilled_pax) spilled_pax,
 ROUND(SUM(revenue_usd)) revenue_usd, ROUND(SUM(operating_profit_usd)) operating_profit_usd,
 ROUND(SUM(revenue_usd)/NULLIF(SUM(rpk),0)*100,2) yield_cents_per_rpk, ROUND(AVG(otp_pct),3) otp_pct,
 CASE WHEN SUM(pax)/NULLIF(SUM(seats),0) >= 0.93 THEN 'Capacity constrained' WHEN SUM(pax)/NULLIF(SUM(seats),0) < 0.65 THEN 'Underperforming' ELSE 'Healthy' END AS route_status
FROM DEMO.AIRLINE.V_FLIGHTS_ENRICHED WHERE date_day >= DATEADD(day,-28,CURRENT_DATE())
GROUP BY 1,2,3,4,5;
