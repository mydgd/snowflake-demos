-- =====================================================================
-- Product Analytics demo - FULL SETUP (all numbered scripts in one file)
-- Run top-to-bottom in a new account as SYSADMIN.
-- =====================================================================
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE DATABASE IF NOT EXISTS DEMO;


-- >>>>>>>>>>>>>>>>>>>> 01_schema_and_dimensions.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Shop product analytics demo — 01: schema, dimensions, users
-- Synthetic data: e-commerce web + mobile app, 8 markets in 4 regions, 3 platforms, 6 acquisition channels,
-- 8 product categories, ~700k users signed up 2025-01-01 → yesterday. Run as SYSADMIN on ADAPTIVE_WH.

CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
CREATE SCHEMA IF NOT EXISTS DEMO.PRODUCT_ANALYTICS COMMENT = 'Snow Shop product analytics demo (funnels, retention, metric tree, user flows, A/B, forecasting, live telemetry)';
USE SCHEMA DEMO.PRODUCT_ANALYTICS;

-- Markets -------------------------------------------------------------------------
CREATE OR REPLACE TABLE COUNTRIES (
  country_code STRING, country_name STRING, region STRING, lat FLOAT, lon FLOAT,
  signup_share FLOAT, aov_mult FLOAT, conv_mult FLOAT, ios_share FLOAT, android_share FLOAT
) COMMENT = 'Markets with AOV / conversion multipliers and platform mix';
INSERT INTO COUNTRIES VALUES
 ('US','United States','North America',39.8,-98.6,0.24,1.00,1.00,0.34,0.20),
 ('CA','Canada','North America',56.1,-106.3,0.07,0.95,0.97,0.30,0.22),
 ('GB','United Kingdom','Europe',54.0,-2.0,0.14,0.92,1.05,0.32,0.22),
 ('DE','Germany','Europe',51.2,10.4,0.15,0.90,0.95,0.22,0.33),
 ('TR','Türkiye','MEA',39.0,35.2,0.16,0.55,1.10,0.14,0.48),
 ('AE','United Arab Emirates','MEA',23.4,53.8,0.06,1.25,0.92,0.42,0.28),
 ('JP','Japan','APAC',36.2,138.3,0.11,1.05,0.88,0.48,0.18),
 ('AU','Australia','APAC',-25.3,133.8,0.07,1.08,0.98,0.36,0.22);

-- Acquisition channels --------------------------------------------------------------
CREATE OR REPLACE TABLE CHANNELS (
  channel_id INT, channel_name STRING, channel_type STRING, base_cac FLOAT, quality_mult FLOAT, signup_share FLOAT
) COMMENT = 'Acquisition sources; quality_mult scales retention and purchase propensity';
INSERT INTO CHANNELS VALUES
 (1,'Organic / SEO','Organic',0.00,1.10,0.32),
 (2,'Google Ads','Paid Search',30.00,1.05,0.20),
 (3,'Meta Ads','Paid Social',26.00,0.92,0.16),
 (4,'TikTok Ads','Paid Social',21.00,0.78,0.12),
 (5,'Affiliate','Partner',17.00,0.95,0.10),
 (6,'Referral','Referral',9.00,1.25,0.10);

-- Product categories and catalogue ---------------------------------------------------
CREATE OR REPLACE TABLE CATEGORIES (
  category STRING, order_share FLOAT, avg_price FLOAT, margin FLOAT, price_elasticity FLOAT, q4_lift FLOAT, color STRING
) COMMENT = 'Product categories with order mix, price level, margin and elasticity (used by the Forecast Lab)';
INSERT INTO CATEGORIES VALUES
 ('Electronics',0.14,145.0,0.18,-1.6,0.80,'#29B5E8'),
 ('Fashion',0.22,48.0,0.52,-1.9,0.45,'#8B5CF6'),
 ('Home & Living',0.13,62.0,0.40,-1.3,0.40,'#F59E0B'),
 ('Beauty',0.14,29.0,0.58,-1.4,0.35,'#EC4899'),
 ('Sports & Outdoors',0.09,55.0,0.38,-1.2,0.20,'#10B981'),
 ('Grocery',0.16,22.0,0.24,-0.7,0.10,'#84CC16'),
 ('Toys & Games',0.07,34.0,0.42,-1.5,1.10,'#F97316'),
 ('Books & Media',0.05,18.0,0.30,-1.1,0.30,'#64748B');

CREATE OR REPLACE TABLE PRODUCTS COMMENT = '160 products (20 per category) with price, cost and elasticity' AS
SELECT ROW_NUMBER() OVER (ORDER BY c.category, g.n) AS product_id,
       'SKU-' || LPAD(ROW_NUMBER() OVER (ORDER BY c.category, g.n), 5, '0') AS sku,
       ARRAY_CONSTRUCT('Aurora','Polar','Glacier','Summit','Nordic','Frost','Arctic','Tundra')[MOD(g.n, 8)]::STRING || ' ' || c.category || ' ' || g.n AS product_name,
       c.category,
       ARRAY_CONSTRUCT('Aurora','Polar','Glacier','Summit','Nordic','Frost','Arctic','Tundra')[MOD(g.n, 8)]::STRING AS brand,
       ROUND(c.avg_price * (0.45 + MOD(g.n * 37, 100) / 90), 2) AS unit_price,
       ROUND(c.avg_price * (0.45 + MOD(g.n * 37, 100) / 90) * (1 - c.margin), 2) AS unit_cost,
       ROUND(c.price_elasticity * (0.8 + MOD(g.n * 13, 40) / 100), 2) AS price_elasticity
FROM CATEGORIES c CROSS JOIN (SELECT SEQ4() + 1 n FROM TABLE(GENERATOR(ROWCOUNT => 20))) g;

-- Calendar with shopping events (2025-01-01 .. today + 90 days) -----------------------
CREATE OR REPLACE TABLE CALENDAR COMMENT = 'Daily calendar with shopping events; includes the next 90 days for forecasting' AS
SELECT d AS cal_date, DAYOFWEEKISO(d) AS dow, DAYOFWEEKISO(d) >= 6 AS is_weekend,
  CASE WHEN MONTH(d)=11 AND DAYOFWEEKISO(d)=5 AND DAY(d) BETWEEN 23 AND 29 THEN 'Black Friday'
       WHEN MONTH(d) IN (11,12) AND DAYOFWEEKISO(d)=1 AND DATEDIFF(day, DATE_FROM_PARTS(YEAR(d),11,23), d) BETWEEN 3 AND 9 THEN 'Cyber Monday'
       WHEN MONTH(d)=11 AND DAY(d)=11 THEN '11.11 Singles Day'
       WHEN MONTH(d)=12 AND DAY(d) BETWEEN 10 AND 22 THEN 'Christmas Shopping'
       WHEN MONTH(d)=12 AND DAY(d) BETWEEN 26 AND 31 OR MONTH(d)=1 AND DAY(d) <= 7 THEN 'Winter Sale'
       WHEN MONTH(d)=2 AND DAY(d) BETWEEN 10 AND 14 THEN 'Valentines'
       WHEN MONTH(d)=7 AND DAY(d) BETWEEN 8 AND 14 THEN 'Summer Mega Sale'
       WHEN MONTH(d)=8 AND DAY(d) BETWEEN 15 AND 31 THEN 'Back to School'
       ELSE NULL END AS holiday,
  CASE WHEN MONTH(d)=11 AND DAYOFWEEKISO(d)=5 AND DAY(d) BETWEEN 23 AND 29 THEN 2.6
       WHEN MONTH(d) IN (11,12) AND DAYOFWEEKISO(d)=1 AND DATEDIFF(day, DATE_FROM_PARTS(YEAR(d),11,23), d) BETWEEN 3 AND 9 THEN 2.1
       WHEN MONTH(d)=11 AND DAY(d)=11 THEN 1.8
       WHEN MONTH(d)=12 AND DAY(d) BETWEEN 10 AND 22 THEN 1.45
       WHEN MONTH(d)=12 AND DAY(d) BETWEEN 26 AND 31 OR MONTH(d)=1 AND DAY(d) <= 7 THEN 1.25
       WHEN MONTH(d)=7 AND DAY(d) BETWEEN 8 AND 14 THEN 1.40
       WHEN MONTH(d)=8 AND DAY(d) BETWEEN 15 AND 31 THEN 1.12
       WHEN MONTH(d)=2 AND DAY(d) BETWEEN 10 AND 14 THEN 1.15
       ELSE 1.0 END AS event_mult,
  1 + 0.18 * GREATEST(0, MONTH(d) - 9) / 3 AS season_mult
FROM (SELECT DATEADD(day, SEQ4(), '2025-01-01'::DATE) d FROM TABLE(GENERATOR(ROWCOUNT => 1200)))
WHERE d <= DATEADD(day, 90, CURRENT_DATE());

-- Marketing campaigns (sitewide / category promos, push + email) -----------------------
CREATE OR REPLACE TABLE CAMPAIGNS COMMENT = 'Marketing campaigns: discount, channel and expected traffic / conversion lift' AS
SELECT ROW_NUMBER() OVER (ORDER BY start_date) AS campaign_id, campaign_name, category, campaign_type, start_date,
       DATEADD(day, duration_days - 1, start_date) AS end_date, discount_pct, traffic_lift, conversion_lift, spend_usd
FROM (
  SELECT ARRAY_CONSTRUCT('Flash Friday','Weekend Deals','App-Only Drop','Free Shipping Week','Loyalty Double Points','Category Spotlight')[MOD(s.n, 6)]::STRING AS campaign_name,
         IFF(MOD(s.n, 3) = 0, 'Sitewide', ARRAY_CONSTRUCT('Electronics','Fashion','Home & Living','Beauty','Sports & Outdoors','Grocery','Toys & Games','Books & Media')[MOD(s.n * 3, 8)]::STRING) AS category,
         ARRAY_CONSTRUCT('Push','Email','Paid Social','Push + Email')[MOD(s.n, 4)]::STRING AS campaign_type,
         DATEADD(day, s.n * 14 + 3, '2025-01-01'::DATE) AS start_date,
         IFF(MOD(s.n, 6) = 0, 3, 5) AS duration_days,
         ROUND(0.10 + MOD(s.n * 7, 4) * 0.05, 2) AS discount_pct,
         ROUND(1.06 + MOD(s.n * 5, 5) * 0.03, 2) AS traffic_lift,
         ROUND(1.08 + MOD(s.n * 3, 5) * 0.04, 2) AS conversion_lift,
         ROUND(15000 + MOD(s.n * 11, 9) * 4000, 0) AS spend_usd
  FROM (SELECT SEQ4() n FROM TABLE(GENERATOR(ROWCOUNT => 80))) s)
WHERE start_date <= DATEADD(day, 90, CURRENT_DATE());

-- App / web releases ---------------------------------------------------------------
CREATE OR REPLACE TABLE RELEASES (
  release_id INT, version STRING, platform STRING, release_date DATE, highlight STRING, conversion_uplift FLOAT, crash_mult FLOAT
) COMMENT = 'Product releases per platform with their measured effect on conversion and stability';
INSERT INTO RELEASES VALUES
 (1,'5.0','iOS','2025-02-10','New home feed',1.03,1.0),
 (2,'5.0','Android','2025-02-12','New home feed',1.03,1.1),
 (3,'W-2025.04','Web','2025-04-07','Faster search',1.04,1.0),
 (4,'5.4','iOS','2025-06-02','Apple Pay express checkout',1.06,1.0),
 (5,'5.4','Android','2025-06-04','Google Pay express checkout',1.05,1.2),
 (6,'W-2025.09','Web','2025-09-15','One-page checkout',1.07,1.0),
 (7,'6.0','iOS','2026-03-03','Visual search',1.04,1.1),
 (8,'6.0','Android','2026-03-05','Visual search',1.03,1.3),
 (9,'W-2026.06','Web','2026-06-09','AI shopping assistant',1.05,1.0),
 (10,'6.3','iOS','2026-10-06','Live shopping',1.03,1.0),
 (11,'6.3','Android','2026-10-08','Live shopping',1.02,1.4);

-- A/B experiments -----------------------------------------------------------------
CREATE OR REPLACE TABLE AB_EXPERIMENTS (
  experiment_id INT, experiment_name STRING, platform STRING, hypothesis STRING, primary_metric STRING,
  control_desc STRING, treatment_desc STRING, start_date DATE, end_date DATE, status STRING
) COMMENT = 'Product experiments; variant per user in USERS.AB_VARIANT';
INSERT INTO AB_EXPERIMENTS VALUES
 (1,'One-Page Checkout','Web','Collapsing 3 checkout steps into 1 lifts checkout→purchase conversion','Purchase conversion D7',
   '3-step checkout','1-page checkout', DATEADD(day,-80,CURRENT_DATE()), DATEADD(day,-35,CURRENT_DATE()),'Completed'),
 (2,'Personalised Home Feed','iOS','ML-ranked home feed raises view→cart rate and D1 return','D1 retention',
   'Editorial feed','Personalised feed', DATEADD(day,-65,CURRENT_DATE()), DATEADD(day,-20,CURRENT_DATE()),'Completed'),
 (3,'Free Shipping Threshold','Android','Lowering free-shipping from $50 to $35 raises conversion more than it lowers AOV','Purchase conversion D7',
   'Free shipping ≥ $50','Free shipping ≥ $35', DATEADD(day,-42,CURRENT_DATE()), NULL,'Running'),
 (4,'Onboarding Push Series','iOS','A 3-message welcome push series improves D7 retention','D7 retention',
   'No welcome push','3-push welcome series', DATEADD(day,-36,CURRENT_DATE()), NULL,'Running');

-- Users: ~700k signups with growth trend, weekend / event / campaign spikes ----------------
CREATE OR REPLACE TABLE SIGNUP_DAYS AS
SELECT c.cal_date,
  ROUND(950 * (1 + 0.30 * DATEDIFF(day, '2025-01-01', c.cal_date) / 365)
    * IFF(c.is_weekend, 1.15, 0.94) * c.season_mult * POWER(c.event_mult, 0.6)
    * IFF(EXISTS (SELECT 1 FROM CAMPAIGNS m WHERE c.cal_date BETWEEN m.start_date AND m.end_date), 1.08, 1)
    * (0.88 + UNIFORM(0, 24, RANDOM()) / 100)) AS signups
FROM CALENDAR c WHERE c.cal_date < CURRENT_DATE();

CREATE OR REPLACE TABLE USERS COMMENT = 'One row per registered user: market, platform, acquisition channel, A/B variant and latent propensities' AS
WITH g AS (
  SELECT d.cal_date AS signup_date,
         UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) rc, UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) rn,
         UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) rp, UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) rq,
         UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) rab, UNIFORM(0::FLOAT, 1::FLOAT, RANDOM()) rs
  FROM SIGNUP_DAYS d, TABLE(GENERATOR(ROWCOUNT => 3000)) x
  QUALIFY ROW_NUMBER() OVER (PARTITION BY d.cal_date ORDER BY RANDOM()) <= d.signups
),
cc AS (SELECT *, SUM(signup_share) OVER (ORDER BY country_code) - signup_share lo, SUM(signup_share) OVER (ORDER BY country_code) hi FROM COUNTRIES),
nn AS (SELECT *, SUM(signup_share) OVER (ORDER BY channel_id) - signup_share lo, SUM(signup_share) OVER (ORDER BY channel_id) hi FROM CHANNELS),
u AS (
  SELECT g.*, cc.country_code, cc.aov_mult, cc.conv_mult, nn.channel_id, nn.quality_mult, nn.base_cac,
         CASE WHEN g.rp < cc.ios_share THEN 'iOS' WHEN g.rp < cc.ios_share + cc.android_share THEN 'Android' ELSE 'Web' END AS platform
  FROM g JOIN cc ON g.rc >= cc.lo AND g.rc < cc.hi JOIN nn ON g.rn >= nn.lo AND g.rn < nn.hi
),
e AS (
  SELECT u.*, x.experiment_id, IFF(x.experiment_id IS NULL, NULL, IFF(u.rab < 0.5, 'Control', 'Treatment')) AS ab_variant
  FROM u LEFT JOIN AB_EXPERIMENTS x ON x.platform = u.platform AND u.signup_date BETWEEN x.start_date AND COALESCE(x.end_date, CURRENT_DATE())
)
SELECT ROW_NUMBER() OVER (ORDER BY signup_date, rq) AS user_id, signup_date, country_code, platform, channel_id,
       experiment_id, ab_variant,
       CASE WHEN rs < 0.12 THEN 'Deal Hunter' WHEN rs < 0.30 THEN 'Loyal Regular' WHEN rs < 0.55 THEN 'Occasional' ELSE 'Browser' END AS segment,
       -- latent retention multiplier
       ROUND(quality_mult * DECODE(platform, 'iOS', 1.15, 'Android', 1.02, 0.85)
         * IFF(experiment_id = 2 AND ab_variant = 'Treatment', 1.10, 1)
         * IFF(experiment_id = 4 AND ab_variant = 'Treatment', 1.12, 1)
         * (0.55 + rq * 0.9), 3) AS retention_mult,
       -- purchase propensity per active day
       ROUND(0.085 * quality_mult * conv_mult * DECODE(platform, 'iOS', 1.20, 'Android', 0.95, 0.90)
         * IFF(experiment_id = 1 AND ab_variant = 'Treatment', 1.22, 1)
         * IFF(experiment_id = 3 AND ab_variant = 'Treatment', 1.14, 1)
         * (0.35 + rq * 1.3), 4) AS buy_prob,
       ROUND(68 * aov_mult * IFF(experiment_id = 3 AND ab_variant = 'Treatment', 0.93, 1) * (0.75 + rab * 0.5), 2) AS base_aov_usd,
       IFF(channel_id = 1, 0, ROUND(base_cac * DECODE(platform, 'iOS', 1.25, 'Android', 0.90, 1.0) * (0.75 + rab * 0.5), 2)) AS cac_usd
FROM e;

SELECT COUNT(*) users, MIN(signup_date), MAX(signup_date), COUNT_IF(experiment_id IS NOT NULL) in_experiments FROM USERS;


-- >>>>>>>>>>>>>>>>>>>> 02_activity_and_daily_kpis.sql <<<<<<<<<<<<<<<<<<<<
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


-- >>>>>>>>>>>>>>>>>>>> 03_events_services_live.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Shop product analytics demo — 03: clickstream events, platform service capacity, live + action tables
USE SCHEMA DEMO.PRODUCT_ANALYTICS;

-- Session-level clickstream (Amplitude/Mixpanel-style export) for the last 7 days, exploded from USER_ACTIVITY.
-- Per session: session_start → search/view_item ×N → add_to_cart → begin_checkout → (checkout_error) → purchase → session_end.
-- About 9% of sessions have no session_end (app killed / tab closed) so flows show real drop-off.
CREATE OR REPLACE TABLE SHOP_EVENTS COMMENT = 'Raw clickstream events (last 7 days): one row per event with session, platform, market, product and latency' AS
WITH s AS (
  SELECT a.user_id, a.activity_date, a.sessions, a.carted, a.checked_out, a.orders, a.revenue_usd, a.order_category,
         u.platform, u.country_code, u.channel_id, x.sess_no
  FROM USER_ACTIVITY a
  JOIN USERS u ON u.user_id = a.user_id
  JOIN (SELECT SEQ4() + 1 sess_no FROM TABLE(GENERATOR(ROWCOUNT => 4))) x ON x.sess_no <= a.sessions
  WHERE a.activity_date >= DATEADD(day, -7, CURRENT_DATE())
),
s2 AS (
  SELECT s.*, UUID_STRING() AS session_id,
    DATEADD(second, UNIFORM(0, 86399, RANDOM()), s.activity_date::TIMESTAMP_NTZ) AS session_ts,
    UNIFORM(1, 7, RANDOM()) AS nv,
    UNIFORM(0, 9, RANDOM()) AS seed,
    (sess_no = 1 AND carted = 1) OR UNIFORM(1, 100, RANDOM()) <= 6 AS is_cart,
    sess_no = 1 AND checked_out = 1 AS is_co,
    sess_no = 1 AND orders = 1 AS is_buy,
    UNIFORM(1, 1000, RANDOM()) <= DECODE(platform, 'Android', 70, 'iOS', 35, 45) AS is_err,
    UNIFORM(1, 100, RANDOM()) <= 9 AS dropped,
    DECODE(platform, 'iOS', '6.3', 'Android', '6.3', 'W-2026.06') AS app_version
  FROM s
),
e AS (
  SELECT s2.*, k.k AS step,
    CASE WHEN k.k = 0 THEN 'session_start'
         WHEN k.k <= s2.nv THEN IFF(k.k = 1 AND s2.seed < 6 OR MOD(k.k * 7 + s2.seed, 5) = 0, 'search', 'view_item')
         WHEN k.k = s2.nv + 1 THEN IFF(s2.is_cart, 'add_to_cart', NULL)
         WHEN k.k = s2.nv + 2 THEN IFF(s2.is_co OR s2.is_buy, 'begin_checkout', NULL)
         WHEN k.k = s2.nv + 3 THEN IFF((s2.is_co OR s2.is_buy) AND s2.is_err, 'checkout_error', NULL)
         WHEN k.k = s2.nv + 4 THEN IFF(s2.is_buy, 'purchase', NULL)
         WHEN k.k = s2.nv + 5 THEN IFF(s2.dropped AND NOT s2.is_buy, NULL, 'session_end') END AS event_name
  FROM s2 JOIN (SELECT SEQ4() k FROM TABLE(GENERATOR(ROWCOUNT => 13))) k ON k.k <= s2.nv + 5
)
SELECT UUID_STRING() AS event_id,
       DATEADD(second, step * UNIFORM(8, 70, RANDOM()), session_ts) AS event_ts,
       user_id, session_id, event_name, platform, country_code, channel_id, app_version,
       IFF(event_name IN ('view_item', 'add_to_cart', 'purchase'), UNIFORM(1, 160, RANDOM()), NULL) AS product_id,
       IFF(event_name = 'purchase', order_category, NULL) AS category,
       IFF(event_name = 'purchase', revenue_usd, NULL) AS revenue_usd,
       ROUND(DECODE(country_code, 'US', 140, 'CA', 150, 'GB', 120, 'DE', 115, 'TR', 210, 'AE', 190, 'JP', 170, 'AU', 230)
             * IFF(event_name IN ('begin_checkout', 'purchase', 'checkout_error'), 1.8, 1) * (0.7 + UNIFORM(0, 80, RANDOM()) / 100)) AS latency_ms
FROM e WHERE event_name IS NOT NULL;

-- Platform services per region (state metric: request capacity / headroom) -----------------------
CREATE OR REPLACE TABLE PLATFORM_SERVICES COMMENT = 'Backend services per region; capacity in requests per second (RPS)' AS
WITH r AS (SELECT region, SUM(signup_share) share FROM COUNTRIES GROUP BY 1),
sv AS (SELECT * FROM VALUES ('Search',9.0),('Catalog',14.0),('Recommendations',7.0),('Cart',3.2),('Checkout',1.4),('Payments',0.9) AS t(service_name, rps_per_100_dau)),
d AS (SELECT MEDIAN(dau) peak_dau FROM (SELECT kpi_date, SUM(dau) dau FROM DAILY_KPIS WHERE kpi_date >= DATEADD(day, -28, CURRENT_DATE()) GROUP BY 1))
SELECT ROW_NUMBER() OVER (ORDER BY r.region, sv.service_name) AS service_id, r.region, sv.service_name,
       r.region || '-' || UPPER(SUBSTR(sv.service_name, 1, 4)) AS cluster_name,
       ROUND(d.peak_dau * r.share * sv.rps_per_100_dau / 100 * 0.6) AS peak_rps_7d,
       -- capacity sized for a typical day: Europe / MEA checkout + payments have the least headroom
       ROUND(d.peak_dau * r.share * sv.rps_per_100_dau / 100 * 0.6
             * CASE WHEN sv.service_name IN ('Checkout', 'Payments') AND r.region IN ('Europe', 'MEA') THEN 1.45
                    WHEN sv.service_name IN ('Checkout', 'Payments') THEN 1.85 WHEN sv.service_name = 'Cart' THEN 2.3 ELSE 2.0 END) AS capacity_rps,
       DECODE(sv.service_name, 'Checkout', 450, 'Payments', 600, 'Search', 250, 300) AS latency_slo_ms,
       6 AS node_count
FROM r CROSS JOIN sv CROSS JOIN d;

-- Hourly request load (30 days) with lunch + evening peaks per region timezone -------------------
CREATE OR REPLACE TABLE SERVICE_LOAD_HOURLY COMMENT = 'Hourly requests per second per service, last 30 days' AS
SELECT s.service_id, s.region, s.service_name, DATEADD(hour, h.h, DATEADD(day, -30, CURRENT_DATE())::TIMESTAMP_NTZ) AS hour_ts,
       ROUND(s.peak_rps_7d * (0.30 + 0.30 * EXP(-POWER(MOD(HOUR(DATEADD(hour, h.h, DATEADD(day, -30, CURRENT_DATE())::TIMESTAMP_NTZ))
             + DECODE(s.region, 'North America', 0, 'Europe', 6, 'MEA', 8, 'APAC', 14) + 24, 24) - 13, 2) / 8)
             + 0.70 * EXP(-POWER(MOD(HOUR(DATEADD(hour, h.h, DATEADD(day, -30, CURRENT_DATE())::TIMESTAMP_NTZ))
             + DECODE(s.region, 'North America', 0, 'Europe', 6, 'MEA', 8, 'APAC', 14) + 24, 24) - 21, 2) / 6))
             * (0.9 + UNIFORM(0, 20, RANDOM()) / 100)) AS rps,
       s.capacity_rps
FROM PLATFORM_SERVICES s CROSS JOIN (SELECT SEQ4() h FROM TABLE(GENERATOR(ROWCOUNT => 720))) h;

-- Live tables written by SP_STREAM_SHOP_EVENTS --------------------------------------------------
CREATE OR REPLACE TABLE LIVE_SHOP_EVENTS (
  event_id STRING, event_ts TIMESTAMP_NTZ, user_id INT, event_name STRING, platform STRING, country_code STRING,
  channel_id INT, product_id INT, category STRING, revenue_usd FLOAT, latency_ms INT
) COMMENT = 'Near real-time clickstream (last 24 h), written by the stream procedure';

CREATE OR REPLACE TABLE LIVE_SERVICE_METRICS (
  event_ts TIMESTAMP_NTZ, service_id INT, region STRING, service_name STRING, rps INT, capacity_rps INT,
  utilisation_pct FLOAT, p95_latency_ms INT, error_rate_pct FLOAT, conversion_pct FLOAT, alert STRING
) COMMENT = 'Live service health snapshots per region (last 30 min)';

-- Action table written by the app -----------------------------------------------------------------
CREATE OR REPLACE TABLE SHOP_ACTIONS (
  action_id STRING DEFAULT UUID_STRING(), created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  action_type STRING, target STRING, details STRING, expected_impact_usd FLOAT,
  status STRING DEFAULT 'Submitted', created_by STRING
) COMMENT = 'Actions launched from the app: campaigns, budget shifts, capacity scaling, experiment rollouts';

SELECT (SELECT COUNT(*) FROM SHOP_EVENTS) events, (SELECT COUNT(DISTINCT session_id) FROM SHOP_EVENTS) sessions,
       (SELECT COUNT(*) FROM PLATFORM_SERVICES) services, (SELECT COUNT(*) FROM SERVICE_LOAD_HOURLY) load_rows;


-- >>>>>>>>>>>>>>>>>>>> 04_analytic_views.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Shop product analytics demo — 04: analytic views (engagement, retention, funnels, A/B, marketing, categories)
USE SCHEMA DEMO.PRODUCT_ANALYTICS;

CREATE OR REPLACE VIEW V_DAILY_KPIS_ENRICHED COMMENT = 'Daily KPI fact joined to markets, channels, calendar and campaigns' AS
SELECT k.*, c.country_name, c.region, n.channel_name, n.channel_type,
       cal.is_weekend, cal.holiday, m.campaign_name,
       ROUND(k.orders / NULLIF(k.sessions, 0), 4) AS session_conversion,
       ROUND(k.revenue_usd / NULLIF(k.orders, 0), 2) AS aov_usd
FROM DAILY_KPIS k
JOIN COUNTRIES c USING (country_code) JOIN CHANNELS n USING (channel_id)
JOIN CALENDAR cal ON cal.cal_date = k.kpi_date
LEFT JOIN CAMPAIGN_DAILY m ON m.cal_date = k.kpi_date;

-- DAU / WAU / MAU and stickiness via HLL sketches, per platform
CREATE OR REPLACE TABLE ENGAGEMENT_DAILY COMMENT = 'DAU, WAU, MAU per platform per day (HLL)' AS
WITH d AS (SELECT u.platform, a.activity_date, HLL_EXPORT(HLL_ACCUMULATE(a.user_id)) h
           FROM USER_ACTIVITY a JOIN USERS u USING (user_id) GROUP BY 1, 2),
dates AS (SELECT DISTINCT platform, activity_date FROM d WHERE activity_date >= '2025-02-01')
SELECT x.platform, x.activity_date,
  HLL_ESTIMATE(HLL_COMBINE(IFF(d.activity_date = x.activity_date, HLL_IMPORT(d.h), NULL))) AS dau,
  HLL_ESTIMATE(HLL_COMBINE(IFF(d.activity_date > DATEADD(day, -7, x.activity_date), HLL_IMPORT(d.h), NULL))) AS wau,
  HLL_ESTIMATE(HLL_COMBINE(HLL_IMPORT(d.h))) AS mau
FROM dates x JOIN d ON d.platform = x.platform AND d.activity_date BETWEEN DATEADD(day, -29, x.activity_date) AND x.activity_date
GROUP BY 1, 2;

CREATE OR REPLACE VIEW V_ENGAGEMENT COMMENT = 'DAU/WAU/MAU and stickiness (DAU/MAU) per platform' AS
SELECT e.*, ROUND(e.dau / NULLIF(e.mau, 0), 3) AS stickiness FROM ENGAGEMENT_DAILY e;

-- Retention cohorts (weekly)
CREATE OR REPLACE VIEW V_RETENTION_COHORTS COMMENT = 'Weekly signup cohorts with D1/D7/D30 retention and 30-day revenue per user' AS
SELECT DATE_TRUNC(week, s.signup_date) AS cohort_week, s.platform, n.channel_name, s.country_code, c.region,
       COUNT(*) AS cohort_size,
       AVG(IFF(s.age_days > 1, s.ret_d1, NULL)) AS d1_retention,
       AVG(IFF(s.age_days > 7, s.ret_d7, NULL)) AS d7_retention,
       AVG(IFF(s.age_days > 30, s.ret_d30, NULL)) AS d30_retention,
       AVG(IFF(s.age_days > 30, s.rev_d30, NULL)) AS rev_d30_per_user
FROM USER_SUMMARY s JOIN CHANNELS n USING (channel_id) JOIN COUNTRIES c USING (country_code)
GROUP BY ALL;

CREATE OR REPLACE TABLE RETENTION_CURVE COMMENT = 'Retention by day since signup per platform × signup month (cohort triangle)' AS
WITH c AS (SELECT platform, DATE_TRUNC(month, signup_date) cohort_month, COUNT(*) n FROM USERS GROUP BY 1, 2),
a AS (SELECT u.platform, DATE_TRUNC(month, u.signup_date) cohort_month, a.day_n, COUNT(*) active, SUM(a.revenue_usd) revenue
      FROM USER_ACTIVITY a JOIN USERS u USING (user_id) GROUP BY 1, 2, 3)
SELECT a.platform, a.cohort_month, a.day_n, c.n AS cohort_size, a.active,
       ROUND(a.active / c.n, 4) AS retention,
       ROUND(SUM(a.revenue) OVER (PARTITION BY a.platform, a.cohort_month ORDER BY a.day_n) / c.n, 4) AS cum_rev_per_user_usd
FROM a JOIN c USING (platform, cohort_month)
WHERE DATEADD(day, a.day_n, LAST_DAY(a.cohort_month)) < CURRENT_DATE();

-- Lifecycle funnel (strict order): signup → onboarding → first add-to-cart → first order → repeat order
CREATE OR REPLACE VIEW V_FUNNEL COMMENT = 'Customer lifecycle funnel (strict order): signup → onboarding → first cart → first order → repeat buyer' AS
SELECT s.platform, n.channel_name, s.country_code, DATE_TRUNC(month, s.signup_date) AS signup_month,
       COUNT(*) AS signups,
       SUM(s.onboarding_complete) AS onboarding_complete,
       COUNT_IF(s.onboarding_complete = 1 AND s.first_cart_day_n IS NOT NULL) AS first_cart,
       COUNT_IF(s.onboarding_complete = 1 AND s.first_cart_day_n IS NOT NULL AND s.first_order_day_n IS NOT NULL) AS first_order,
       COUNT_IF(s.onboarding_complete = 1 AND s.first_cart_day_n IS NOT NULL AND s.first_order_day_n IS NOT NULL AND s.repeat_buyer = 1) AS repeat_buyer
FROM USER_SUMMARY s JOIN CHANNELS n USING (channel_id)
GROUP BY ALL;

-- Session funnel from raw clickstream (last 7 days)
CREATE OR REPLACE VIEW V_SESSION_FUNNEL COMMENT = 'Session funnel from SHOP_EVENTS: sessions → product view → add to cart → checkout → purchase, per platform / market / day' AS
WITH s AS (
  SELECT session_id, ANY_VALUE(platform) platform, ANY_VALUE(country_code) country_code, MIN(event_ts)::DATE AS session_date,
         MAX(IFF(event_name = 'view_item', 1, 0)) viewed, MAX(IFF(event_name = 'add_to_cart', 1, 0)) carted,
         MAX(IFF(event_name = 'begin_checkout', 1, 0)) checkout, MAX(IFF(event_name = 'purchase', 1, 0)) purchased,
         MAX(IFF(event_name = 'checkout_error', 1, 0)) had_error
  FROM SHOP_EVENTS GROUP BY 1)
SELECT session_date, platform, country_code, COUNT(*) sessions, SUM(viewed) viewed_item, SUM(carted) added_to_cart,
       SUM(checkout) began_checkout, SUM(purchased) purchased, SUM(had_error) checkout_errors
FROM s GROUP BY ALL;

-- A/B test results with two-proportion z-test (logistic approximation of the normal CDF)
CREATE OR REPLACE VIEW V_AB_RESULTS COMMENT = 'A/B experiment results per variant with lift and p-value on the primary metric' AS
WITH v AS (
  SELECT e.experiment_id, e.experiment_name, e.platform, e.primary_metric, e.status, e.start_date, e.end_date,
         e.control_desc, e.treatment_desc, s.ab_variant AS variant,
         COUNT(*) AS users,
         AVG(s.ret_d1) AS d1_retention, AVG(IFF(s.age_days > 7, s.ret_d7, NULL)) AS d7_retention,
         AVG(IFF(s.first_order_day_n <= 7, 1, 0)) AS purchase_conv_d7,
         AVG(s.rev_d7) AS rev_d7_per_user, AVG(s.revenue_usd / NULLIF(s.orders, 0)) AS aov_usd,
         AVG(s.onboarding_complete) AS onboarding_rate,
         AVG(CASE e.experiment_id WHEN 2 THEN s.ret_d1 WHEN 4 THEN IFF(s.age_days > 7, s.ret_d7, NULL)
                                  ELSE IFF(s.first_order_day_n <= 7, 1, 0) END) AS primary_rate
  FROM USER_SUMMARY s JOIN AB_EXPERIMENTS e USING (experiment_id)
  GROUP BY ALL
),
p AS (
  SELECT c.experiment_id, c.primary_rate pc, tr.primary_rate pt, c.users nc, tr.users nt,
         (c.primary_rate * c.users + tr.primary_rate * tr.users) / (c.users + tr.users) pp
  FROM v c JOIN v tr ON tr.experiment_id = c.experiment_id AND c.variant = 'Control' AND tr.variant = 'Treatment'
),
z AS (SELECT experiment_id, pc, pt, (pt - pc) / NULLIF(SQRT(pp * (1 - pp) * (1 / nc + 1 / nt)), 0) AS z_score FROM p)
SELECT v.*, ROUND((z.pt - z.pc) / NULLIF(z.pc, 0), 4) AS primary_lift, ROUND(z.z_score, 2) AS z_score,
       ROUND(2 * (1 - 1 / (1 + EXP(-1.702 * ABS(z.z_score)))), 5) AS p_value,
       CASE WHEN 2 * (1 - 1 / (1 + EXP(-1.702 * ABS(z.z_score)))) < 0.05 THEN IFF(z.z_score > 0, 'Treatment wins', 'Control wins')
            ELSE 'Not significant' END AS verdict
FROM v JOIN z USING (experiment_id);

-- Marketing performance per channel × market (mature cohorts for ROAS)
CREATE OR REPLACE VIEW V_MARKETING_PERFORMANCE COMMENT = 'Acquisition performance per channel × country: spend, signups, CAC, D30 ROAS (mature cohorts), retention' AS
WITH sp AS (SELECT channel_id, country_code, SUM(spend_usd) spend_usd, SUM(signups) signups, SUM(impressions) impressions, SUM(clicks) clicks
            FROM MARKETING_DAILY GROUP BY 1, 2),
rv AS (SELECT channel_id, country_code, COUNT(*) users,
              SUM(IFF(age_days > 30, rev_d30, 0)) rev_d30_mature, SUM(IFF(age_days > 30, cac_usd, 0)) spend_mature_30,
              SUM(revenue_usd) rev_to_date, AVG(ret_d1) d1, AVG(IFF(age_days > 7, ret_d7, NULL)) d7, AVG(IFF(age_days > 30, ret_d30, NULL)) d30,
              AVG(IFF(first_order_day_n IS NOT NULL, 1, 0)) buyer_rate
       FROM USER_SUMMARY GROUP BY 1, 2)
SELECT n.channel_name, n.channel_type, rv.country_code, co.region, rv.users,
       COALESCE(sp.spend_usd, 0) spend_usd, sp.impressions, sp.clicks,
       ROUND(sp.spend_usd / NULLIF(sp.signups, 0), 2) AS cac_usd,
       ROUND(rv.rev_d30_mature / NULLIF(rv.spend_mature_30, 0), 3) AS roas_d30,
       ROUND(rv.rev_to_date / NULLIF(sp.spend_usd, 0), 3) AS roas_to_date,
       rv.d1 AS d1_retention, rv.d7 AS d7_retention, rv.d30 AS d30_retention, rv.buyer_rate, rv.rev_to_date
FROM rv JOIN CHANNELS n USING (channel_id) JOIN COUNTRIES co USING (country_code)
LEFT JOIN sp ON sp.channel_id = rv.channel_id AND sp.country_code = rv.country_code;

-- Category performance with margin
CREATE OR REPLACE VIEW V_CATEGORY_PERFORMANCE COMMENT = 'Category orders, revenue, AOV and gross margin per day × market × platform' AS
SELECT d.*, c.region, ROUND(d.revenue_usd / NULLIF(d.orders, 0), 2) AS aov_usd, k.price_elasticity
FROM CATEGORY_DAILY d JOIN COUNTRIES c USING (country_code) JOIN CATEGORIES k USING (category);

-- Platform health from raw events (checkout errors, latency per platform × version)
CREATE OR REPLACE VIEW V_PLATFORM_HEALTH COMMENT = 'Checkout error rate and latency per platform / app version (last 7 days of events)' AS
SELECT platform, app_version, COUNT_IF(event_name = 'session_start') AS sessions,
       COUNT_IF(event_name = 'begin_checkout') AS checkouts, COUNT_IF(event_name = 'checkout_error') AS checkout_errors,
       ROUND(100 * COUNT_IF(event_name = 'checkout_error') / NULLIF(COUNT_IF(event_name = 'begin_checkout'), 0), 2) AS checkout_error_pct,
       ROUND(AVG(latency_ms)) AS avg_latency_ms, ROUND(APPROX_PERCENTILE(latency_ms, 0.95)) AS p95_latency_ms
FROM SHOP_EVENTS GROUP BY ALL;

SELECT experiment_name, variant, users, ROUND(primary_rate, 4) rate, primary_lift, p_value, verdict FROM V_AB_RESULTS ORDER BY 1, 2;


-- >>>>>>>>>>>>>>>>>>>> 05_streaming_procedure.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Shop product analytics demo — 05: live streaming procedure
-- Called by the app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N clickstream events from recently active users, writes one health snapshot per service × region
-- (RPS follows the regional lunch / evening peak, with rare surges, latency and checkout-error spikes) with alerts, trims old rows.

CREATE OR REPLACE PROCEDURE DEMO.PRODUCT_ANALYTICS.SP_STREAM_SHOP_EVENTS(N_EVENTS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates a batch of live clickstream events and service health snapshots; called by the Snow Shop app while it is open'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
  max_id INT;
BEGIN
  SELECT MAX(user_id) INTO :max_id FROM DEMO.PRODUCT_ANALYTICS.USERS;

  INSERT INTO DEMO.PRODUCT_ANALYTICS.LIVE_SHOP_EVENTS
  SELECT UUID_STRING(), DATEADD(millisecond, -UNIFORM(0, 5000, RANDOM()), :ts), u.user_id, g.ev,
         u.platform, u.country_code, u.channel_id,
         IFF(g.ev IN ('view_item', 'add_to_cart', 'purchase'), p.product_id, NULL),
         IFF(g.ev IN ('view_item', 'add_to_cart', 'purchase'), p.category, NULL),
         IFF(g.ev = 'purchase', ROUND(p.unit_price * UNIFORM(1, 3, RANDOM()), 2), NULL),
         ROUND(DECODE(u.country_code, 'US', 140, 'CA', 150, 'GB', 120, 'DE', 115, 'TR', 210, 'AE', 190, 'JP', 170, 'AU', 230)
               * (0.7 + UNIFORM(0, 80, RANDOM()) / 100))
  FROM (SELECT :max_id - UNIFORM(0, 200000, RANDOM()) AS uid, UNIFORM(1, 160, RANDOM()) AS pid,
               CASE WHEN r <= 12 THEN 'session_start' WHEN r <= 26 THEN 'search' WHEN r <= 66 THEN 'view_item'
                    WHEN r <= 76 THEN 'add_to_cart' WHEN r <= 81 THEN 'begin_checkout' WHEN r <= 85 THEN 'purchase'
                    WHEN r <= 86 THEN 'checkout_error' ELSE 'session_end' END AS ev
        FROM (SELECT UNIFORM(1, 100, RANDOM()) r FROM TABLE(GENERATOR(ROWCOUNT => :N_EVENTS)))) g
  JOIN DEMO.PRODUCT_ANALYTICS.USERS u ON u.user_id = g.uid
  JOIN DEMO.PRODUCT_ANALYTICS.PRODUCTS p ON p.product_id = g.pid;

  INSERT INTO DEMO.PRODUCT_ANALYTICS.LIVE_SERVICE_METRICS
  SELECT :ts, service_id, region, service_name, rps, capacity_rps, ROUND(100 * rps / capacity_rps, 1), lat, err, conv,
    CASE WHEN rps / capacity_rps >= 0.9 THEN 'Capacity saturation - scale out ' || service_name
         WHEN service_name IN ('Checkout', 'Payments') AND err >= 2.5 THEN 'Checkout error spike - check payment gateway'
         WHEN lat >= latency_slo_ms THEN 'p95 latency above SLO - reroute / scale'
         WHEN service_name = 'Checkout' AND conv < 2.0 THEN 'Conversion drop vs baseline - check checkout flow' ELSE NULL END
  FROM (
    SELECT s.service_id, s.region, s.service_name, s.capacity_rps, s.latency_slo_ms,
      ROUND(s.peak_rps_7d * (0.30 + 0.30 * EXP(-POWER(MOD(HOUR(:ts) + DECODE(s.region, 'North America', 0, 'Europe', 6, 'MEA', 8, 'APAC', 14) + 24, 24) - 13, 2) / 8)
            + 0.70 * EXP(-POWER(MOD(HOUR(:ts) + DECODE(s.region, 'North America', 0, 'Europe', 6, 'MEA', 8, 'APAC', 14) + 24, 24) - 21, 2) / 6))
            * (0.92 + UNIFORM(0, 16, RANDOM()) / 100) * IFF(UNIFORM(1, 100, RANDOM()) <= 4, 1.9, 1)) AS rps,
      ROUND(s.latency_slo_ms * 0.45 * (0.8 + UNIFORM(0, 50, RANDOM()) / 100) + IFF(UNIFORM(1, 100, RANDOM()) <= 3, s.latency_slo_ms * 0.8, 0)) AS lat,
      ROUND(0.3 + UNIFORM(0, 60, RANDOM()) / 100 + IFF(UNIFORM(1, 100, RANDOM()) <= 3, 2.6, 0), 2) AS err,
      ROUND(3.4 + UNIFORM(-80, 80, RANDOM()) / 100 - IFF(UNIFORM(1, 100, RANDOM()) <= 3, 1.8, 0), 2) AS conv
    FROM DEMO.PRODUCT_ANALYTICS.PLATFORM_SERVICES s);

  DELETE FROM DEMO.PRODUCT_ANALYTICS.LIVE_SHOP_EVENTS WHERE event_ts < DATEADD(hour, -24, :ts);
  DELETE FROM DEMO.PRODUCT_ANALYTICS.LIVE_SERVICE_METRICS WHERE event_ts < DATEADD(minute, -30, :ts);
  RETURN 'ok ' || :N_EVENTS;
END;
$$;

-- Manual test
CALL DEMO.PRODUCT_ANALYTICS.SP_STREAM_SHOP_EVENTS(60);


-- >>>>>>>>>>>>>>>>>>>> 06_forecasting_ltv_plans.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Shop product analytics demo — 06: forecasting, LTV prediction, marketing budget + checkout capacity plan
-- Same SQL as "Product Analytics/Machine Learning/snow_shop_forecasting.ipynb".
-- Multi-series SNOWFLAKE.ML.FORECAST per region × platform for daily orders and revenue,
-- with weekend / shopping-event / campaign features (all known in advance from CALENDAR + CAMPAIGNS).
-- Model inputs are fully qualified: ML.FORECAST resolves INPUT_DATA outside the script's USE SCHEMA.
USE SCHEMA DEMO.PRODUCT_ANALYTICS;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT k.region || ' | ' || k.platform AS series, k.kpi_date::TIMESTAMP_NTZ AS ts,
       SUM(k.orders)::FLOAT AS orders, SUM(k.revenue_usd)::FLOAT AS revenue,
       MAX(IFF(k.is_weekend, 1, 0)) AS is_weekend, MAX(c.event_mult) AS event_mult,
       MAX(IFF(k.campaign_name IS NOT NULL, 1, 0)) AS campaign_active
FROM V_DAILY_KPIS_ENRICHED k JOIN CALENDAR c ON c.cal_date = k.kpi_date
WHERE k.kpi_date >= '2025-03-01'   -- skip the launch ramp of the synthetic user base
GROUP BY 1, 2;

CREATE OR REPLACE VIEW FCST_TRAIN_ORD AS SELECT series, ts, orders, is_weekend, event_mult, campaign_active FROM FCST_TRAIN;
CREATE OR REPLACE VIEW FCST_TRAIN_REV AS SELECT series, ts, revenue, is_weekend, event_mult, campaign_active FROM FCST_TRAIN;

-- Backtest: train until 60 days ago, score the held-out 60 days (orders)
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN_ORD WHERE ts < DATEADD(day, -60, CURRENT_DATE());
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST DEMO.PRODUCT_ANALYTICS.SHOP_ORDERS_BT(
  INPUT_DATA => TABLE(DEMO.PRODUCT_ANALYTICS.FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'ORDERS');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(DEMO.PRODUCT_ANALYTICS.SHOP_ORDERS_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, event_mult, campaign_active FROM DEMO.PRODUCT_ANALYTICS.FCST_TRAIN_ORD WHERE ts >= DATEADD(day, -60, CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.orders AS actual FROM f JOIN FCST_TRAIN_ORD t ON t.series = f.series AND t.ts = f.ts;

SELECT series, ROUND(100 * AVG(ABS(forecast - actual) / NULLIF(actual, 0)), 1) mape_pct,
       ROUND(100 * SUM(ABS(forecast - actual)) / SUM(actual), 1) wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production models on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST DEMO.PRODUCT_ANALYTICS.SHOP_ORDERS_MODEL(
  INPUT_DATA => TABLE(DEMO.PRODUCT_ANALYTICS.FCST_TRAIN_ORD), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'ORDERS',
  CONFIG_OBJECT => {'on_error': 'skip'});
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST DEMO.PRODUCT_ANALYTICS.SHOP_REVENUE_MODEL(
  INPUT_DATA => TABLE(DEMO.PRODUCT_ANALYTICS.FCST_TRAIN_REV), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'REVENUE',
  CONFIG_OBJECT => {'on_error': 'skip'});

-- Known future features for the next 90 days (calendar events + campaign plan)
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.cal_date::TIMESTAMP_NTZ AS ts, IFF(c.is_weekend, 1, 0) AS is_weekend, c.event_mult,
       IFF(m.cal_date IS NOT NULL, 1, 0) AS campaign_active
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN CALENDAR c ON c.cal_date > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.cal_date <= DATEADD(day, 90, (SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN CAMPAIGN_DAILY m ON m.cal_date = c.cal_date;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
WITH o AS (SELECT series::STRING series, ts::DATE dt, forecast, lower_bound, upper_bound
           FROM TABLE(DEMO.PRODUCT_ANALYTICS.SHOP_ORDERS_MODEL!FORECAST(INPUT_DATA => TABLE(DEMO.PRODUCT_ANALYTICS.FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'))),
     r AS (SELECT series::STRING series, ts::DATE dt, forecast, lower_bound, upper_bound
           FROM TABLE(DEMO.PRODUCT_ANALYTICS.SHOP_REVENUE_MODEL!FORECAST(INPUT_DATA => TABLE(DEMO.PRODUCT_ANALYTICS.FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT o.series, SPLIT_PART(o.series, ' | ', 1) AS region, SPLIT_PART(o.series, ' | ', 2) AS platform, o.dt AS forecast_date,
       ROUND(GREATEST(o.forecast, 0)) AS forecast_orders, ROUND(GREATEST(o.lower_bound, 0)) AS orders_lower, ROUND(o.upper_bound) AS orders_upper,
       ROUND(GREATEST(r.forecast, 0), 2) AS forecast_revenue_usd, ROUND(GREATEST(r.lower_bound, 0), 2) AS revenue_lower, ROUND(r.upper_bound, 2) AS revenue_upper
FROM o JOIN r ON r.series = o.series AND r.dt = o.dt;

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score, 4) score, feature_type FROM TABLE(DEMO.PRODUCT_ANALYTICS.SHOP_ORDERS_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- LTV prediction: D180 / D30 multiplier learned on mature cohorts (≥ 180 days), applied to every segment
CREATE OR REPLACE TABLE LTV_PREDICTIONS COMMENT = 'Predicted 180-day revenue per user per channel × country × platform vs CAC' AS
WITH seg AS (
  SELECT channel_id, country_code, platform, COUNT(*) users, AVG(cac_usd) avg_cac,
         AVG(IFF(age_days > 30, rev_d30, NULL)) ltv_d30,
         AVG(IFF(age_days >= 180, revenue_usd, NULL)) ltv_d180_actual,
         AVG(IFF(age_days >= 180, rev_d30, NULL)) ltv_d30_mature
  FROM USER_SUMMARY GROUP BY ALL),
mult AS (SELECT channel_id, SUM(ltv_d180_actual * users) / NULLIF(SUM(ltv_d30_mature * users), 0) m180 FROM seg GROUP BY 1)
SELECT s.channel_id, n.channel_name, s.country_code, s.platform, s.users,
       ROUND(s.avg_cac, 2) cac_usd, ROUND(s.ltv_d30, 2) ltv_d30_usd, ROUND(m.m180, 2) ltv_multiplier_d180,
       ROUND(s.ltv_d30 * m.m180, 2) predicted_ltv_d180_usd,
       -- contribution margin ≈ 35% of revenue
       ROUND(DIV0(s.ltv_d30 * m.m180 * 0.35, s.avg_cac), 2) predicted_margin_roas_d180,
       ROUND(s.ltv_d30 * m.m180 * 0.35 - s.avg_cac, 2) predicted_margin_per_user_usd
FROM seg s JOIN mult m USING (channel_id) JOIN CHANNELS n ON n.channel_id = s.channel_id;

-- Marketing budget plan per paid channel × country (last 30 days of spend)
CREATE OR REPLACE TABLE MARKETING_BUDGET_PLAN COMMENT = 'Recommended daily budget per paid channel × country from predicted 180-day margin ROAS' AS
WITH recent AS (SELECT channel_id, country_code, SUM(spend_usd) / 30 daily_spend, SUM(signups) / 30 daily_signups
                FROM MARKETING_DAILY WHERE mkt_date >= DATEADD(day, -30, CURRENT_DATE()) GROUP BY 1, 2),
c AS (
  SELECT l.channel_name, r.country_code, ROUND(r.daily_spend, 2) current_daily_spend_usd, ROUND(r.daily_signups) daily_signups,
         ROUND(SUM(l.predicted_ltv_d180_usd * l.users) / SUM(l.users), 2) predicted_ltv_d180_usd,
         ROUND(SUM(l.cac_usd * l.users) / SUM(l.users), 2) cac_usd,
         ROUND(SUM(l.predicted_margin_roas_d180 * l.users) / SUM(l.users), 2) margin_roas_d180
  FROM recent r JOIN LTV_PREDICTIONS l ON l.channel_id = r.channel_id AND l.country_code = r.country_code
  GROUP BY ALL)
SELECT c.*,
       CASE WHEN margin_roas_d180 >= 1.6 THEN 'SCALE UP' WHEN margin_roas_d180 >= 1.0 THEN 'MAINTAIN' ELSE 'CUT' END recommendation,
       ROUND(current_daily_spend_usd * CASE WHEN margin_roas_d180 >= 1.6 THEN 1.3 WHEN margin_roas_d180 >= 1.0 THEN 1.0 ELSE 0.5 END, 2) recommended_daily_spend_usd
FROM c;

-- Checkout capacity plan: forecast peak day (tomorrow → +30 days, point forecast + 15% safety) per region vs current capacity.
-- PLATFORM_SERVICES.PEAK_RPS_7D is the peak-hour load of a typical (median) day, so it is scaled by peak orders / median daily orders.
CREATE OR REPLACE TABLE CAPACITY_PLAN COMMENT = 'Checkout / payments / cart capacity needed for the forecast peak day per region' AS
WITH f AS (SELECT region, forecast_date, SUM(forecast_orders) orders FROM FORECAST_RESULTS
           WHERE forecast_date > CURRENT_DATE() AND forecast_date <= DATEADD(day, 30, CURRENT_DATE()) GROUP BY 1, 2),
pk AS (SELECT region, MAX_BY(forecast_date, orders) peak_date, MAX(orders) peak_orders, ROUND(MAX(orders) * 1.15) peak_orders_safe FROM f GROUP BY 1),
base AS (SELECT region, MEDIAN(orders) median_orders FROM (SELECT d.kpi_date, c.region, SUM(d.orders) orders FROM DAILY_KPIS d JOIN COUNTRIES c USING (country_code)
          WHERE d.kpi_date >= DATEADD(day, -28, CURRENT_DATE()) GROUP BY 1, 2) GROUP BY 1),
x AS (SELECT s.*, pk.peak_date, pk.peak_orders, pk.peak_orders_safe, ROUND(b.median_orders) median_daily_orders,
             s.peak_rps_7d * pk.peak_orders_safe / NULLIF(b.median_orders, 0) AS req
      FROM PLATFORM_SERVICES s JOIN pk USING (region) JOIN base b USING (region)
      WHERE s.service_name IN ('Checkout', 'Payments', 'Cart'))
SELECT region, service_name, capacity_rps, peak_rps_7d AS typical_peak_rps, peak_date, peak_orders, peak_orders_safe, median_daily_orders,
       ROUND(req) AS required_rps, ROUND(100 * req / capacity_rps, 1) AS peak_utilisation_pct,
       CASE WHEN req / capacity_rps >= 1 THEN 'URGENT - scale before peak' WHEN req / capacity_rps >= 0.8 THEN 'SOON - add headroom' ELSE 'OK' END AS recommendation,
       GREATEST(0, CEIL((req / 0.75 - capacity_rps) / (capacity_rps / node_count))) AS extra_nodes
FROM x;

SELECT recommendation, COUNT(*) FROM CAPACITY_PLAN GROUP BY 1
UNION ALL SELECT 'budget: ' || recommendation, COUNT(*) FROM MARKETING_BUDGET_PLAN GROUP BY 1;


-- >>>>>>>>>>>>>>>>>>>> 07_semantic_view_and_agent.sql <<<<<<<<<<<<<<<<<<<<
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
