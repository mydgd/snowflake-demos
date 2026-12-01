-- Snow Logistics demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 06_forecasting_and_linehaul_plan.sql (FORECAST_RESULTS, LINEHAUL_PLAN).

CREATE OR REPLACE SEMANTIC VIEW DEMO.LOGISTICS.LOGISTICS_SV
TABLES (
  shipments AS DEMO.LOGISTICS.DAILY_SHIPMENTS PRIMARY KEY (date_day, lane_id, service_level, segment) COMMENT='Daily shipments by lane, service level and customer segment',
  lanes AS DEMO.LOGISTICS.LANES PRIMARY KEY (lane_id) COMMENT='Directional road lanes between European hubs with corridor and distance',
  hubs AS DEMO.LOGISTICS.HUBS PRIMARY KEY (hub_id) COMMENT='European hub master: city, country, region, type, sort capacity',
  cal AS DEMO.LOGISTICS.CALENDAR PRIMARY KEY (date_day) COMMENT='Calendar with European peaks/holidays, weather severity and diesel price',
  capacity AS DEMO.LOGISTICS.V_HUB_CAPACITY_STATUS PRIMARY KEY (hub_id) COMMENT='Current hub capacity: projected utilisation, backlog, trucks, drivers, status',
  plan AS DEMO.LOGISTICS.LINEHAUL_PLAN PRIMARY KEY (lane_id) COMMENT='Forecast-driven linehaul plan: extra trucks needed per lane',
  forecast AS DEMO.LOGISTICS.FORECAST_RESULTS PRIMARY KEY (region, segment, forecast_date) COMMENT='90-day ML parcel volume forecast by origin region and segment'
)
RELATIONSHIPS (
  ship_lane AS shipments(lane_id) REFERENCES lanes,
  lane_origin AS lanes(origin_hub_id) REFERENCES hubs,
  ship_cal AS shipments(date_day) REFERENCES cal,
  plan_lane AS plan(lane_id) REFERENCES lanes
)
FACTS (
  shipments.parcels AS parcels, shipments.shipments AS shipments, shipments.pallets AS pallets,
  shipments.revenue_eur AS revenue_eur, shipments.cost_eur AS cost_eur, shipments.on_time_parcels AS on_time_parcels,
  shipments.co2_kg AS co2_kg, shipments.truck_km AS truck_km,
  lanes.distance_km AS distance_km,
  capacity.projected_utilisation AS projected_utilisation, capacity.backlog_parcels AS backlog_parcels,
  capacity.truck_gap AS truck_gap, capacity.revenue_at_risk_eur AS revenue_at_risk_eur, capacity.sort_capacity_daily AS sort_capacity_daily,
  plan.extra_trucks_needed AS extra_trucks_needed, plan.est_cost_eur AS est_cost_eur, plan.daily_parcels_fc AS daily_parcels_fc, plan.growth_pct AS growth_pct,
  forecast.forecast_parcels AS forecast_parcels, forecast.lower_bound AS lower_bound, forecast.upper_bound AS upper_bound
)
DIMENSIONS (
  shipments.ship_date AS date_day WITH SYNONYMS=('date','day','shipping date') COMMENT='Shipment date',
  shipments.ship_month AS DATE_TRUNC('month', date_day) COMMENT='Shipment month',
  shipments.ship_week AS DATE_TRUNC('week', date_day) COMMENT='Shipment week',
  shipments.service_level AS service_level WITH SYNONYMS=('product','service') COMMENT='Express (24h), Standard (48h), Economy (96h)',
  shipments.segment AS segment WITH SYNONYMS=('customer segment','vertical') COMMENT='E-commerce, FMCG, Automotive, Pharma',
  shipments.on_campaign AS on_campaign COMMENT='Shipper campaign active that day',
  lanes.lane_code AS lane_code WITH SYNONYMS=('lane','route') COMMENT='Origin-destination hub codes e.g. DUI-MIL',
  lanes.corridor AS corridor COMMENT='Rhine, North Sea, Alpine, Pyrenees, East-West, Rhone, Iberia, Danube',
  lanes.origin_city AS origin_city, lanes.dest_city AS dest_city WITH SYNONYMS=('destination'),
  lanes.is_cross_border AS is_cross_border,
  hubs.hub_code AS hub_code, hubs.hub_name AS hub_name WITH SYNONYMS=('hub','depot','warehouse'), hubs.city AS city,
  hubs.country AS country COMMENT='ISO code: NL, BE, DE, FR, IT, ES, PL, CZ, AT',
  hubs.region AS region COMMENT='Benelux, DACH, France, Italy, Iberia, CEE',
  hubs.hub_type AS hub_type COMMENT='Gateway, Regional, Cross-dock',
  cal.holiday AS holiday COMMENT='Black Friday, Cyber Monday, Singles Day, Christmas Peak, Christmas, New Year, Easter, Labour Day, Summer Slowdown',
  cal.is_weekend AS is_weekend,
  capacity.cap_hub_code AS hub_code, capacity.cap_city AS city,
  capacity.capacity_status AS capacity_status COMMENT='Overloaded, Critical, Watch, Healthy, Underused',
  plan.priority AS priority COMMENT='Linehaul booking urgency: URGENT, SOON, OK',
  plan.plan_lane_code AS lane_code,
  forecast.forecast_date AS forecast_date, forecast.forecast_region AS region, forecast.forecast_segment AS segment
)
METRICS (
  shipments.total_parcels AS SUM(shipments.parcels) WITH SYNONYMS=('volume','parcel volume'),
  shipments.total_shipments AS SUM(shipments.shipments),
  shipments.total_revenue AS SUM(shipments.revenue_eur) WITH SYNONYMS=('revenue','turnover') COMMENT='Revenue in EUR',
  shipments.total_cost AS SUM(shipments.cost_eur) COMMENT='Operating cost in EUR',
  shipments.total_margin AS SUM(shipments.revenue_eur) - SUM(shipments.cost_eur) WITH SYNONYMS=('profit'),
  shipments.margin_pct AS DIV0(SUM(shipments.revenue_eur) - SUM(shipments.cost_eur), SUM(shipments.revenue_eur)),
  shipments.on_time_pct AS DIV0(SUM(shipments.on_time_parcels), SUM(shipments.parcels)) WITH SYNONYMS=('OTP','on-time delivery','service level performance'),
  shipments.cost_per_parcel AS DIV0(SUM(shipments.cost_eur), SUM(shipments.parcels)),
  shipments.total_co2_kg AS SUM(shipments.co2_kg) WITH SYNONYMS=('emissions','carbon'),
  capacity.total_backlog AS SUM(capacity.backlog_parcels),
  capacity.avg_projected_utilisation AS AVG(capacity.projected_utilisation),
  capacity.total_revenue_at_risk AS SUM(capacity.revenue_at_risk_eur),
  capacity.total_truck_gap AS SUM(capacity.truck_gap),
  plan.total_extra_trucks AS SUM(plan.extra_trucks_needed) WITH SYNONYMS=('trucks to book'),
  plan.total_booking_cost AS SUM(plan.est_cost_eur),
  forecast.total_forecast_parcels AS SUM(forecast.forecast_parcels) WITH SYNONYMS=('predicted volume','forecast')
)
COMMENT='Snow Logistics European road freight analytics: shipments, lanes, hubs, capacity, forecast and linehaul plan';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.LOGISTICS.LOGISTICS_SV DIMENSIONS lanes.corridor METRICS shipments.total_revenue, shipments.on_time_pct) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.LOGISTICS.LOGISTICS_AGENT
COMMENT='Snow Logistics CoWork: European network operations, capacity, forecast and linehaul planning'
PROFILE='{"display_name":"Snow Logistics CoWork","color":"teal"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are CoWork, Snow Logistics' network operations copilot for hub managers, linehaul planners and account managers across Europe. Lead with the direct answer and key number, then 2-3 concise insights and a recommended action. Format currency as EUR with K/M suffixes and percentages with one decimal. Use charts for trends and comparisons."
  orchestration: "Use the logistics analytics tool for all questions about parcels, shipments, revenue, cost, margin, on-time %, CO2, lanes, corridors, hubs, countries, capacity, backlog, trucks, forecasts and the linehaul plan. Default time range is the last 30 days unless specified. For 'where do I need trucks' use the linehaul plan, URGENT first."
  sample_questions:
    - question: "Which corridors had the worst on-time % in the last 30 days?"
    - question: "Which hubs are overloaded and how much revenue is at risk?"
    - question: "Where do I need to book extra trucks in the next two weeks?"
    - question: "Show forecast parcel volume for E-commerce over the next 30 days by region"
    - question: "How did Black Friday volume compare year over year by segment?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: logistics_analytics
      description: "Snow Logistics daily shipments by lane, service level and segment; European hubs and lanes; calendar with peaks, weather and diesel; current hub capacity status; 90-day ML parcel forecast; forecast-driven linehaul plan."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  logistics_analytics:
    semantic_view: DEMO.LOGISTICS.LOGISTICS_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.LOGISTICS.LOGISTICS_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which hubs are overloaded right now?"}]}]}') AS resp;
