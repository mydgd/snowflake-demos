-- Snow Factory manufacturing demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- One semantic layer over SAP (PP/QM/PM/MM) and non-SAP IoT data. Requires 06 (FORECAST_RESULTS, PRODUCTION_ACTION_PLAN)
-- and the predictive maintenance notebook (PDM_PREDICTIONS, PDM_COMPONENT_HEALTH from MFG_FAILURE_MODEL).

CREATE OR REPLACE SEMANTIC VIEW DEMO.MANUFACTURING.MFG_SV
TABLES (
  plants AS DEMO.MANUFACTURING.SAP_T001W PRIMARY KEY (WERKS) COMMENT='SAP plants (T001W)',
  lines AS DEMO.MANUFACTURING.SAP_CRHD PRIMARY KEY (LINE_ID) COMMENT='Production lines / SAP work centres (CRHD)',
  production AS DEMO.MANUFACTURING.V_PRODUCTION_ENRICHED PRIMARY KEY (PROD_DATE, LINE_ID, MATERIAL_ID) COMMENT='Daily SAP production confirmations (AFRU) per line and material: planned, good, scrap, run and downtime minutes',
  quality AS DEMO.MANUFACTURING.SAP_QALS PRIMARY KEY (PRUEFLOS) COMMENT='SAP QM inspection lots with usage decision, last 120 days',
  machines AS DEMO.MANUFACTURING.V_MACHINE_HEALTH PRIMARY KEY (EQUIPMENT_ID) COMMENT='Machine health per SAP equipment: IoT temperature/vibration (non-SAP) + SAP PM maintenance history',
  maint_orders AS DEMO.MANUFACTURING.SAP_AUFK PRIMARY KEY (AUFNR) COMMENT='SAP plant maintenance orders (PM01 corrective breakdowns, PM02 preventive)',
  iot_quality AS DEMO.MANUFACTURING.V_QUALITY_VS_IOT PRIMARY KEY (INSPECTION_DATE, LINE_ID) COMMENT='Daily defect rate (SAP QM) next to IoT vibration and temperature per line, last 30 days',
  raw_stock AS DEMO.MANUFACTURING.V_RAW_MATERIAL_STATUS PRIMARY KEY (PLANT_CODE, MATERIAL) COMMENT='Raw material stock per plant (SAP MARD) with coverage and status',
  forecast AS DEMO.MANUFACTURING.FORECAST_RESULTS PRIMARY KEY (LINE_ID, FORECAST_DATE) COMMENT='90-day ML forecast of required output per line (units)',
  action_plan AS DEMO.MANUFACTURING.PRODUCTION_ACTION_PLAN PRIMARY KEY (LINE_ID) COMMENT='Next-30-day forecast vs capacity per line with machine health and recommended action',
  predictions AS DEMO.MANUFACTURING.PDM_PREDICTIONS PRIMARY KEY (EQUIPMENT_ID) COMMENT='ML predictive maintenance (MFG_FAILURE_MODEL): 7-day breakdown probability per machine with top SHAP drivers',
  components AS DEMO.MANUFACTURING.PDM_COMPONENT_HEALTH PRIMARY KEY (EQUIPMENT_ID, COMPONENT_ID) COMMENT='Component-level failure probability and health per machine, derived from the ML model SHAP drivers'
)
RELATIONSHIPS (
  line_plant AS lines(WERKS) REFERENCES plants,
  prod_line AS production(LINE_ID) REFERENCES lines,
  qual_line AS quality(LINE_ID) REFERENCES lines,
  mach_line AS machines(LINE_ID) REFERENCES lines,
  mo_machine AS maint_orders(EQUIPMENT_ID) REFERENCES machines,
  iq_line AS iot_quality(LINE_ID) REFERENCES lines,
  stock_plant AS raw_stock(PLANT_CODE) REFERENCES plants,
  fc_line AS forecast(LINE_ID) REFERENCES lines,
  ap_line AS action_plan(LINE_ID) REFERENCES lines,
  pred_machine AS predictions(EQUIPMENT_ID) REFERENCES machines,
  comp_machine AS components(EQUIPMENT_ID) REFERENCES machines
)
FACTS (
  production.planned_qty AS PLANNED_QTY, production.good_qty AS GOOD_QTY, production.scrap_qty AS SCRAP_QTY, production.produced_qty AS PRODUCED_QTY,
  production.planned_min AS PLANNED_MIN, production.run_min AS RUN_MIN, production.downtime_min AS DOWNTIME_MIN, production.ideal_min AS IDEAL_MIN,
  production.output_value AS OUTPUT_VALUE, production.scrap_cost AS SCRAP_COST,
  quality.sample_qty AS LOSMENGE, quality.defect_qty AS DEFECT_QTY,
  machines.health_score_f AS HEALTH_SCORE, machines.vib_recent AS VIB_RECENT_MM_S, machines.temp_recent AS TEMP_RECENT_C, machines.failure_prob AS FAILURE_PROB_7D,
  machines.days_since_pm_f AS DAYS_SINCE_PM, machines.breakdown_cost AS BREAKDOWN_COST_365D,
  maint_orders.mo_downtime_hours AS DOWNTIME_HOURS, maint_orders.mo_cost AS ACTUAL_COST_USD,
  iot_quality.defect_rate_f AS DEFECT_RATE, iot_quality.avg_vibration AS AVG_VIBRATION_MM_S, iot_quality.avg_temperature AS AVG_TEMPERATURE_C,
  raw_stock.on_hand_qty AS ON_HAND_QTY, raw_stock.days_of_cover_f AS DAYS_OF_COVER, raw_stock.stock_value AS STOCK_VALUE, raw_stock.value_at_risk AS VALUE_AT_RISK,
  raw_stock.suggested_order_qty AS SUGGESTED_ORDER_QTY,
  forecast.forecast_qty AS FORECAST_QTY, forecast.lower_bound AS LOWER_BOUND, forecast.upper_bound AS UPPER_BOUND,
  action_plan.forecast_30d AS FORECAST_30D_QTY, action_plan.capacity_30d AS CAPACITY_30D_QTY, action_plan.capacity_gap AS CAPACITY_GAP_QTY,
  action_plan.utilization_f AS UTILIZATION, action_plan.extra_shifts AS EXTRA_SHIFTS_NEEDED,
  predictions.ml_failure_prob AS FAILURE_PROB_7D, predictions.est_days_to_failure AS EST_DAYS_TO_FAILURE,
  components.component_failure_prob AS COMPONENT_FAILURE_PROB, components.component_health AS COMPONENT_HEALTH
)
DIMENSIONS (
  plants.plant_code AS WERKS WITH SYNONYMS=('plant','werks','factory code') COMMENT='SAP plant code: 1000 Bursa, 2000 Kocaeli, 3000 Izmir, 4000 Ankara',
  plants.plant_name AS NAME1 WITH SYNONYMS=('factory','site'), plants.city AS ORT01, plants.region AS REGIO COMMENT='Marmara, Aegean, Central Anatolia',
  lines.line_name AS KTEXT WITH SYNONYMS=('line','production line','work center'), lines.work_center AS ARBPL,
  lines.line_type AS LINE_TYPE COMMENT='Machining, Stamping & Welding, Final Assembly',
  production.prod_date AS PROD_DATE WITH SYNONYMS=('date','posting date','day') COMMENT='Production confirmation date',
  production.prod_month AS DATE_TRUNC('month', PROD_DATE), production.prod_week AS DATE_TRUNC('week', PROD_DATE),
  production.material AS MATERIAL WITH SYNONYMS=('matnr','part number'), production.material_name AS MATERIAL_NAME WITH SYNONYMS=('product','part'),
  production.product_family AS PRODUCT_FAMILY COMMENT='Drive Shaft, Gear Set, Mounting Bracket, Motor Housing, Gearbox Unit, Hydraulic Pump',
  production.material_type AS MATERIAL_TYPE COMMENT='HALB semi-finished, FERT finished',
  production.production_order AS PRODUCTION_ORDER WITH SYNONYMS=('aufnr','order'), production.holiday AS HOLIDAY,
  quality.inspection_date AS ENSTEHDAT, quality.usage_decision AS VCODE COMMENT='A = accepted, R = rejected',
  quality.defect_code AS DEFECT_CODE_TXT COMMENT='Dimension out of tolerance, Surface defect, Burr, Weld porosity, Leak test fail',
  machines.equipment_name AS EQUIPMENT_NAME WITH SYNONYMS=('machine','asset','equipment'), machines.equnr AS EQUNR WITH SYNONYMS=('equipment number'),
  machines.equipment_type AS EQUIPMENT_TYPE, machines.manufacturer AS MANUFACTURER, machines.device_id AS DEVICE_ID WITH SYNONYMS=('iot device','sensor'),
  machines.risk_level AS RISK_LEVEL COMMENT='Critical, Warning, Healthy', machines.recommended_action AS RECOMMENDED_ACTION,
  machines.last_pm_date AS LAST_PM_DATE, machines.next_pm_date AS NEXT_PM_DATE,
  maint_orders.order_type AS AUART COMMENT='PM01 corrective (breakdown), PM02 preventive', maint_orders.order_text AS KTEXT,
  maint_orders.order_status AS STATUS COMMENT='TECO completed, CRTD planned', maint_orders.order_start AS GSTRP,
  iot_quality.iq_date AS INSPECTION_DATE,
  raw_stock.raw_material AS MATERIAL_NAME WITH SYNONYMS=('raw material','component'), raw_stock.vendor AS VENDOR WITH SYNONYMS=('supplier'),
  raw_stock.stock_status AS STOCK_STATUS COMMENT='Out of Stock, Critical, Reorder, Healthy, Overstock',
  forecast.forecast_date AS FORECAST_DATE,
  action_plan.priority AS PRIORITY COMMENT='URGENT, SOON, OK', action_plan.plan_action AS RECOMMENDED_ACTION, action_plan.worst_machine AS WORST_MACHINE,
  predictions.ml_risk_band AS RISK_BAND WITH SYNONYMS=('predicted risk','ML risk') COMMENT='ML risk band: High, Medium, Low',
  predictions.driver_1 AS DRIVER_1 WITH SYNONYMS=('main driver','top reason') COMMENT='Top SHAP driver of the predicted failure', predictions.driver_2 AS DRIVER_2, predictions.driver_3 AS DRIVER_3,
  predictions.score_date AS SCORE_DATE,
  components.component_name AS COMPONENT_NAME WITH SYNONYMS=('part','component') COMMENT='e.g. Spindle bearing, Hydraulic pump, Main cylinder seals',
  components.component_driver AS DRIVER COMMENT='Sensor group driving the component: VIB, TEMP, POWER, STOPS'
)
METRICS (
  production.total_good_qty AS SUM(production.good_qty) WITH SYNONYMS=('output','production volume','yield'),
  production.total_planned_qty AS SUM(production.planned_qty) WITH SYNONYMS=('demand','planned quantity'),
  production.total_scrap_qty AS SUM(production.scrap_qty),
  production.scrap_rate AS DIV0(SUM(production.scrap_qty), SUM(production.produced_qty)) COMMENT='Scrap as fraction of produced',
  production.availability AS DIV0(SUM(production.run_min), SUM(production.planned_min)),
  production.performance AS DIV0(SUM(production.ideal_min), SUM(production.run_min)),
  production.quality_rate AS DIV0(SUM(production.good_qty), SUM(production.produced_qty)),
  production.oee AS DIV0(SUM(production.run_min), SUM(production.planned_min)) * DIV0(SUM(production.ideal_min), SUM(production.run_min)) * DIV0(SUM(production.good_qty), SUM(production.produced_qty))
    WITH SYNONYMS=('overall equipment effectiveness') COMMENT='OEE = availability x performance x quality',
  production.total_downtime_hours AS SUM(production.downtime_min)/60 WITH SYNONYMS=('unplanned downtime'),
  production.total_output_value AS SUM(production.output_value) COMMENT='Good output at sales price (USD)',
  production.total_scrap_cost AS SUM(production.scrap_cost) COMMENT='Scrap at standard cost (USD)',
  production.plan_attainment AS DIV0(SUM(production.good_qty), SUM(production.planned_qty)),
  quality.rejected_lots AS COUNT_IF(quality.usage_decision = 'R'), quality.inspection_lots AS COUNT(quality.inspection_date),
  quality.defect_rate AS DIV0(SUM(quality.defect_qty), SUM(quality.sample_qty)),
  machines.avg_health_score AS AVG(machines.health_score_f), machines.critical_machines AS COUNT_IF(machines.risk_level = 'Critical'),
  machines.machines_at_risk AS COUNT_IF(machines.risk_level <> 'Healthy'),
  machines.max_vibration AS MAX(machines.vib_recent),
  maint_orders.maintenance_cost AS SUM(maint_orders.mo_cost), maint_orders.breakdowns AS COUNT_IF(maint_orders.order_type = 'PM01'),
  maint_orders.maintenance_downtime_hours AS SUM(maint_orders.mo_downtime_hours),
  iot_quality.avg_line_vibration AS AVG(iot_quality.avg_vibration), iot_quality.avg_defect_rate AS AVG(iot_quality.defect_rate_f),
  raw_stock.total_stock_value AS SUM(raw_stock.stock_value), raw_stock.total_value_at_risk AS SUM(raw_stock.value_at_risk),
  raw_stock.stockouts AS COUNT_IF(raw_stock.on_hand_qty = 0),
  forecast.total_forecast_qty AS SUM(forecast.forecast_qty) WITH SYNONYMS=('forecast','predicted demand'),
  action_plan.total_capacity_gap AS SUM(action_plan.capacity_gap), action_plan.total_extra_shifts AS SUM(action_plan.extra_shifts),
  predictions.avg_failure_prob AS AVG(predictions.ml_failure_prob) WITH SYNONYMS=('failure probability','breakdown risk'),
  predictions.high_risk_machines AS COUNT_IF(predictions.ml_risk_band = 'High') WITH SYNONYMS=('machines likely to fail'),
  components.weakest_component_health AS MIN(components.component_health)
)
COMMENT='Snow Factory: SAP production, quality, maintenance and stock + IoT machine condition + ML failure predictions + forecast and action plan';

-- Quick checks
SELECT * FROM SEMANTIC_VIEW(DEMO.MANUFACTURING.MFG_SV DIMENSIONS plants.plant_name METRICS production.oee, production.scrap_rate WHERE production.prod_date >= DATEADD(day,-30,CURRENT_DATE())) ORDER BY 2;

CREATE OR REPLACE AGENT DEMO.MANUFACTURING.MFG_AGENT
COMMENT='Snow Factory CoWork: production, OEE, quality, maintenance (SAP) and IoT machine health'
PROFILE='{"display_name":"Snow Factory CoWork","color":"orange"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are Snow Factory's manufacturing operations copilot (CoWork) for plant managers, maintenance and quality engineers and production planners. Data combines SAP ERP (production confirmations, quality inspection lots, maintenance orders, stock) with non-SAP IoT machine telemetry. Lead with the direct answer and the key number, then 2-3 concise insights and one recommended action. Show OEE, availability, scrap and utilization as percentages. Currency USD with K/M suffixes. Mention when an answer combines SAP and IoT data. Use charts for trends and comparisons."
  orchestration: "Use the manufacturing analytics tool for every question about plants, lines, OEE, output, scrap, downtime, quality, inspection lots, machines, IoT vibration/temperature, machine health, maintenance orders, raw material stock, forecast and the production action plan. Default time range for production questions is the last 30 days unless specified. For 'what should I do' questions use the action plan priority URGENT first and machine risk level Critical first. For 'which machines will fail' or predictive maintenance questions use the ML predictions (failure probability, risk band, drivers) and the components table for which part is at risk."
  sample_questions:
    - question: "Which line has the lowest OEE in the last 30 days and why?"
    - question: "Which machines are at risk and when was their last preventive maintenance?"
    - question: "Is there a link between vibration and defect rate on the Izmir machining line?"
    - question: "Which lines are over capacity in the next 30 days?"
    - question: "Which machines will fail in the next 7 days and which component is at risk?"
    - question: "Which raw materials are out of stock or critical by plant?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: mfg_analytics
      description: "Snow Factory manufacturing data: SAP production confirmations (OEE, output, scrap, downtime) by plant, line, material and day; SAP QM inspection lots; SAP PM maintenance orders; IoT machine health (vibration, temperature, failure probability); IoT vs quality per line and day; ML 7-day breakdown predictions per machine with SHAP drivers and component health; raw material stock; 90-day output forecast; 30-day production action plan."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  mfg_analytics:
    semantic_view: DEMO.MANUFACTURING.MFG_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.MANUFACTURING.MFG_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which machines are critical and what is their vibration?"}]}]}') AS resp;
