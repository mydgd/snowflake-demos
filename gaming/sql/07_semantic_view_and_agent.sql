-- Snow Studios mobile gaming demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 01-06 (DAILY_KPIS, UA_DAILY, V_* views, LTV_PREDICTIONS, UA_BUDGET_PLAN, FORECAST_RESULTS).

CREATE OR REPLACE SEMANTIC VIEW DEMO.MOBILE_GAMING.GAMING_SV
TABLES (
  kpis AS DEMO.MOBILE_GAMING.DAILY_KPIS PRIMARY KEY (kpi_date, title_id, country_code, platform, network_id) COMMENT='Daily KPIs by title, country, platform and acquisition network: DAU, installs, sessions, playtime, payers, IAP and ad revenue',
  titles AS DEMO.MOBILE_GAMING.TITLES PRIMARY KEY (title_id) COMMENT='Game titles and genres',
  countries AS DEMO.MOBILE_GAMING.COUNTRIES PRIMARY KEY (country_code) COMMENT='Countries and regions',
  networks AS DEMO.MOBILE_GAMING.UA_NETWORKS PRIMARY KEY (network_id) COMMENT='User acquisition ad networks incl. Organic',
  campaigns AS DEMO.MOBILE_GAMING.CAMPAIGNS PRIMARY KEY (campaign_id) COMMENT='UA campaigns',
  cal AS DEMO.MOBILE_GAMING.CALENDAR PRIMARY KEY (cal_date) COMMENT='Calendar with holidays',
  ua AS DEMO.MOBILE_GAMING.UA_DAILY PRIMARY KEY (ua_date, campaign_id, platform) COMMENT='Daily paid UA spend, installs, impressions, clicks per campaign',
  ab AS DEMO.MOBILE_GAMING.V_AB_RESULTS PRIMARY KEY (experiment_id, variant) COMMENT='A/B test results per experiment and variant with lift, p-value, verdict',
  retention AS DEMO.MOBILE_GAMING.V_RETENTION_COHORTS PRIMARY KEY (cohort_week, title_name, network_name, platform, country_code) COMMENT='Weekly install cohorts with D1/D7/D30 retention',
  funnel AS DEMO.MOBILE_GAMING.V_FUNNEL PRIMARY KEY (title_name, platform, network_name, country_code, install_month) COMMENT='Onboarding/monetization funnel: install, tutorial, level 5, level 20, first purchase',
  engagement AS DEMO.MOBILE_GAMING.V_ENGAGEMENT PRIMARY KEY (title_id, activity_date) COMMENT='DAU, WAU, MAU and stickiness per title per day',
  ltv AS DEMO.MOBILE_GAMING.LTV_PREDICTIONS PRIMARY KEY (title_id, network_id, country_code, platform) COMMENT='Cohort LTV D7/D30 and predicted D180 LTV, ROAS and margin per user',
  ua_plan AS DEMO.MOBILE_GAMING.UA_BUDGET_PLAN PRIMARY KEY (campaign_id) COMMENT='LTV-driven UA budget recommendations per campaign',
  devices AS DEMO.MOBILE_GAMING.V_DEVICE_HEALTH PRIMARY KEY (device_model, os_version) COMMENT='Device telemetry: crash rate, FPS, latency by device model and OS',
  forecast AS DEMO.MOBILE_GAMING.FORECAST_RESULTS PRIMARY KEY (series, forecast_date) COMMENT='ML forecast of DAU and revenue by region and title'
)
RELATIONSHIPS (
  kpis_title AS kpis(title_id) REFERENCES titles,
  kpis_country AS kpis(country_code) REFERENCES countries,
  kpis_network AS kpis(network_id) REFERENCES networks,
  kpis_cal AS kpis(kpi_date) REFERENCES cal,
  ua_campaign AS ua(campaign_id) REFERENCES campaigns,
  ua_title AS ua(title_id) REFERENCES titles,
  ua_country AS ua(country_code) REFERENCES countries,
  ua_network AS ua(network_id) REFERENCES networks,
  ltv_title AS ltv(title_id) REFERENCES titles,
  ltv_network AS ltv(network_id) REFERENCES networks,
  plan_campaign AS ua_plan(campaign_id) REFERENCES campaigns
)
FACTS (
  kpis.dau AS dau, kpis.installs AS installs, kpis.sessions AS sessions, kpis.playtime_min AS playtime_min, kpis.purchases AS purchases, kpis.payers AS payers,
  kpis.iap_revenue_usd AS iap_revenue_usd, kpis.ad_revenue_usd AS ad_revenue_usd, kpis.total_revenue_usd AS total_revenue_usd,
  ua.ua_installs AS installs, ua.spend_usd AS spend_usd, ua.impressions AS impressions, ua.clicks AS clicks,
  ab.users AS users, ab.d1_retention AS d1_retention, ab.d7_retention AS d7_retention, ab.payer_conv_d7 AS payer_conv_d7, ab.arpu_d7 AS arpu_d7, ab.ad_arpdau AS ad_arpdau, ab.primary_lift AS primary_lift, ab.p_value AS p_value,
  retention.cohort_size AS cohort_size, retention.ret_d1 AS d1_retention, retention.ret_d7 AS d7_retention, retention.ret_d30 AS d30_retention,
  funnel.f_installs AS installs, funnel.tutorial_complete AS tutorial_complete, funnel.reached_level_5 AS reached_level_5, funnel.reached_level_20 AS reached_level_20, funnel.first_purchase AS first_purchase,
  engagement.e_dau AS dau, engagement.wau AS wau, engagement.mau AS mau, engagement.stickiness AS stickiness,
  ltv.ltv_players AS players, ltv.ltv_cpi AS cpi_usd, ltv.ltv_d7_usd AS ltv_d7_usd, ltv.ltv_d30_usd AS ltv_d30_usd, ltv.predicted_ltv_d180_usd AS predicted_ltv_d180_usd, ltv.predicted_roas_d180 AS predicted_roas_d180, ltv.predicted_margin_per_user_usd AS predicted_margin_per_user_usd,
  ua_plan.current_daily_spend_usd AS current_daily_spend_usd, ua_plan.recommended_daily_spend_usd AS recommended_daily_spend_usd, ua_plan.plan_roas AS predicted_roas_d180,
  devices.dev_sessions AS sessions, devices.crashes AS crashes, devices.crash_rate_pct AS crash_rate_pct, devices.avg_fps AS avg_fps, devices.avg_latency_ms AS avg_latency_ms,
  forecast.forecast_dau AS forecast_dau, forecast.forecast_revenue_usd AS forecast_revenue_usd, forecast.revenue_lower AS revenue_lower, forecast.revenue_upper AS revenue_upper
)
DIMENSIONS (
  kpis.kpi_date AS kpi_date WITH SYNONYMS=('date','day') COMMENT='Activity date',
  kpis.kpi_month AS DATE_TRUNC('month', kpi_date) COMMENT='Activity month',
  kpis.platform AS platform WITH SYNONYMS=('os') COMMENT='iOS or Android',
  titles.title_name AS title_name WITH SYNONYMS=('game','title','app'),
  titles.genre AS genre,
  countries.country_name AS country_name WITH SYNONYMS=('country','market'),
  countries.region AS region WITH SYNONYMS=('geo'),
  networks.network_name AS network_name WITH SYNONYMS=('ad network','media source','channel','UA source'),
  networks.network_type AS network_type,
  campaigns.campaign_name AS campaign_name WITH SYNONYMS=('campaign'),
  cal.holiday AS holiday, cal.is_weekend AS is_weekend,
  ua.ua_date AS ua_date COMMENT='UA spend date', ua.ua_platform AS platform,
  ab.experiment_name AS experiment_name WITH SYNONYMS=('A/B test','experiment','test'), ab.ab_title AS title_name, ab.variant AS variant COMMENT='control or treatment', ab.verdict AS verdict COMMENT='Winner / loser / inconclusive verdict', ab.ab_status AS status, ab.primary_metric AS primary_metric,
  retention.cohort_week AS cohort_week WITH SYNONYMS=('install week','cohort'), retention.ret_title AS title_name, retention.ret_network AS network_name, retention.ret_platform AS platform, retention.ret_country AS country_code,
  funnel.install_month AS install_month, funnel.f_title AS title_name, funnel.f_platform AS platform, funnel.f_network AS network_name, funnel.f_country AS country_code,
  engagement.activity_date AS activity_date, engagement.e_title AS title_name,
  ltv.ltv_title AS title_name, ltv.ltv_network AS network_name, ltv.ltv_country AS country_code, ltv.ltv_platform AS platform,
  ua_plan.plan_campaign AS campaign_name, ua_plan.plan_network AS network_name, ua_plan.plan_title AS title_name, ua_plan.recommendation AS recommendation COMMENT='Budget action e.g. SCALE UP, HOLD, CUT',
  devices.device_model AS device_model WITH SYNONYMS=('device','phone'), devices.os_version AS os_version, devices.dev_platform AS platform,
  forecast.forecast_date AS forecast_date, forecast.fc_series AS series COMMENT='DAU or revenue series key', forecast.fc_region AS region, forecast.fc_title AS title_name
)
METRICS (
  kpis.total_dau AS SUM(kpis.dau) WITH SYNONYMS=('daily active users','active users') COMMENT='Sum of DAU; average over days for period DAU',
  kpis.total_installs AS SUM(kpis.installs) WITH SYNONYMS=('installs','downloads'),
  kpis.total_revenue AS SUM(kpis.total_revenue_usd) WITH SYNONYMS=('revenue','gross bookings'),
  kpis.iap_revenue AS SUM(kpis.iap_revenue_usd) WITH SYNONYMS=('in-app purchase revenue','IAP'),
  kpis.ad_revenue AS SUM(kpis.ad_revenue_usd),
  kpis.arpdau AS DIV0(SUM(kpis.total_revenue_usd), SUM(kpis.dau)) WITH SYNONYMS=('ARPDAU') COMMENT='Average revenue per daily active user',
  kpis.payer_rate AS DIV0(SUM(kpis.payers), SUM(kpis.dau)) COMMENT='Share of DAU who paid',
  kpis.avg_session_min AS DIV0(SUM(kpis.playtime_min), SUM(kpis.sessions)) COMMENT='Average session length in minutes',
  ua.total_spend AS SUM(ua.spend_usd) WITH SYNONYMS=('UA spend','ad spend','marketing spend'),
  ua.paid_installs AS SUM(ua.ua_installs),
  ua.cpi AS DIV0(SUM(ua.spend_usd), SUM(ua.ua_installs)) WITH SYNONYMS=('CPI','cost per install'),
  ua.ctr AS DIV0(SUM(ua.clicks), SUM(ua.impressions)),
  retention.avg_d1_retention AS DIV0(SUM(retention.ret_d1 * retention.cohort_size), SUM(retention.cohort_size)),
  retention.avg_d7_retention AS DIV0(SUM(retention.ret_d7 * retention.cohort_size), SUM(retention.cohort_size)),
  retention.avg_d30_retention AS DIV0(SUM(retention.ret_d30 * retention.cohort_size), SUM(retention.cohort_size)),
  funnel.tutorial_conversion AS DIV0(SUM(funnel.tutorial_complete), SUM(funnel.f_installs)),
  funnel.purchase_conversion AS DIV0(SUM(funnel.first_purchase), SUM(funnel.f_installs)),
  engagement.avg_stickiness AS AVG(engagement.stickiness) WITH SYNONYMS=('DAU/MAU'),
  ltv.avg_predicted_ltv_d180 AS DIV0(SUM(ltv.predicted_ltv_d180_usd * ltv.ltv_players), SUM(ltv.ltv_players)) WITH SYNONYMS=('LTV','lifetime value'),
  ltv.avg_ltv_cpi AS DIV0(SUM(ltv.ltv_cpi * ltv.ltv_players), SUM(ltv.ltv_players)),
  ltv.avg_predicted_roas_d180 AS AVG(ltv.predicted_roas_d180) WITH SYNONYMS=('ROAS'),
  ua_plan.total_recommended_spend AS SUM(ua_plan.recommended_daily_spend_usd),
  ua_plan.total_current_spend AS SUM(ua_plan.current_daily_spend_usd),
  devices.device_crash_rate AS DIV0(SUM(devices.crashes), SUM(devices.dev_sessions)) WITH SYNONYMS=('crash rate'),
  devices.device_avg_fps AS AVG(devices.avg_fps),
  forecast.total_forecast_dau AS SUM(forecast.forecast_dau),
  forecast.total_forecast_revenue AS SUM(forecast.forecast_revenue_usd) WITH SYNONYMS=('predicted revenue','forecast')
)
COMMENT='Snow Studios mobile gaming analytics: KPIs, UA, A/B tests, retention, funnels, LTV, device health, forecasts';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.MOBILE_GAMING.GAMING_SV DIMENSIONS networks.network_name METRICS kpis.total_revenue, ua.total_spend, ua.cpi) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.MOBILE_GAMING.GAMING_AGENT
COMMENT='Snow Studios CoWork: live ops, product analytics, A/B tests, UA and LTV'
PROFILE='{"display_name":"Snow Studios CoWork","color":"purple"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are CoWork, Snow Studios' analytics copilot for live-ops, product, monetization and UA managers of our mobile games. Lead with the direct answer and key number, then 2-3 concise insights and a recommended action. Format currency as $ with K/M suffixes, rates as %. Use charts for trends and comparisons."
  orchestration: "Use gaming_analytics for all questions on DAU, installs, revenue, ARPDAU, payers, sessions, retention cohorts, funnels, stickiness, A/B tests, UA spend, CPI, ROAS, LTV, UA budget plan, device crash/FPS health and DAU/revenue forecasts. Default time range is the last 30 days. For A/B tests report lift, p-value and verdict. For budget questions compare predicted D180 LTV to CPI."
  sample_questions:
    - question: "Which UA network has the best predicted ROAS D180 vs CPI?"
    - question: "Show D1, D7 and D30 retention by title for the last 8 cohort weeks"
    - question: "Which A/B tests have a significant winner and what was the lift?"
    - question: "Which devices have the highest crash rate?"
    - question: "Forecast revenue for the next 30 days by title"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: gaming_analytics
      description: "Snow Studios mobile games: daily KPIs by title/country/platform/network, UA spend and campaigns, A/B test results, retention cohorts, funnels, DAU/WAU/MAU, LTV predictions, UA budget plan, device health and ML DAU/revenue forecasts."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  gaming_analytics:
    semantic_view: DEMO.MOBILE_GAMING.GAMING_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.MOBILE_GAMING.GAMING_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which UA network has the best predicted ROAS D180?"}]}]}') AS resp;
