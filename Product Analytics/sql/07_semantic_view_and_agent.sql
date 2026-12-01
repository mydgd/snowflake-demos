-- Snow Shop product analytics demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 01-06 (DAILY_KPIS, CATEGORY_DAILY, MARKETING_DAILY, V_* views, LTV_PREDICTIONS, MARKETING_BUDGET_PLAN, CAPACITY_PLAN, FORECAST_RESULTS).

CREATE OR REPLACE SEMANTIC VIEW DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_SV
TABLES (
  kpis AS DEMO.PRODUCT_ANALYTICS.DAILY_KPIS PRIMARY KEY (kpi_date, country_code, platform, channel_id) COMMENT='Daily KPIs by country, platform and acquisition channel: DAU, signups, sessions, product views, cart / checkout users, orders, buyers, items, revenue',
  countries AS DEMO.PRODUCT_ANALYTICS.COUNTRIES PRIMARY KEY (country_code) COMMENT='Markets and regions (North America, Europe, MEA, APAC)',
  channels AS DEMO.PRODUCT_ANALYTICS.CHANNELS PRIMARY KEY (channel_id) COMMENT='Acquisition channels incl. Organic / SEO',
  cal AS DEMO.PRODUCT_ANALYTICS.CALENDAR PRIMARY KEY (cal_date) COMMENT='Calendar with shopping events (Black Friday, Cyber Monday, 11.11, Christmas, sales)',
  categories AS DEMO.PRODUCT_ANALYTICS.CATEGORIES PRIMARY KEY (category) COMMENT='Product categories with margin and price elasticity',
  cat_daily AS DEMO.PRODUCT_ANALYTICS.CATEGORY_DAILY PRIMARY KEY (kpi_date, country_code, platform, category) COMMENT='Daily orders, items, revenue and gross margin per category',
  marketing AS DEMO.PRODUCT_ANALYTICS.MARKETING_DAILY PRIMARY KEY (mkt_date, channel_id, country_code, platform) COMMENT='Daily paid acquisition spend, signups, impressions, clicks',
  campaigns AS DEMO.PRODUCT_ANALYTICS.CAMPAIGNS PRIMARY KEY (campaign_id) COMMENT='Marketing campaigns with discount and lift',
  ab AS DEMO.PRODUCT_ANALYTICS.V_AB_RESULTS PRIMARY KEY (experiment_id, variant) COMMENT='A/B test results per experiment and variant with lift, p-value and verdict',
  retention AS DEMO.PRODUCT_ANALYTICS.V_RETENTION_COHORTS PRIMARY KEY (cohort_week, platform, channel_name, country_code) COMMENT='Weekly signup cohorts with D1/D7/D30 retention',
  funnel AS DEMO.PRODUCT_ANALYTICS.V_FUNNEL PRIMARY KEY (platform, channel_name, country_code, signup_month) COMMENT='Lifecycle funnel: signup, onboarding, first cart, first order, repeat buyer',
  sfunnel AS DEMO.PRODUCT_ANALYTICS.V_SESSION_FUNNEL PRIMARY KEY (session_date, platform, country_code) COMMENT='Session funnel from clickstream (last 7 days): sessions, product view, add to cart, checkout, purchase, checkout errors',
  engagement AS DEMO.PRODUCT_ANALYTICS.V_ENGAGEMENT PRIMARY KEY (platform, activity_date) COMMENT='DAU, WAU, MAU and stickiness per platform per day',
  ltv AS DEMO.PRODUCT_ANALYTICS.LTV_PREDICTIONS PRIMARY KEY (channel_id, country_code, platform) COMMENT='30-day and predicted 180-day revenue per user vs CAC',
  budget AS DEMO.PRODUCT_ANALYTICS.MARKETING_BUDGET_PLAN PRIMARY KEY (channel_name, country_code) COMMENT='LTV-driven marketing budget recommendations per paid channel and market',
  health AS DEMO.PRODUCT_ANALYTICS.V_PLATFORM_HEALTH PRIMARY KEY (platform, app_version) COMMENT='Checkout error rate and latency per platform and app version',
  capacity AS DEMO.PRODUCT_ANALYTICS.CAPACITY_PLAN PRIMARY KEY (region, service_name) COMMENT='Checkout / payments / cart capacity vs forecast peak day per region',
  forecast AS DEMO.PRODUCT_ANALYTICS.FORECAST_RESULTS PRIMARY KEY (series, forecast_date) COMMENT='ML forecast of daily orders and revenue by region and platform (next 90 days)'
)
RELATIONSHIPS (
  kpis_country AS kpis(country_code) REFERENCES countries,
  kpis_channel AS kpis(channel_id) REFERENCES channels,
  kpis_cal AS kpis(kpi_date) REFERENCES cal,
  cat_country AS cat_daily(country_code) REFERENCES countries,
  cat_category AS cat_daily(category) REFERENCES categories,
  mkt_channel AS marketing(channel_id) REFERENCES channels,
  mkt_country AS marketing(country_code) REFERENCES countries,
  ltv_channel AS ltv(channel_id) REFERENCES channels,
  ltv_country AS ltv(country_code) REFERENCES countries
)
FACTS (
  kpis.dau AS dau, kpis.signups AS signups, kpis.sessions AS sessions, kpis.product_views AS product_views,
  kpis.cart_users AS cart_users, kpis.checkout_users AS checkout_users, kpis.orders AS orders, kpis.buyers AS buyers,
  kpis.items AS items, kpis.revenue_usd AS revenue_usd,
  cat_daily.cat_orders AS orders, cat_daily.cat_items AS items, cat_daily.cat_revenue AS revenue_usd, cat_daily.gross_margin_usd AS gross_margin_usd,
  marketing.mkt_signups AS signups, marketing.spend_usd AS spend_usd, marketing.impressions AS impressions, marketing.clicks AS clicks,
  campaigns.discount_pct AS discount_pct, campaigns.campaign_spend AS spend_usd,
  ab.users AS users, ab.ab_d1 AS d1_retention, ab.ab_d7 AS d7_retention, ab.purchase_conv_d7 AS purchase_conv_d7, ab.rev_d7_per_user AS rev_d7_per_user,
  ab.ab_aov AS aov_usd, ab.primary_rate AS primary_rate, ab.primary_lift AS primary_lift, ab.p_value AS p_value,
  retention.cohort_size AS cohort_size, retention.ret_d1 AS d1_retention, retention.ret_d7 AS d7_retention, retention.ret_d30 AS d30_retention,
  funnel.f_signups AS signups, funnel.onboarding_complete AS onboarding_complete, funnel.first_cart AS first_cart, funnel.first_order AS first_order, funnel.repeat_buyer AS repeat_buyer,
  sfunnel.s_sessions AS sessions, sfunnel.viewed_item AS viewed_item, sfunnel.added_to_cart AS added_to_cart, sfunnel.began_checkout AS began_checkout,
  sfunnel.purchased AS purchased, sfunnel.checkout_errors AS checkout_errors,
  engagement.e_dau AS dau, engagement.wau AS wau, engagement.mau AS mau, engagement.stickiness AS stickiness,
  ltv.ltv_users AS users, ltv.ltv_cac AS cac_usd, ltv.ltv_d30_usd AS ltv_d30_usd, ltv.predicted_ltv_d180_usd AS predicted_ltv_d180_usd,
  ltv.predicted_margin_roas_d180 AS predicted_margin_roas_d180, ltv.predicted_margin_per_user_usd AS predicted_margin_per_user_usd,
  budget.current_daily_spend_usd AS current_daily_spend_usd, budget.recommended_daily_spend_usd AS recommended_daily_spend_usd, budget.margin_roas_d180 AS margin_roas_d180,
  health.h_sessions AS sessions, health.h_checkouts AS checkouts, health.h_errors AS checkout_errors, health.checkout_error_pct AS checkout_error_pct,
  health.avg_latency_ms AS avg_latency_ms, health.p95_latency_ms AS p95_latency_ms,
  capacity.capacity_rps AS capacity_rps, capacity.required_rps AS required_rps, capacity.peak_utilisation_pct AS peak_utilisation_pct, capacity.extra_nodes AS extra_nodes,
  capacity.peak_orders AS peak_orders,
  forecast.forecast_orders AS forecast_orders, forecast.orders_lower AS orders_lower, forecast.orders_upper AS orders_upper,
  forecast.forecast_revenue_usd AS forecast_revenue_usd, forecast.revenue_lower AS revenue_lower, forecast.revenue_upper AS revenue_upper
)
DIMENSIONS (
  kpis.kpi_date AS kpi_date WITH SYNONYMS=('date','day') COMMENT='Activity date (data ends yesterday)',
  kpis.kpi_month AS DATE_TRUNC('month', kpi_date) COMMENT='Activity month',
  kpis.platform AS platform WITH SYNONYMS=('device','app','surface') COMMENT='Web, iOS or Android',
  countries.country_name AS country_name WITH SYNONYMS=('country','market'),
  countries.country_code AS country_code COMMENT='US, CA, GB, DE, TR, AE, JP, AU',
  countries.region AS region WITH SYNONYMS=('geo') COMMENT='North America, Europe, MEA, APAC',
  channels.channel_name AS channel_name WITH SYNONYMS=('acquisition channel','source','media source','marketing channel') COMMENT='Organic / SEO, Google Ads, Meta Ads, TikTok Ads, Affiliate, Referral',
  channels.channel_type AS channel_type,
  cal.holiday AS holiday WITH SYNONYMS=('shopping event','event') COMMENT='Black Friday, Cyber Monday, 11.11 Singles Day, Christmas Shopping, Winter Sale, Valentines, Summer Mega Sale, Back to School',
  cal.is_weekend AS is_weekend,
  categories.category AS category WITH SYNONYMS=('product category','department') COMMENT='Electronics, Fashion, Home & Living, Beauty, Sports & Outdoors, Grocery, Toys & Games, Books & Media',
  cat_daily.cat_date AS kpi_date, cat_daily.cat_platform AS platform,
  marketing.mkt_date AS mkt_date COMMENT='Marketing spend date', marketing.mkt_platform AS platform,
  campaigns.campaign_name AS campaign_name WITH SYNONYMS=('campaign','promotion','promo'), campaigns.campaign_category AS category,
  campaigns.campaign_type AS campaign_type COMMENT='Push, Email, Paid Social, Push + Email', campaigns.start_date AS start_date, campaigns.end_date AS end_date,
  ab.experiment_name AS experiment_name WITH SYNONYMS=('A/B test','experiment','test'), ab.ab_platform AS platform, ab.variant AS variant COMMENT='Control or Treatment',
  ab.verdict AS verdict COMMENT='Treatment wins / Control wins / Not significant', ab.ab_status AS status COMMENT='Running or Completed', ab.primary_metric AS primary_metric,
  retention.cohort_week AS cohort_week WITH SYNONYMS=('signup week','cohort'), retention.ret_platform AS platform, retention.ret_channel AS channel_name,
  retention.ret_country AS country_code, retention.ret_region AS region,
  funnel.signup_month AS signup_month, funnel.f_platform AS platform, funnel.f_channel AS channel_name, funnel.f_country AS country_code,
  sfunnel.session_date AS session_date, sfunnel.sf_platform AS platform, sfunnel.sf_country AS country_code,
  engagement.activity_date AS activity_date, engagement.e_platform AS platform,
  ltv.ltv_channel AS channel_name, ltv.ltv_country AS country_code, ltv.ltv_platform AS platform,
  budget.b_channel AS channel_name, budget.b_country AS country_code, budget.recommendation AS recommendation COMMENT='SCALE UP, MAINTAIN or CUT',
  health.h_platform AS platform, health.app_version AS app_version WITH SYNONYMS=('version','release','build'),
  capacity.cap_region AS region, capacity.service_name AS service_name WITH SYNONYMS=('service','system') COMMENT='Checkout, Payments, Cart',
  capacity.peak_date AS peak_date, capacity.cap_recommendation AS recommendation COMMENT='URGENT - scale before peak, SOON - add headroom, OK',
  forecast.forecast_date AS forecast_date, forecast.fc_series AS series, forecast.fc_region AS region, forecast.fc_platform AS platform
)
METRICS (
  kpis.total_dau AS SUM(kpis.dau) WITH SYNONYMS=('daily active users','active users') COMMENT='Sum of DAU over rows; divide by days for average DAU',
  kpis.total_signups AS SUM(kpis.signups) WITH SYNONYMS=('signups','registrations','new users'),
  kpis.total_sessions AS SUM(kpis.sessions) WITH SYNONYMS=('sessions','visits'),
  kpis.total_orders AS SUM(kpis.orders) WITH SYNONYMS=('orders','purchases','transactions'),
  kpis.total_revenue AS SUM(kpis.revenue_usd) WITH SYNONYMS=('revenue','GMV','sales'),
  kpis.aov AS DIV0(SUM(kpis.revenue_usd), SUM(kpis.orders)) WITH SYNONYMS=('AOV','average order value','basket size'),
  kpis.conversion_rate AS DIV0(SUM(kpis.orders), SUM(kpis.sessions)) WITH SYNONYMS=('conversion','CVR','session conversion') COMMENT='Orders per session',
  kpis.buyer_rate AS DIV0(SUM(kpis.buyers), SUM(kpis.dau)) COMMENT='Share of daily active users who ordered',
  kpis.cart_rate AS DIV0(SUM(kpis.cart_users), SUM(kpis.dau)) COMMENT='Share of DAU who added to cart',
  kpis.checkout_to_order AS DIV0(SUM(kpis.orders), SUM(kpis.checkout_users)) COMMENT='Orders per user who reached checkout',
  kpis.revenue_per_dau AS DIV0(SUM(kpis.revenue_usd), SUM(kpis.dau)) WITH SYNONYMS=('ARPDAU'),
  kpis.items_per_order AS DIV0(SUM(kpis.items), SUM(kpis.orders)),
  cat_daily.category_revenue AS SUM(cat_daily.cat_revenue),
  cat_daily.category_orders AS SUM(cat_daily.cat_orders),
  cat_daily.gross_margin AS SUM(cat_daily.gross_margin_usd) WITH SYNONYMS=('margin','profit'),
  cat_daily.gross_margin_pct AS DIV0(SUM(cat_daily.gross_margin_usd), SUM(cat_daily.cat_revenue)),
  marketing.total_spend AS SUM(marketing.spend_usd) WITH SYNONYMS=('marketing spend','ad spend','acquisition spend'),
  marketing.paid_signups AS SUM(marketing.mkt_signups),
  marketing.cac AS DIV0(SUM(marketing.spend_usd), SUM(marketing.mkt_signups)) WITH SYNONYMS=('CAC','cost per acquisition','cost per signup'),
  marketing.ctr AS DIV0(SUM(marketing.clicks), SUM(marketing.impressions)),
  retention.avg_d1_retention AS DIV0(SUM(retention.ret_d1 * retention.cohort_size), SUM(retention.cohort_size)),
  retention.avg_d7_retention AS DIV0(SUM(retention.ret_d7 * retention.cohort_size), SUM(retention.cohort_size)),
  retention.avg_d30_retention AS DIV0(SUM(retention.ret_d30 * retention.cohort_size), SUM(retention.cohort_size)),
  funnel.onboarding_rate AS DIV0(SUM(funnel.onboarding_complete), SUM(funnel.f_signups)),
  funnel.first_order_rate AS DIV0(SUM(funnel.first_order), SUM(funnel.f_signups)) WITH SYNONYMS=('signup to purchase conversion'),
  funnel.repeat_rate AS DIV0(SUM(funnel.repeat_buyer), SUM(funnel.first_order)) WITH SYNONYMS=('repeat purchase rate'),
  sfunnel.view_to_cart AS DIV0(SUM(sfunnel.added_to_cart), SUM(sfunnel.viewed_item)),
  sfunnel.cart_to_checkout AS DIV0(SUM(sfunnel.began_checkout), SUM(sfunnel.added_to_cart)),
  sfunnel.checkout_to_purchase AS DIV0(SUM(sfunnel.purchased), SUM(sfunnel.began_checkout)),
  sfunnel.session_checkout_error_rate AS DIV0(SUM(sfunnel.checkout_errors), SUM(sfunnel.began_checkout)),
  engagement.avg_stickiness AS AVG(engagement.stickiness) WITH SYNONYMS=('DAU/MAU','stickiness'),
  ltv.avg_predicted_ltv_d180 AS DIV0(SUM(ltv.predicted_ltv_d180_usd * ltv.ltv_users), SUM(ltv.ltv_users)) WITH SYNONYMS=('LTV','lifetime value'),
  ltv.avg_ltv_cac AS DIV0(SUM(ltv.ltv_cac * ltv.ltv_users), SUM(ltv.ltv_users)),
  ltv.avg_margin_roas_d180 AS DIV0(SUM(ltv.predicted_margin_roas_d180 * ltv.ltv_users), SUM(ltv.ltv_users)) WITH SYNONYMS=('ROAS','LTV to CAC'),
  budget.total_current_spend AS SUM(budget.current_daily_spend_usd),
  budget.total_recommended_spend AS SUM(budget.recommended_daily_spend_usd),
  health.checkout_error_rate AS DIV0(SUM(health.h_errors), SUM(health.h_checkouts)) WITH SYNONYMS=('error rate','checkout errors'),
  health.max_p95_latency AS MAX(health.p95_latency_ms),
  capacity.max_peak_utilisation AS MAX(capacity.peak_utilisation_pct),
  capacity.total_extra_nodes AS SUM(capacity.extra_nodes),
  forecast.total_forecast_orders AS SUM(forecast.forecast_orders) WITH SYNONYMS=('forecast orders','predicted orders'),
  forecast.total_forecast_revenue AS SUM(forecast.forecast_revenue_usd) WITH SYNONYMS=('predicted revenue','forecast')
)
COMMENT='Snow Shop product analytics: daily KPIs, categories, marketing, campaigns, A/B tests, retention, funnels, engagement, LTV, budget plan, platform health, capacity plan, forecasts';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_SV DIMENSIONS channels.channel_name METRICS kpis.total_revenue, kpis.conversion_rate, marketing.cac) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_AGENT
COMMENT='Snow Shop CoWork: product analytics, funnels, retention, experiments, marketing, capacity and forecasts'
PROFILE='{"display_name":"Snow Shop CoWork","color":"blue"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are CoWork, Snow Shop's analytics copilot for product managers, growth marketers and e-commerce operations. Lead with the direct answer and key number, then 2-3 concise insights and a recommended action. Format currency as $ with K/M suffixes, rates as %. Use charts for trends and comparisons."
  orchestration: "Use shop_analytics for all questions on DAU, signups, sessions, orders, revenue, AOV, conversion, cart and checkout rates, categories and margin, marketing spend, CAC, campaigns, retention cohorts, lifecycle and session funnels, stickiness, A/B tests, LTV, marketing budget plan, checkout errors / latency, capacity plan and order / revenue forecasts. Default time range is the last 30 days; daily data ends yesterday. For A/B tests report lift, p-value and verdict. For budget questions compare predicted 180-day LTV and margin ROAS with CAC."
  sample_questions:
    - question: "What drove revenue in the last 30 days: traffic, conversion or AOV?"
    - question: "Which acquisition channel has the best LTV to CAC?"
    - question: "Which A/B tests have a significant winner and what was the lift?"
    - question: "Where do sessions drop off between product view and purchase?"
    - question: "Which checkout services need scaling before the Christmas peak?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: shop_analytics
      description: "Snow Shop e-commerce (web + iOS + Android, 8 markets): daily KPIs by country/platform/channel, category revenue and margin, marketing spend and campaigns, A/B tests, retention cohorts, lifecycle and session funnels, DAU/WAU/MAU, LTV predictions, marketing budget plan, platform health, checkout capacity plan and ML order/revenue forecasts."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  shop_analytics:
    semantic_view: DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which acquisition channel has the best LTV to CAC?"}]}]}') AS resp;
