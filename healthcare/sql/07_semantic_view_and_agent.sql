-- Snow Health hospital-network demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 06_forecasting_and_capacity_plan.sql (FORECAST_RESULTS, CAPACITY_PLAN).

CREATE OR REPLACE SEMANTIC VIEW DEMO.HEALTHCARE.HC_SV
TABLES (
  activity AS DEMO.HEALTHCARE.DAILY_ACTIVITY PRIMARY KEY (date_day, hospital_id, dept_id) COMMENT='Daily admissions, discharges, occupied beds, ED waits and revenue by hospital and department',
  hospitals AS DEMO.HEALTHCARE.HOSPITALS PRIMARY KEY (hospital_id) COMMENT='Hospital master: city, region, tier',
  departments AS DEMO.HEALTHCARE.DEPARTMENTS PRIMARY KEY (dept_id) COMMENT='Department/specialty master with service line, average length of stay, revenue per case',
  cal AS DEMO.HEALTHCARE.CALENDAR PRIMARY KEY (date_day) COMMENT='Calendar with Turkish holidays, flu-season index and temperature',
  beds AS DEMO.HEALTHCARE.V_BED_STATUS PRIMARY KEY (hospital_id, dept_id) COMMENT='Current (live) bed occupancy and nurse staffing per hospital and department',
  supplies AS DEMO.HEALTHCARE.V_SUPPLY_STATUS PRIMARY KEY (hospital_id, supply_id) COMMENT='Current medical supply inventory and status per hospital',
  ed AS DEMO.HEALTHCARE.ED_HOURLY PRIMARY KEY (date_day, hospital_id, hr) COMMENT='Hourly emergency department arrivals and waits, last 365 days',
  capacity AS DEMO.HEALTHCARE.CAPACITY_PLAN PRIMARY KEY (hospital_id, dept_id) COMMENT='Forecast-driven 14-day capacity plan: projected occupancy, overflow beds and extra nurses',
  forecast AS DEMO.HEALTHCARE.FORECAST_RESULTS PRIMARY KEY (city, service_line, forecast_date) COMMENT='90-day ML admissions forecast by hospital city and service line'
)
RELATIONSHIPS (
  act_hospital AS activity(hospital_id) REFERENCES hospitals,
  act_dept AS activity(dept_id) REFERENCES departments,
  act_cal AS activity(date_day) REFERENCES cal,
  bed_hospital AS beds(hospital_id) REFERENCES hospitals,
  bed_dept AS beds(dept_id) REFERENCES departments,
  sup_hospital AS supplies(hospital_id) REFERENCES hospitals,
  ed_hospital AS ed(hospital_id) REFERENCES hospitals,
  ed_cal AS ed(date_day) REFERENCES cal,
  cap_hospital AS capacity(hospital_id) REFERENCES hospitals,
  cap_dept AS capacity(dept_id) REFERENCES departments
)
FACTS (
  activity.admissions AS admissions, activity.discharges AS discharges, activity.occupied_beds AS occupied_beds, activity.bed_capacity AS bed_capacity,
  activity.revenue_try AS revenue_try, activity.cost_try AS cost_try, activity.ed_avg_wait_min AS ed_avg_wait_min,
  beds.cur_capacity AS bed_capacity, beds.cur_occupied AS occupied_beds, beds.available_beds AS available_beds, beds.occupancy_rate AS occupancy_rate,
  beds.nurses_on_shift AS nurses_on_shift, beds.nurse_gap AS nurse_gap,
  supplies.on_hand_units AS on_hand_units, supplies.days_of_supply AS days_of_supply, supplies.inventory_value_try AS inventory_value_try,
  supplies.suggested_order_qty AS suggested_order_qty, supplies.suggested_order_cost_try AS suggested_order_cost_try,
  ed.arrivals AS arrivals, ed.avg_wait_min AS avg_wait_min, ed.left_without_seen_rate AS left_without_seen_rate,
  capacity.projected_occupancy AS projected_occupancy, capacity.recommended_overflow_beds AS recommended_overflow_beds,
  capacity.recommended_extra_nurses AS recommended_extra_nurses, capacity.forecast_daily_admissions AS forecast_daily_admissions,
  forecast.forecast_admissions AS forecast_admissions, forecast.lower_bound AS lower_bound, forecast.upper_bound AS upper_bound
)
DIMENSIONS (
  activity.activity_date AS date_day WITH SYNONYMS=('date','day') COMMENT='Activity date',
  activity.activity_month AS DATE_TRUNC('month', date_day) COMMENT='Activity month',
  activity.activity_week AS DATE_TRUNC('week', date_day) COMMENT='Activity week',
  activity.in_campaign AS in_campaign COMMENT='Whether an elective/screening campaign was running',
  hospitals.hospital_name AS hospital_name WITH SYNONYMS=('hospital','site','facility'), hospitals.city AS city,
  hospitals.region AS region COMMENT='Marmara, Central Anatolia, Aegean, Mediterranean, Black Sea',
  hospitals.tier AS tier COMMENT='Tertiary, Regional, Community',
  departments.dept_name AS dept_name WITH SYNONYMS=('department','specialty','unit','clinic') COMMENT='Emergency, ICU, Internal Medicine, Pulmonology, Cardiology, Neurology, Oncology, General Surgery, Orthopedics, Pediatrics, Maternity, Geriatrics',
  departments.service_line AS service_line COMMENT='Acute, Critical, Medical, Surgical, Women',
  departments.is_elective AS is_elective,
  cal.holiday AS holiday COMMENT='Holiday name e.g. Republic Day, Ramadan Feast, Sacrifice Feast', cal.is_weekend AS is_weekend, cal.flu_index AS flu_index,
  beds.capacity_status AS capacity_status COMMENT='Critical (>=95%), High (>=88%), Normal, Low (<60%)',
  supplies.supply_name AS supply_name WITH SYNONYMS=('item','supply','drug','consumable'), supplies.supply_category AS supply_category,
  supplies.supplier AS supplier WITH SYNONYMS=('vendor'),
  supplies.supply_status AS supply_status COMMENT='Out of Stock, Critical, Reorder, Healthy, Overstock',
  ed.hour_of_day AS hr,
  capacity.priority AS priority COMMENT='Capacity urgency: URGENT, SOON, OK',
  forecast.forecast_date AS forecast_date, forecast.forecast_city AS city, forecast.forecast_service_line AS service_line
)
METRICS (
  activity.total_admissions AS SUM(activity.admissions) WITH SYNONYMS=('admissions','patients admitted','volume'),
  activity.total_discharges AS SUM(activity.discharges),
  activity.total_bed_days AS SUM(activity.occupied_beds) WITH SYNONYMS=('patient days','bed days'),
  activity.avg_occupancy_rate AS DIV0(SUM(activity.occupied_beds), SUM(activity.bed_capacity)) COMMENT='Historical bed occupancy as fraction',
  activity.total_revenue AS SUM(activity.revenue_try) WITH SYNONYMS=('revenue','income') COMMENT='Revenue in Turkish lira (TRY)',
  activity.total_margin AS SUM(activity.revenue_try - activity.cost_try) COMMENT='Operating margin in TRY',
  activity.avg_ed_wait AS AVG(activity.ed_avg_wait_min) COMMENT='Average ED wait (minutes), Emergency department only',
  beds.current_occupied_beds AS SUM(beds.cur_occupied),
  beds.current_bed_capacity AS SUM(beds.cur_capacity),
  beds.current_occupancy_rate AS DIV0(SUM(beds.cur_occupied), SUM(beds.cur_capacity)) COMMENT='Live occupancy right now',
  beds.total_available_beds AS SUM(beds.available_beds) WITH SYNONYMS=('free beds','open beds'),
  beds.total_nurse_gap AS SUM(beds.nurse_gap) WITH SYNONYMS=('staff shortage','nurse shortage'),
  supplies.supply_value AS SUM(supplies.inventory_value_try),
  supplies.shortage_count AS COUNT_IF(supplies.supply_status IN ('Out of Stock','Critical')) WITH SYNONYMS=('shortages','stockouts'),
  supplies.total_order_cost AS SUM(supplies.suggested_order_cost_try),
  ed.total_ed_arrivals AS SUM(ed.arrivals), ed.avg_ed_hourly_wait AS AVG(ed.avg_wait_min),
  capacity.total_overflow_beds AS SUM(capacity.recommended_overflow_beds),
  capacity.total_extra_nurses AS SUM(capacity.recommended_extra_nurses),
  forecast.total_forecast_admissions AS SUM(forecast.forecast_admissions) WITH SYNONYMS=('predicted admissions','forecast')
)
COMMENT='Snow Health hospital operations: admissions, beds, ED, supplies, forecast and capacity plan (synthetic, no PHI)';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.HEALTHCARE.HC_SV DIMENSIONS hospitals.region METRICS activity.total_admissions, activity.avg_occupancy_rate) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.HEALTHCARE.HC_AGENT
COMMENT='Snow Health CoWork: hospital capacity, patient flow, supplies and forecast copilot'
PROFILE='{"display_name":"Snow Health CoWork","color":"blue"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are CoWork, Snow Health's hospital operations copilot for COOs, bed managers, ED leads and supply-chain teams. Lead with the direct answer and key number, then 2-3 concise operational insights and a recommended action (e.g. open overflow beds, call in nurses, order supplies). Format currency as TRY (₺) with K/M suffixes and percentages with one decimal. All data is synthetic and contains no patient-identifiable information."
  orchestration: "Use the hospital analytics tool for all questions about admissions, discharges, bed occupancy, capacity, ED arrivals and wait times, nurse staffing, medical supplies, revenue, the admissions forecast and the capacity plan. For 'right now' questions use the beds and supplies tables. Default time range for historical questions is the last 30 days. For 'where do we need beds' use capacity priority URGENT first."
  sample_questions:
    - question: "Which departments are above 90% occupancy right now?"
    - question: "Forecast admissions for the Medical service line in Istanbul for the next 30 days"
    - question: "Which hospitals need overflow beds in the next two weeks?"
    - question: "Which critical supplies are out of stock or critical, and what would an order cost?"
    - question: "How did flu season affect Pulmonology and Pediatrics admissions this year vs last year?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: hospital_analytics
      description: "Snow Health daily activity (admissions, discharges, bed days, revenue, ED waits by hospital and department), hospitals, departments, calendar with holidays and flu index, live bed occupancy and staffing, medical supply inventory, hourly ED arrivals, 90-day ML admissions forecast, and the 14-day capacity plan."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  hospital_analytics:
    semantic_view: DEMO.HEALTHCARE.HC_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.HEALTHCARE.HC_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which departments are above 90% occupancy right now?"}]}]}') AS resp;
