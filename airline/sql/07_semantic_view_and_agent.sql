-- Falcon Airways demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 06_forecasting_and_capacity_plan.sql (FORECAST_RESULTS, CAPACITY_PLAN).

CREATE OR REPLACE SEMANTIC VIEW DEMO.AIRLINE.FALCON_SV
TABLES (
  flights AS DEMO.AIRLINE.DAILY_FLIGHTS PRIMARY KEY (date_day, route_id, cabin_code) COMMENT='Daily network performance by route and cabin: seats, passengers, demand, revenue, fuel, delays',
  routes AS DEMO.AIRLINE.ROUTES PRIMARY KEY (route_id) COMMENT='Routes from the DXB hub: destination, region, distance, aircraft type, daily frequency',
  cabins AS DEMO.AIRLINE.CABINS PRIMARY KEY (cabin_code) COMMENT='Cabin classes: F First, J Business, Y Economy',
  cal AS DEMO.AIRLINE.CALENDAR PRIMARY KEY (date_day) COMMENT='Calendar with Dubai/UAE events, Islamic holidays and DXB temperature',
  today_flights AS DEMO.AIRLINE.V_FLIGHT_STATUS PRIMARY KEY (flight_no) COMMENT='Today''s DXB departures and arrivals with live status, gate, delay and gate conflicts',
  crew AS DEMO.AIRLINE.V_CREW_STATUS PRIMARY KEY (date_day, crew_rank) COMMENT='Crew availability vs requirement by day and rank (last 60 / next 14 days)',
  capacity AS DEMO.AIRLINE.CAPACITY_PLAN PRIMARY KEY (route_id, cabin_code) COMMENT='Forecast-driven capacity recommendations per route and cabin for the next 30 days',
  forecast AS DEMO.AIRLINE.FORECAST_RESULTS PRIMARY KEY (region, cabin_code, forecast_date) COMMENT='90-day ML passenger demand forecast by region and cabin'
)
RELATIONSHIPS (
  flights_route AS flights(route_id) REFERENCES routes,
  flights_cabin AS flights(cabin_code) REFERENCES cabins,
  flights_cal AS flights(date_day) REFERENCES cal,
  capacity_route AS capacity(route_id) REFERENCES routes,
  today_route AS today_flights(route_id) REFERENCES routes
)
FACTS (
  flights.seats AS seats, flights.pax AS pax, flights.demand_pax AS demand_pax, flights.spilled AS GREATEST(0, demand_pax - pax),
  flights.revenue_usd AS revenue_usd, flights.fuel_cost_usd AS fuel_cost_usd,
  flights.operating_cost_usd AS fuel_cost_usd / 0.32, flights.operating_profit_usd AS revenue_usd - fuel_cost_usd / 0.32,
  flights.avg_delay_min AS avg_delay_min, flights.otp_pct AS otp_pct, flights.flight_count AS flights,
  routes.dist_km AS dist_km,
  today_flights.delay_min AS delay_min, today_flights.pax_booked AS pax_booked, today_flights.today_seats AS seats, today_flights.bags AS bags,
  crew.required AS required, crew.available AS available, crew.standby AS standby, crew.sick AS sick, crew.gap_after_standby AS gap_after_standby,
  capacity.seats_per_day AS seats_per_day, capacity.forecast_daily_demand AS forecast_daily_demand, capacity.forecast_load_factor AS forecast_load_factor,
  capacity.spill_pax_30d AS spill_pax_30d,
  forecast.forecast_pax AS forecast_pax, forecast.lower_bound AS lower_bound, forecast.upper_bound AS upper_bound
)
DIMENSIONS (
  flights.flight_date AS date_day WITH SYNONYMS=('date','day','travel date') COMMENT='Flight date',
  flights.flight_month AS DATE_TRUNC('month', date_day) COMMENT='Flight month',
  flights.flight_week AS DATE_TRUNC('week', date_day) COMMENT='Flight week',
  flights.on_promo AS on_promo COMMENT='Whether a fare promotion was running for the route region that day',
  routes.route_code AS route_code WITH SYNONYMS=('route','sector','city pair') COMMENT='e.g. DXB-LHR',
  routes.dest_iata AS dest_iata WITH SYNONYMS=('destination code','airport code'),
  routes.dest_city AS dest_city WITH SYNONYMS=('destination','city'),
  routes.region AS region WITH SYNONYMS=('market','area') COMMENT='Europe, Americas, South Asia, Asia Pacific, Middle East, Africa',
  routes.aircraft_type AS aircraft_type WITH SYNONYMS=('aircraft','equipment','fleet type') COMMENT='A380, B77W, B789, A359, B38M',
  cabins.cabin_code AS cabin_code COMMENT='F, J, Y', cabins.cabin_name AS cabin_name WITH SYNONYMS=('class','cabin') COMMENT='First, Business, Economy',
  cal.event_name AS event_name WITH SYNONYMS=('holiday','event') COMMENT='Ramadan, Eid al-Fitr, Eid al-Adha, UAE National Day, Winter Holidays, Dubai Airshow, GITEX Global, Dubai Shopping Festival, Summer Holidays',
  cal.is_weekend AS is_weekend,
  today_flights.flight_no AS flight_no WITH SYNONYMS=('flight','flight number'),
  today_flights.direction AS direction COMMENT='DEP (departure from DXB) or ARR (arrival into DXB)',
  today_flights.gate_id AS gate_id WITH SYNONYMS=('gate','stand'),
  today_flights.status AS status COMMENT='Scheduled, Delayed, Boarding, Final Call, Airborne, Landed, At Gate, Arrived',
  today_flights.gate_conflict AS gate_conflict COMMENT='True when another flight uses the same gate within 50 minutes',
  today_flights.sched_ts AS sched_ts COMMENT='Scheduled time', today_flights.est_ts AS est_ts COMMENT='Estimated time including delay',
  today_flights.today_route AS route_code, today_flights.today_aircraft AS aircraft_type,
  crew.roster_date AS date_day, crew.crew_rank AS crew_rank COMMENT='Captain, First Officer, Cabin Crew',
  crew.coverage_status AS coverage_status COMMENT='Covered, Needs standby, Shortage',
  capacity.recommended_action AS recommended_action COMMENT='ADD FREQUENCY, UPGAUGE AIRCRAFT, RAISE FARES / PROTECT INVENTORY, DOWNGAUGE / RUN PROMO, KEEP',
  capacity.priority AS priority COMMENT='URGENT, SOON, OK', capacity.cap_cabin AS cabin_code, capacity.cap_route AS route_code,
  forecast.forecast_date AS forecast_date, forecast.forecast_region AS region, forecast.forecast_cabin AS cabin_code
)
METRICS (
  flights.total_revenue AS SUM(flights.revenue_usd) WITH SYNONYMS=('revenue','sales','passenger revenue') COMMENT='Passenger revenue in USD',
  flights.total_pax AS SUM(flights.pax) WITH SYNONYMS=('passengers','pax','traffic'),
  flights.total_seats AS SUM(flights.seats) WITH SYNONYMS=('capacity','seats'),
  flights.load_factor AS DIV0(SUM(flights.pax), SUM(flights.seats)) WITH SYNONYMS=('LF','seat factor','occupancy') COMMENT='Passengers / seats',
  flights.total_demand AS SUM(flights.demand_pax) COMMENT='Unconstrained demand incl. spilled passengers',
  flights.total_spill AS SUM(flights.spilled) WITH SYNONYMS=('spill','turned away','denied demand'),
  flights.avg_fare AS DIV0(SUM(flights.revenue_usd), SUM(flights.pax)) WITH SYNONYMS=('average fare','revenue per passenger'),
  flights.total_fuel_cost AS SUM(flights.fuel_cost_usd),
  flights.total_operating_profit AS SUM(flights.operating_profit_usd) WITH SYNONYMS=('profit','margin'),
  flights.operating_margin_pct AS DIV0(SUM(flights.operating_profit_usd), SUM(flights.revenue_usd)),
  flights.on_time_performance AS AVG(flights.otp_pct) WITH SYNONYMS=('OTP','punctuality','on-time'),
  flights.avg_delay AS AVG(flights.avg_delay_min) WITH SYNONYMS=('delay minutes'),
  today_flights.flights_today AS COUNT(today_flights.flight_no),
  today_flights.delayed_flights AS COUNT_IF(today_flights.delay_min >= 15) WITH SYNONYMS=('delays today'),
  today_flights.gate_conflicts AS COUNT_IF(today_flights.gate_conflict),
  today_flights.booked_pax_today AS SUM(today_flights.pax_booked),
  crew.crew_required AS SUM(crew.required), crew.crew_available AS SUM(crew.available), crew.crew_gap AS SUM(crew.gap_after_standby) COMMENT='Negative = shortage after standby',
  capacity.total_spill_30d AS SUM(capacity.spill_pax_30d) COMMENT='Forecast spilled passengers next 30 days',
  capacity.avg_forecast_load_factor AS AVG(capacity.forecast_load_factor),
  forecast.total_forecast_pax AS SUM(forecast.forecast_pax) WITH SYNONYMS=('predicted demand','forecast')
)
COMMENT='Falcon Airways network, DXB hub operations, crew, ML demand forecast and capacity plan';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.AIRLINE.FALCON_SV DIMENSIONS routes.region METRICS flights.total_revenue, flights.load_factor) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.AIRLINE.FALCON_AGENT
COMMENT='Falcon Airways CoWork: network, revenue, DXB hub ops, crew, forecast and capacity plan'
PROFILE='{"display_name":"Falcon Airways CoWork","color":"red"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are CoWork, Falcon Airways' operations and network copilot for the DXB hub control centre, network planners and revenue managers. Lead with the direct answer and the key number, then 2-3 concise insights and a recommended action. Currency is USD with K/M suffixes; load factor and OTP as percentages. Use charts for trends and comparisons."
  orchestration: "Use the falcon_analytics tool for all questions about passengers, revenue, load factor, spill, fares, fuel, profit, OTP and delays by route, region, cabin, aircraft or event; today's flights, gates, gate conflicts and delays at DXB; crew coverage; the 90-day demand forecast; and the capacity plan. Default time range for network performance is the last 30 days unless specified. For 'what should we do' questions use the capacity plan priority URGENT first."
  sample_questions:
    - question: "Which routes had the highest load factor and spill in the last 30 days?"
    - question: "How did Eid al-Fitr affect South Asia demand compared to a normal week?"
    - question: "Which departures today have gate conflicts or delays over 30 minutes?"
    - question: "Show forecast Business class demand by region for the next 30 days"
    - question: "Which URGENT routes need an upgauge or extra frequency?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: falcon_analytics
      description: "Falcon Airways daily route x cabin performance (pax, seats, demand, revenue, fuel, OTP), routes and aircraft, Dubai event calendar, today's DXB flight board with gates and status, crew coverage, 90-day ML demand forecast and the capacity plan."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  falcon_analytics:
    semantic_view: DEMO.AIRLINE.FALCON_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.AIRLINE.FALCON_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which 5 routes had the highest load factor in the last 30 days?"}]}]}') AS resp;
