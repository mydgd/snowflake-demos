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
