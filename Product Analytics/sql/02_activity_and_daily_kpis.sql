-- Snow Shop product analytics demo — 02: user activity, user summary, daily KPI fact, category + marketing facts
-- Return probability follows a power curve P(active on day n) = 0.30 * retention_mult * n^-0.45 (D1≈30%, D7≈12%, D30≈6%),
-- boosted by weekends, Q4 season, shopping events and campaigns. Purchase propensity comes from USERS.BUY_PROB.
USE SCHEMA DEMO.PRODUCT_ANALYTICS;

-- One row per day with the strongest running campaign
CREATE OR REPLACE TABLE CAMPAIGN_DAILY COMMENT = 'Campaign effect per calendar day (strongest running campaign)' AS
SELECT c.cal_date, MAX(m.traffic_lift) AS traffic_lift, MAX(m.conversion_lift) AS conversion_lift,
       MAX(m.discount_pct) AS discount_pct, MAX(m.campaign_name) AS campaign_name, COUNT(*) AS running_campaigns
FROM CAMPAIGNS m JOIN CALENDAR c ON c.cal_date BETWEEN m.start_date AND m.end_date
GROUP BY 1;

CREATE OR REPLACE TABLE USER_ACTIVITY COMMENT = 'One row per user per active day (days 0-179 since signup): sessions, funnel counts, orders, revenue' AS
WITH days AS (SELECT SEQ4() AS day_n FROM TABLE(GENERATOR(ROWCOUNT => 180))),
act AS (
  SELECT u.user_id, u.platform, d.day_n, DATEADD(day, d.day_n, u.signup_date) AS activity_date,
         u.buy_prob, u.base_aov_usd, k.is_weekend, k.event_mult, k.season_mult,
         COALESCE(m.conversion_lift, 1) AS conversion_lift, COALESCE(m.discount_pct, 0) AS discount_pct
  FROM USERS u
  JOIN days d ON DATEADD(day, d.day_n, u.signup_date) < CURRENT_DATE()
  JOIN CALENDAR k ON k.cal_date = DATEADD(day, d.day_n, u.signup_date)
  LEFT JOIN CAMPAIGN_DAILY m ON m.cal_date = k.cal_date
  WHERE d.day_n = 0
     OR UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) < LEAST(0.95, 0.30 * u.retention_mult * POWER(GREATEST(d.day_n, 1), -0.45)
          * IFF(k.is_weekend, 1.06, 1) * k.season_mult * POWER(k.event_mult, 0.5) * COALESCE(m.traffic_lift, 1))
),
s AS (
  SELECT act.*,
         1 + FLOOR(UNIFORM(0, 25, RANDOM()) / 10 * IFF(is_weekend, 1.2, 1)) AS sessions,
         IFF(UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) < LEAST(0.65, buy_prob * conversion_lift * POWER(event_mult, 0.7) * IFF(day_n = 0, 1.5, 1)), 1, 0) AS ordered,
         UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS r1, UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS r2, UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) AS r3
  FROM act
)
SELECT user_id, activity_date, day_n, sessions,
       sessions * (2 + FLOOR(r3 * 8)) AS product_views,
       IFF(ordered = 1, 1, IFF(r1 < 0.20, 1, 0)) AS carted,
       IFF(ordered = 1, 1, IFF(r1 < 0.20 AND r2 < 0.32, 1, 0)) AS checked_out,
       ordered AS orders,
       IFF(ordered = 1, 1 + FLOOR(r2 * 3.2), 0) AS items,
       IFF(ordered = 1, ROUND(base_aov_usd * (0.35 + r3 * 1.3) * (1 - discount_pct * 0.6) * POWER(event_mult, 0.15), 2), 0) AS revenue_usd,
       -- category of the order: weighted pick by category share (Q4 pulls towards Electronics / Toys)
       IFF(ordered = 1,
           CASE WHEN r2 < 0.14 * season_mult THEN 'Electronics' WHEN r2 < 0.36 THEN 'Fashion' WHEN r2 < 0.49 THEN 'Home & Living'
                WHEN r2 < 0.63 THEN 'Beauty' WHEN r2 < 0.72 THEN 'Sports & Outdoors' WHEN r2 < 0.88 THEN 'Grocery'
                WHEN r2 < 0.95 * LEAST(1.04, season_mult) THEN 'Toys & Games' ELSE 'Books & Media' END, NULL) AS order_category
FROM s;

-- User-level summary (lifetime, retention flags, funnel milestones) ---------------------------
-- Aggregate per user first, then add the random milestone flags (GROUP BY over RANDOM() would split users).
CREATE OR REPLACE TABLE USER_SUMMARY COMMENT = 'One row per user: lifetime activity, orders, revenue, retention flags, funnel milestones' AS
WITH agg AS (
  SELECT u.user_id, u.signup_date, u.country_code, u.platform, u.channel_id, u.segment, u.experiment_id, u.ab_variant, u.cac_usd,
         COUNT(*) AS active_days, MAX(a.day_n) AS last_active_day_n, SUM(a.sessions) AS sessions, SUM(a.product_views) AS product_views,
         SUM(a.carted) AS cart_days, SUM(a.orders) AS orders, SUM(a.items) AS items, SUM(a.revenue_usd) AS revenue_usd,
         MIN(IFF(a.orders > 0, a.day_n, NULL)) AS first_order_day_n,
         MIN(IFF(a.carted > 0, a.day_n, NULL)) AS first_cart_day_n,
         SUM(IFF(a.day_n <= 7, a.revenue_usd, 0)) AS rev_d7, SUM(IFF(a.day_n <= 30, a.revenue_usd, 0)) AS rev_d30,
         SUM(IFF(a.day_n <= 90, a.revenue_usd, 0)) AS rev_d90,
         MAX(IFF(a.day_n = 1, 1, 0)) AS ret_d1, MAX(IFF(a.day_n = 7, 1, 0)) AS ret_d7, MAX(IFF(a.day_n = 30, 1, 0)) AS ret_d30
  FROM USERS u JOIN USER_ACTIVITY a ON a.user_id = u.user_id
  GROUP BY u.user_id, u.signup_date, u.country_code, u.platform, u.channel_id, u.segment, u.experiment_id, u.ab_variant, u.cac_usd)
SELECT agg.*,
       IFF(UNIFORM(0, 100, RANDOM()) < IFF(experiment_id = 4 AND ab_variant = 'Treatment', 81, 68), 1, 0) AS onboarding_complete,
       IFF(orders >= 2, 1, 0) AS repeat_buyer,
       DATEDIFF(day, signup_date, CURRENT_DATE()) AS age_days
FROM agg;

-- Daily KPI fact ------------------------------------------------------------------------
CREATE OR REPLACE TABLE DAILY_KPIS COMMENT = 'Daily fact: date × country × platform × acquisition channel (users, sessions, funnel, orders, revenue)' AS
SELECT a.activity_date AS kpi_date, u.country_code, u.platform, u.channel_id,
       COUNT(*) AS dau, SUM(IFF(a.day_n = 0, 1, 0)) AS signups,
       SUM(a.sessions) AS sessions, SUM(a.product_views) AS product_views,
       SUM(a.carted) AS cart_users, SUM(a.checked_out) AS checkout_users,
       SUM(a.orders) AS orders, COUNT_IF(a.orders > 0) AS buyers, SUM(a.items) AS items,
       ROUND(SUM(a.revenue_usd), 2) AS revenue_usd
FROM USER_ACTIVITY a JOIN USERS u ON u.user_id = a.user_id
GROUP BY ALL;

-- Category fact -------------------------------------------------------------------------
CREATE OR REPLACE TABLE CATEGORY_DAILY COMMENT = 'Daily orders, items, revenue and gross margin per date × country × platform × category' AS
SELECT a.activity_date AS kpi_date, u.country_code, u.platform, a.order_category AS category,
       SUM(a.orders) AS orders, SUM(a.items) AS items, ROUND(SUM(a.revenue_usd), 2) AS revenue_usd,
       ROUND(SUM(a.revenue_usd) * MAX(c.margin), 2) AS gross_margin_usd
FROM USER_ACTIVITY a JOIN USERS u ON u.user_id = a.user_id JOIN CATEGORIES c ON c.category = a.order_category
WHERE a.orders > 0
GROUP BY ALL;

-- Marketing spend per channel ------------------------------------------------------------------
CREATE OR REPLACE TABLE MARKETING_DAILY COMMENT = 'Paid acquisition per date × channel × country × platform: signups, spend, impressions, clicks' AS
SELECT u.signup_date AS mkt_date, u.channel_id, u.country_code, u.platform,
       COUNT(*) AS signups, ROUND(SUM(u.cac_usd), 2) AS spend_usd,
       ROUND(COUNT(*) * (180 + UNIFORM(0, 140, RANDOM()))) AS impressions,
       ROUND(COUNT(*) * (4 + UNIFORM(0, 40, RANDOM()) / 10)) AS clicks
FROM USERS u WHERE u.channel_id <> 1
GROUP BY ALL;

SELECT (SELECT COUNT(*) FROM USER_ACTIVITY) activity_rows, (SELECT COUNT(*) FROM DAILY_KPIS) kpi_rows,
       (SELECT ROUND(AVG(ret_d1), 3) FROM USER_SUMMARY WHERE age_days > 1) d1,
       (SELECT ROUND(AVG(ret_d7), 3) FROM USER_SUMMARY WHERE age_days > 7) d7,
       (SELECT ROUND(AVG(ret_d30), 3) FROM USER_SUMMARY WHERE age_days > 30) d30,
       (SELECT SUM(dau) FROM DAILY_KPIS WHERE kpi_date = DATEADD(day, -1, CURRENT_DATE())) dau_yesterday,
       (SELECT SUM(orders) FROM DAILY_KPIS WHERE kpi_date = DATEADD(day, -1, CURRENT_DATE())) orders_yesterday,
       (SELECT SUM(revenue_usd) FROM DAILY_KPIS WHERE kpi_date = DATEADD(day, -1, CURRENT_DATE())) rev_yesterday;
