-- =====================================================================
-- gaming demo - FULL SETUP (all numbered scripts in one file)
-- Run top-to-bottom in a new account as SYSADMIN.
-- =====================================================================
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE DATABASE IF NOT EXISTS DEMO;


-- >>>>>>>>>>>>>>>>>>>> 01_schema_and_dimensions.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Studios mobile gaming demo — 01: schema, dimensions, players
-- Synthetic data: 4 titles, 6 countries, 2 platforms, 6 UA networks, ~1M players installed 2025-01-01 → yesterday.

CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
CREATE SCHEMA IF NOT EXISTS DEMO.MOBILE_GAMING COMMENT = 'Snow Studios mobile gaming demo (product analytics, A/B, UA, LTV, live telemetry)';
USE SCHEMA DEMO.MOBILE_GAMING;

-- Titles ------------------------------------------------------------------
CREATE OR REPLACE TABLE TITLES (
  title_id INT, title_name STRING, genre STRING, launch_date DATE,
  install_share FLOAT, retention_mult FLOAT, payer_rate FLOAT, avg_purchase FLOAT, ad_rev_per_dau FLOAT,
  icon_color STRING
) COMMENT = 'Snow Studios game portfolio';
INSERT INTO TITLES VALUES
 (1,'Snow Crush Saga','Puzzle','2022-03-01',0.38,1.00,0.035, 4.20,0.045,'#29B5E8'),
 (2,'Frost Legends','Casual RPG','2023-06-15',0.22,1.15,0.060,11.50,0.020,'#8B5CF6'),
 (3,'Glacier Rush','Racing','2024-02-10',0.25,0.85,0.028, 5.80,0.055,'#F59E0B'),
 (4,'Idle Iceberg Tycoon','Idle','2024-09-01',0.15,1.05,0.040, 3.40,0.070,'#10B981');

-- Countries ---------------------------------------------------------------
CREATE OR REPLACE TABLE COUNTRIES (
  country_code STRING, country_name STRING, region STRING, lat FLOAT, lon FLOAT,
  install_share FLOAT, cpi_mult FLOAT, arpu_mult FLOAT, ios_share FLOAT
) COMMENT = 'Markets with tier multipliers for CPI and ARPU';
INSERT INTO COUNTRIES VALUES
 ('US','United States','North America',39.8,-98.6,0.26,1.00,1.00,0.58),
 ('DE','Germany','Europe',51.2,10.4,0.12,0.75,0.80,0.35),
 ('JP','Japan','APAC',36.2,138.3,0.14,1.10,1.25,0.68),
 ('BR','Brazil','LATAM',-14.2,-51.9,0.16,0.25,0.22,0.12),
 ('TR','Türkiye','Europe',39.0,35.2,0.12,0.20,0.20,0.18),
 ('IN','India','APAC',20.6,79.0,0.20,0.10,0.08,0.05);

-- UA networks ---------------------------------------------------------------
CREATE OR REPLACE TABLE UA_NETWORKS (
  network_id INT, network_name STRING, network_type STRING, base_cpi FLOAT, quality_mult FLOAT, install_share FLOAT
) COMMENT = 'User acquisition sources; quality_mult scales retention and monetisation';
INSERT INTO UA_NETWORKS VALUES
 (1,'Organic','Organic',0.00,1.10,0.30),
 (2,'Meta Ads','Social',2.60,1.00,0.20),
 (3,'Google UAC','Search/Display',2.40,1.05,0.18),
 (4,'TikTok Ads','Social',1.70,0.80,0.14),
 (5,'Unity Ads','Ad Network',1.90,0.90,0.09),
 (6,'AppLovin','Ad Network',2.10,0.95,0.09);

-- Campaigns: one per network × title × country (paid only) --------------------
CREATE OR REPLACE TABLE CAMPAIGNS COMMENT = 'Paid UA campaigns' AS
SELECT ROW_NUMBER() OVER (ORDER BY n.network_id, t.title_id, c.country_code) AS campaign_id,
       n.network_id, t.title_id, c.country_code,
       n.network_name || ' | ' || t.title_name || ' | ' || c.country_code ||
         ARRAY_CONSTRUCT(' | Broad',' | Lookalike',' | Retargeting',' | Creative-Video')[MOD(t.title_id + n.network_id,4)]::STRING AS campaign_name,
       ROUND(n.base_cpi * c.cpi_mult, 2) AS target_cpi
FROM UA_NETWORKS n CROSS JOIN TITLES t CROSS JOIN COUNTRIES c
WHERE n.network_type <> 'Organic';

-- Calendar with holidays and live-ops events ----------------------------------
CREATE OR REPLACE TABLE CALENDAR COMMENT = 'Daily calendar incl. future 90 days for forecasting' AS
SELECT d AS cal_date, DAYOFWEEKISO(d) AS dow, IFF(DAYOFWEEKISO(d) >= 6, TRUE, FALSE) AS is_weekend,
  CASE WHEN MONTH(d)=12 AND DAY(d) BETWEEN 24 AND 31 THEN 'Christmas / New Year'
       WHEN MONTH(d)=1 AND DAY(d) <= 2 THEN 'Christmas / New Year'
       WHEN MONTH(d)=11 AND DAYOFWEEKISO(d)=5 AND DAY(d) BETWEEN 23 AND 29 THEN 'Black Friday'
       WHEN MONTH(d) IN (7,8) THEN 'Summer Holidays'
       ELSE NULL END AS holiday,
  IFF(MONTH(d)=12 AND DAY(d) >= 20 OR MONTH(d)=1 AND DAY(d) <= 3 OR MONTH(d)=11 AND DAY(d) BETWEEN 23 AND 30, 1.25,
      IFF(MONTH(d) IN (7,8), 1.10, 1.0)) AS season_mult
FROM (SELECT DATEADD(day, SEQ4(), '2025-01-01'::DATE) d FROM TABLE(GENERATOR(ROWCOUNT => 1200)))
WHERE d <= DATEADD(day, 90, CURRENT_DATE());

-- Live-ops events (season launches, double XP, collab events) ---------------------
CREATE OR REPLACE TABLE LIVEOPS_EVENTS COMMENT = 'In-game live-ops calendar' AS
SELECT ROW_NUMBER() OVER (ORDER BY start_date, title_id) AS event_id, title_id, event_name, start_date,
       DATEADD(day, duration_days - 1, start_date) AS end_date, engagement_lift, revenue_lift
FROM (
  SELECT t.title_id,
    ARRAY_CONSTRUCT('Season Pass Launch','Double XP Weekend','Collab Event','Limited Gacha Banner','Tournament Week')[MOD(s.n + t.title_id, 5)]::STRING AS event_name,
    DATEADD(day, s.n * 21 + t.title_id * 4, '2025-01-05'::DATE) AS start_date,
    IFF(MOD(s.n + t.title_id,5)=1, 3, 7) AS duration_days,
    ROUND(1.08 + MOD(s.n*7 + t.title_id, 5) * 0.03, 2) AS engagement_lift,
    ROUND(1.20 + MOD(s.n*3 + t.title_id, 6) * 0.08, 2) AS revenue_lift
  FROM TITLES t CROSS JOIN (SELECT SEQ4() n FROM TABLE(GENERATOR(ROWCOUNT => 55))) s
)
WHERE start_date <= DATEADD(day, 90, CURRENT_DATE());

-- Offers / IAP catalogue -------------------------------------------------------------
CREATE OR REPLACE TABLE OFFERS (offer_id INT, offer_name STRING, offer_type STRING, price_usd FLOAT, pick_weight INT)
COMMENT = 'In-app purchase SKUs (same across titles)';
INSERT INTO OFFERS VALUES
 (1,'Starter Pack','Bundle',1.99,22),(2,'Gem Pouch','Currency',4.99,25),(3,'Gem Chest','Currency',19.99,9),
 (4,'Battle Pass','Subscription',9.99,18),(5,'Remove Ads','Utility',3.99,8),(6,'Mega Bundle','Bundle',49.99,3),
 (7,'Energy Refill','Consumable',0.99,15);

-- Devices -----------------------------------------------------------------------------
CREATE OR REPLACE TABLE DEVICES (device_model STRING, platform STRING, os_version STRING, tier STRING, base_fps INT, crash_base FLOAT, pick_weight INT);
INSERT INTO DEVICES VALUES
 ('iPhone 16 Pro','iOS','iOS 18.2','High',120,0.002,8),('iPhone 15','iOS','iOS 18.1','High',60,0.003,12),
 ('iPhone 13','iOS','iOS 17.6','Mid',60,0.004,10),('iPhone SE','iOS','iOS 17.5','Low',60,0.007,4),
 ('Galaxy S24','Android','Android 15','High',120,0.003,9),('Galaxy A54','Android','Android 14','Mid',60,0.006,14),
 ('Pixel 8','Android','Android 15','High',90,0.003,5),('Redmi Note 13','Android','Android 14','Low',45,0.011,16),
 ('Galaxy A14','Android','Android 13','Low',40,0.014,12),('OnePlus 12','Android','Android 15','High',120,0.004,4),
 ('Oppo A78','Android','Android 13','Low',45,0.012,6);

-- A/B experiments ---------------------------------------------------------------------
CREATE OR REPLACE TABLE AB_EXPERIMENTS (
  experiment_id INT, experiment_name STRING, title_id INT, hypothesis STRING, primary_metric STRING,
  control_desc STRING, treatment_desc STRING, start_date DATE, end_date DATE, status STRING
) COMMENT = 'Product experiments; assignments in AB_ASSIGNMENTS';
INSERT INTO AB_EXPERIMENTS VALUES
 (1,'Starter Pack Price',1,'Lowering starter pack from $4.99 to $1.99 increases payer conversion','Payer conversion D7',
   'Starter Pack $4.99','Starter Pack $1.99', DATEADD(day,-75,CURRENT_DATE()), DATEADD(day,-30,CURRENT_DATE()),'Completed'),
 (2,'Short Tutorial',2,'A 3-step tutorial instead of 8 steps improves D1 retention','D1 retention',
   '8-step tutorial','3-step tutorial', DATEADD(day,-60,CURRENT_DATE()), DATEADD(day,-15,CURRENT_DATE()),'Completed'),
 (3,'Interstitial Ad Frequency',3,'Showing an interstitial every 2 races (vs 4) raises ad ARPDAU without hurting D7','Ad ARPDAU / D7 retention',
   'Every 4 races','Every 2 races', DATEADD(day,-40,CURRENT_DATE()), NULL,'Running'),
 (4,'Daily Login Reward',4,'A 7-day login streak reward increases D7 retention','D7 retention',
   'No streak','7-day streak', DATEADD(day,-35,CURRENT_DATE()), NULL,'Running');

-- Players: ~1M installs with growth trend, weekend/holiday/live-ops spikes -----------------
CREATE OR REPLACE TABLE INSTALL_DAYS AS
SELECT c.cal_date, t.title_id,
  ROUND(1350 * t.install_share
    * (1 + 0.35 * DATEDIFF(day,'2025-01-01',c.cal_date)/365)
    * IFF(c.is_weekend, 1.22, 0.93) * c.season_mult
    * IFF(EXISTS (SELECT 1 FROM LIVEOPS_EVENTS e WHERE e.title_id=t.title_id AND c.cal_date BETWEEN e.start_date AND e.end_date), 1.15, 1)
    * (0.85 + UNIFORM(0,30,RANDOM())/100)) AS installs
FROM CALENDAR c CROSS JOIN TITLES t
WHERE c.cal_date < CURRENT_DATE();

CREATE OR REPLACE TABLE PLAYERS COMMENT = 'One row per installed player with acquisition source, device and latent quality' AS
WITH g AS (
  SELECT d.cal_date AS install_date, d.title_id,
         UNIFORM(0::FLOAT,1::FLOAT,RANDOM()) rc, UNIFORM(0::FLOAT,1::FLOAT,RANDOM()) rn,
         UNIFORM(1,113,RANDOM()) rd, UNIFORM(0::FLOAT,1::FLOAT,RANDOM()) rp,
         UNIFORM(0::FLOAT,1::FLOAT,RANDOM()) rq, UNIFORM(0::FLOAT,1::FLOAT,RANDOM()) rab
  FROM INSTALL_DAYS d, TABLE(GENERATOR(ROWCOUNT => 2000)) x
  QUALIFY ROW_NUMBER() OVER (PARTITION BY d.cal_date, d.title_id ORDER BY RANDOM()) <= d.installs
),
cc AS (SELECT country_code, SUM(install_share) OVER (ORDER BY country_code) - install_share lo, SUM(install_share) OVER (ORDER BY country_code) hi, ios_share FROM COUNTRIES),
nn AS (SELECT network_id, SUM(install_share) OVER (ORDER BY network_id) - install_share lo, SUM(install_share) OVER (ORDER BY network_id) hi FROM UA_NETWORKS),
dd AS (SELECT device_model, platform, os_version, tier,
              SUM(pick_weight) OVER (PARTITION BY platform ORDER BY device_model) - pick_weight lo,
              SUM(pick_weight) OVER (PARTITION BY platform ORDER BY device_model) hi,
              SUM(pick_weight) OVER (PARTITION BY platform) tot FROM DEVICES)
SELECT ROW_NUMBER() OVER (ORDER BY g.install_date, g.title_id) AS player_id,
       g.install_date, g.title_id, cc.country_code, nn.network_id,
       IFF(g.rp < cc.ios_share, 'iOS', 'Android') AS platform,
       g.rd AS dev_pick, g.rq AS quality_rand, g.rab AS ab_rand
FROM g
JOIN cc ON g.rc >= cc.lo AND g.rc < cc.hi
JOIN nn ON g.rn >= nn.lo AND g.rn < nn.hi;

-- attach device + campaign + A/B variant + latent multipliers
CREATE OR REPLACE TABLE PLAYERS COMMENT = 'One row per installed player with acquisition source, device, A/B variant and latent quality' AS
WITH dd AS (SELECT device_model, platform, os_version, tier,
              SUM(pick_weight) OVER (PARTITION BY platform ORDER BY device_model) - pick_weight lo,
              SUM(pick_weight) OVER (PARTITION BY platform ORDER BY device_model) hi,
              SUM(pick_weight) OVER (PARTITION BY platform) tot FROM DEVICES),
p AS (
  SELECT p.*, d.device_model, d.os_version, d.tier AS device_tier, c.campaign_id,
         e.experiment_id, IFF(e.experiment_id IS NULL, NULL, IFF(p.ab_rand < 0.5, 'Control', 'Treatment')) AS ab_variant
  FROM PLAYERS p
  JOIN dd d ON d.platform = p.platform AND MOD(p.dev_pick, d.tot) >= d.lo AND MOD(p.dev_pick, d.tot) < d.hi
  LEFT JOIN CAMPAIGNS c ON c.network_id = p.network_id AND c.title_id = p.title_id AND c.country_code = p.country_code
  LEFT JOIN AB_EXPERIMENTS e ON e.title_id = p.title_id AND p.install_date BETWEEN e.start_date AND COALESCE(e.end_date, CURRENT_DATE())
)
SELECT p.player_id, p.install_date, p.title_id, p.country_code, p.platform, p.device_model, p.os_version, p.device_tier,
       p.network_id, p.campaign_id, p.experiment_id, p.ab_variant,
       -- latent retention multiplier (network quality, device tier, A/B effects, noise)
       ROUND(t.retention_mult * n.quality_mult
         * DECODE(p.device_tier,'High',1.10,'Mid',1.0,0.86)
         * IFF(p.experiment_id = 2 AND p.ab_variant = 'Treatment', 1.12, 1)
         * IFF(p.experiment_id = 3 AND p.ab_variant = 'Treatment', 0.97, 1)
         * IFF(p.experiment_id = 4 AND p.ab_variant = 'Treatment', 1.09, 1)
         * (0.55 + p.quality_rand * 0.9), 3) AS retention_mult,
       -- payer propensity
       ROUND(t.payer_rate * n.quality_mult * POWER(co.arpu_mult,0.3) * IFF(p.platform='iOS',1.35,0.85)
         * IFF(p.experiment_id = 1 AND p.ab_variant = 'Treatment', 1.38, 1)
         * (0.4 + p.quality_rand * 1.2), 4) AS payer_prob,
       ROUND(2.2 * t.avg_purchase * POWER(co.arpu_mult,0.5) * IFF(p.experiment_id = 1 AND p.ab_variant = 'Treatment', 0.85, 1), 2) AS avg_purchase_usd,
       ROUND(t.ad_rev_per_dau * POWER(co.arpu_mult,0.7) * IFF(p.experiment_id = 3 AND p.ab_variant = 'Treatment', 1.42, 1), 4) AS ad_rev_per_day,
       IFF(p.network_id = 1, 0, ROUND(0.7 * n.base_cpi * co.cpi_mult * IFF(p.platform='iOS',1.3,0.85) * (0.8 + p.ab_rand*0.4), 2)) AS cpi_usd
FROM p
JOIN TITLES t ON t.title_id = p.title_id
JOIN UA_NETWORKS n ON n.network_id = p.network_id
JOIN COUNTRIES co ON co.country_code = p.country_code;

CREATE OR REPLACE TABLE AB_ASSIGNMENTS COMMENT = 'Experiment variant per player' AS
SELECT experiment_id, player_id, ab_variant AS variant, install_date AS assigned_date FROM PLAYERS WHERE experiment_id IS NOT NULL;

SELECT COUNT(*) players, MIN(install_date), MAX(install_date) FROM PLAYERS;


-- >>>>>>>>>>>>>>>>>>>> 02_activity_and_daily_kpis.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Studios mobile gaming demo — 02: player activity, daily KPI fact, UA spend
-- Retention follows a power curve P(active on day n) = 0.42 * retention_mult * n^-0.42 (D1≈42%, D7≈19%, D30≈10%),
-- boosted by weekends, seasons and live-ops events. Monetisation is driven by payer_prob / avg_purchase / ad_rev_per_day.
USE SCHEMA DEMO.MOBILE_GAMING;

CREATE OR REPLACE TABLE LIVEOPS_DAILY AS
SELECT e.title_id, c.cal_date, MAX(e.engagement_lift) AS engagement_lift, MAX(e.revenue_lift) AS revenue_lift, MAX(e.event_name) AS event_name
FROM LIVEOPS_EVENTS e JOIN CALENDAR c ON c.cal_date BETWEEN e.start_date AND e.end_date
GROUP BY 1,2;

CREATE OR REPLACE TABLE PLAYER_ACTIVITY COMMENT = 'One row per player per active day (days 0-179 since install)' AS
WITH days AS (SELECT SEQ4() AS day_n FROM TABLE(GENERATOR(ROWCOUNT => 180))),
act AS (
  SELECT p.player_id, p.title_id, d.day_n, DATEADD(day, d.day_n, p.install_date) AS activity_date,
         p.payer_prob, p.avg_purchase_usd, p.ad_rev_per_day, k.is_weekend, COALESCE(l.revenue_lift,1) AS revenue_lift
  FROM PLAYERS p
  JOIN days d ON DATEADD(day, d.day_n, p.install_date) < CURRENT_DATE()
  JOIN CALENDAR k ON k.cal_date = DATEADD(day, d.day_n, p.install_date)
  LEFT JOIN LIVEOPS_DAILY l ON l.title_id = p.title_id AND l.cal_date = k.cal_date
  WHERE d.day_n = 0
     OR UNIFORM(0::FLOAT,1::FLOAT,RANDOM()) < LEAST(0.95, 0.42 * p.retention_mult * POWER(GREATEST(d.day_n,1), -0.42)
          * IFF(k.is_weekend, 1.08, 1) * k.season_mult * COALESCE(l.engagement_lift, 1))
),
s AS (SELECT act.*, 1 + FLOOR(UNIFORM(0,30,RANDOM())/10 * IFF(is_weekend,1.3,1)) AS sessions FROM act)
SELECT player_id, title_id, activity_date, day_n, sessions,
       ROUND(sessions * (6 + UNIFORM(0,90,RANDOM())/10) * IFF(title_id=2,1.6,1), 1) AS playtime_min,
       IFF(UNIFORM(0::FLOAT,1::FLOAT,RANDOM()) < payer_prob * IFF(day_n <= 7, 0.45, 0.22) * revenue_lift, 1, 0) AS purchases,
       ROUND(ad_rev_per_day * sessions / 2 * (0.6 + UNIFORM(0,80,RANDOM())/100), 4) AS ad_revenue_usd,
       avg_purchase_usd * revenue_lift AS purchase_value
FROM s;

-- materialise revenue (purchase value with spread)
CREATE OR REPLACE TABLE PLAYER_ACTIVITY COMMENT = 'One row per player per active day (days 0-179 since install)' AS
SELECT player_id, title_id, activity_date, day_n, sessions, playtime_min, purchases,
       IFF(purchases = 1, ROUND(purchase_value * (0.35 + UNIFORM(0,150,RANDOM())/100), 2), 0) AS iap_revenue_usd,
       ad_revenue_usd
FROM PLAYER_ACTIVITY;

-- Player-level summary (lifetime, funnel progress) ------------------------------------
-- Aggregate per player first, then add the random funnel flags. (GROUP BY ALL over a RANDOM() column would split
-- each player into two half-rows and halve retention / LTV.)
CREATE OR REPLACE TABLE PLAYER_SUMMARY COMMENT = 'One row per player: lifetime activity, revenue, retention flags, funnel milestones' AS
WITH agg AS (
  SELECT p.player_id, p.title_id, p.install_date, p.country_code, p.platform, p.device_model, p.device_tier,
         p.network_id, p.campaign_id, p.experiment_id, p.ab_variant, p.cpi_usd,
         COUNT(*) AS active_days, MAX(a.day_n) AS last_active_day_n, SUM(a.sessions) AS sessions,
         SUM(a.playtime_min) AS playtime_min, SUM(a.purchases) AS purchases,
         SUM(a.iap_revenue_usd) AS iap_revenue_usd, SUM(a.ad_revenue_usd) AS ad_revenue_usd,
         SUM(a.iap_revenue_usd + a.ad_revenue_usd) AS ltv_to_date_usd,
         MIN(IFF(a.purchases > 0, a.day_n, NULL)) AS first_purchase_day_n,
         SUM(IFF(a.day_n <= 7, a.iap_revenue_usd + a.ad_revenue_usd, 0)) AS rev_d7,
         SUM(IFF(a.day_n <= 30, a.iap_revenue_usd + a.ad_revenue_usd, 0)) AS rev_d30,
         SUM(IFF(a.day_n <= 90, a.iap_revenue_usd + a.ad_revenue_usd, 0)) AS rev_d90,
         MAX(IFF(a.day_n = 1, 1, 0)) AS ret_d1, MAX(IFF(a.day_n = 7, 1, 0)) AS ret_d7, MAX(IFF(a.day_n = 30, 1, 0)) AS ret_d30
  FROM PLAYERS p JOIN PLAYER_ACTIVITY a ON a.player_id = p.player_id
  GROUP BY p.player_id, p.title_id, p.install_date, p.country_code, p.platform, p.device_model, p.device_tier,
           p.network_id, p.campaign_id, p.experiment_id, p.ab_variant, p.cpi_usd)
SELECT agg.*,
       -- funnel milestones (tutorial depends on A/B 2; levels on engagement)
       IFF(UNIFORM(0,100,RANDOM()) < IFF(experiment_id=2 AND ab_variant='Treatment', 88, 74), 1, 0) AS tutorial_complete,
       IFF(sessions >= 3, 1, 0) AS reached_level_5,
       IFF(sessions >= 10, 1, 0) AS reached_level_20,
       DATEDIFF(day, install_date, CURRENT_DATE()) AS age_days
FROM agg;
-- a player who has not completed the tutorial cannot reach later steps
UPDATE PLAYER_SUMMARY SET reached_level_5 = 0, reached_level_20 = 0 WHERE tutorial_complete = 0 AND UNIFORM(0,100,RANDOM()) < 85;

-- Daily KPI fact -------------------------------------------------------------------
CREATE OR REPLACE TABLE DAILY_KPIS COMMENT = 'Daily fact: date × title × country × platform × UA network' AS
SELECT a.activity_date AS kpi_date, p.title_id, p.country_code, p.platform, p.network_id,
       COUNT(*) AS dau, SUM(IFF(a.day_n = 0, 1, 0)) AS installs,
       SUM(a.sessions) AS sessions, ROUND(SUM(a.playtime_min),1) AS playtime_min,
       SUM(a.purchases) AS purchases, COUNT_IF(a.purchases > 0) AS payers,
       ROUND(SUM(a.iap_revenue_usd),2) AS iap_revenue_usd, ROUND(SUM(a.ad_revenue_usd),2) AS ad_revenue_usd,
       ROUND(SUM(a.iap_revenue_usd + a.ad_revenue_usd),2) AS total_revenue_usd
FROM PLAYER_ACTIVITY a JOIN PLAYERS p ON p.player_id = a.player_id
GROUP BY ALL;

-- UA daily spend per campaign --------------------------------------------------------
CREATE OR REPLACE TABLE UA_DAILY COMMENT = 'Paid UA performance per campaign per day' AS
SELECT p.install_date AS ua_date, p.campaign_id, p.network_id, p.title_id, p.country_code, p.platform,
       COUNT(*) AS installs, ROUND(SUM(p.cpi_usd),2) AS spend_usd,
       ROUND(COUNT(*) * (140 + UNIFORM(0,120,RANDOM()))) AS impressions,
       ROUND(COUNT(*) * (3 + UNIFORM(0,30,RANDOM())/10)) AS clicks
FROM PLAYERS p WHERE p.network_id <> 1
GROUP BY ALL;

SELECT (SELECT COUNT(*) FROM PLAYER_ACTIVITY) activity_rows, (SELECT COUNT(*) FROM DAILY_KPIS) kpi_rows,
       (SELECT ROUND(AVG(ret_d1),3) FROM PLAYER_SUMMARY WHERE age_days > 1) d1,
       (SELECT ROUND(AVG(ret_d7),3) FROM PLAYER_SUMMARY WHERE age_days > 7) d7,
       (SELECT ROUND(AVG(ret_d30),3) FROM PLAYER_SUMMARY WHERE age_days > 30) d30,
       (SELECT SUM(dau) FROM DAILY_KPIS WHERE kpi_date = DATEADD(day,-1,CURRENT_DATE())) dau_yesterday,
       (SELECT SUM(total_revenue_usd) FROM DAILY_KPIS WHERE kpi_date = DATEADD(day,-1,CURRENT_DATE())) rev_yesterday;


-- >>>>>>>>>>>>>>>>>>>> 03_events_servers_live.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Studios mobile gaming demo — 03: event-level telemetry, server capacity state, live + action tables
USE SCHEMA DEMO.MOBILE_GAMING;

-- Event-level telemetry (Amplitude/Mixpanel style) for the last 7 days, exploded from player activity
CREATE OR REPLACE TABLE GAME_EVENTS COMMENT = 'Raw device events (last 7 days): event_name + JSON properties, like an Amplitude/Mixpanel export' AS
WITH s AS (
  SELECT a.player_id, a.title_id, a.activity_date, a.sessions, a.purchases, a.iap_revenue_usd, a.ad_revenue_usd, a.day_n,
         p.platform, p.device_model, p.os_version, p.device_tier, p.country_code, p.ab_variant, p.experiment_id,
         x.sess_no
  FROM PLAYER_ACTIVITY a
  JOIN PLAYERS p ON p.player_id = a.player_id
  JOIN (SELECT SEQ4()+1 sess_no FROM TABLE(GENERATOR(ROWCOUNT => 6))) x ON x.sess_no <= a.sessions
  WHERE a.activity_date >= DATEADD(day, -7, CURRENT_DATE())
),
s2 AS (
  SELECT s.*, UUID_STRING() AS session_id,
    DATEADD(second, UNIFORM(0, 86399, RANDOM()), s.activity_date::TIMESTAMP_NTZ) AS session_ts,
    UNIFORM(3, 9, RANDOM()) AS n_levels
  FROM s
),
e AS (
  SELECT s2.*, k.k AS step FROM s2 JOIN (SELECT SEQ4() k FROM TABLE(GENERATOR(ROWCOUNT => 12))) k ON k.k <= s2.n_levels + 2
)
SELECT UUID_STRING() AS event_id,
       DATEADD(second, step * UNIFORM(30, 150, RANDOM()), session_ts) AS event_ts,
       player_id, title_id, session_id,
       CASE WHEN step = 0 THEN 'session_start'
            WHEN step = n_levels + 2 THEN 'session_end'
            WHEN step = n_levels + 1 AND purchases > 0 AND sess_no = 1 THEN 'purchase'
            WHEN step = n_levels + 1 THEN 'ad_impression'
            WHEN UNIFORM(1, 1000, RANDOM()) <= DECODE(device_tier,'Low',14,'Mid',6,3) THEN 'app_crash'
            WHEN MOD(step, 3) = 0 THEN 'ad_impression'
            WHEN UNIFORM(1,100,RANDOM()) <= 78 THEN 'level_complete'
            ELSE 'level_fail' END AS event_name,
       platform, device_model, os_version, country_code,
       OBJECT_CONSTRUCT(
         'level', LEAST(500, day_n * 3 + step),
         'fps', ROUND(DECODE(device_tier,'High',100,'Mid',58,38) * (0.8 + UNIFORM(0,30,RANDOM())/100)),
         'latency_ms', ROUND(DECODE(country_code,'US',45,'DE',38,'JP',35,'TR',70,'BR',95,'IN',120) * (0.7 + UNIFORM(0,80,RANDOM())/100)),
         'revenue_usd', IFF(step = n_levels + 1 AND purchases > 0 AND sess_no = 1, iap_revenue_usd, NULL),
         'ab_variant', ab_variant, 'experiment_id', experiment_id
       ) AS properties
FROM e;

-- Server capacity per region × title (state metric) -----------------------------------
CREATE OR REPLACE TABLE SERVER_CLUSTERS COMMENT = 'Game server clusters; capacity in concurrent users (CCU)' AS
SELECT ROW_NUMBER() OVER (ORDER BY r.region, t.title_id) AS cluster_id, r.region, t.title_id,
       r.region || '-' || UPPER(SUBSTR(REPLACE(t.title_name,' ',''),1,6)) AS cluster_name,
       ROUND(k.peak_ccu * IFF(MOD(t.title_id + LENGTH(r.region), 4) = 0, 1.08, 1.45)) AS capacity_ccu,
       ROUND(k.peak_ccu) AS peak_ccu_7d, 8 AS node_count
FROM (SELECT DISTINCT region FROM COUNTRIES) r CROSS JOIN TITLES t
JOIN (SELECT c.region, d.title_id, MAX(d.dau) * 0.18 AS peak_ccu
      FROM (SELECT kpi_date, title_id, country_code, SUM(dau) dau FROM DAILY_KPIS WHERE kpi_date >= DATEADD(day,-7,CURRENT_DATE()) GROUP BY ALL) d
      JOIN COUNTRIES c USING (country_code) GROUP BY ALL) k ON k.region = r.region AND k.title_id = t.title_id;

-- Hourly CCU history (30 days) with evening peaks per region timezone ------------------
CREATE OR REPLACE TABLE SERVER_LOAD_HOURLY COMMENT = 'Hourly concurrent users per cluster, last 30 days' AS
SELECT s.cluster_id, s.region, s.title_id, DATEADD(hour, h.h, DATEADD(day, -30, CURRENT_DATE())::TIMESTAMP_NTZ) AS hour_ts,
       ROUND(s.peak_ccu_7d * (0.35 + 0.65 * EXP(-POWER(MOD(HOUR(DATEADD(hour, h.h, DATEADD(day,-30,CURRENT_DATE())::TIMESTAMP_NTZ))
             + DECODE(s.region,'North America',0,'Europe',9,'APAC',16,'LATAM',3) + 24, 24) - 20, 2) / 18))
             * (0.9 + UNIFORM(0,20,RANDOM())/100)) AS ccu,
       s.capacity_ccu
FROM SERVER_CLUSTERS s CROSS JOIN (SELECT SEQ4() h FROM TABLE(GENERATOR(ROWCOUNT => 720))) h;

-- Live tables written by SP_STREAM_GAME_EVENTS ---------------------------------------------
CREATE OR REPLACE TABLE LIVE_GAME_EVENTS (
  event_id STRING, event_ts TIMESTAMP_NTZ, player_id INT, title_id INT, event_name STRING,
  platform STRING, device_model STRING, os_version STRING, country_code STRING,
  revenue_usd FLOAT, fps INT, latency_ms INT, level INT
) COMMENT = 'Near real-time device events (last 24 h), written by the stream procedure';

CREATE OR REPLACE TABLE LIVE_SERVER_METRICS (
  event_ts TIMESTAMP_NTZ, cluster_id INT, region STRING, title_id INT, ccu INT, capacity_ccu INT,
  utilisation_pct FLOAT, p95_latency_ms INT, crash_rate_pct FLOAT, payment_error_pct FLOAT, alert STRING
) COMMENT = 'Live server/cluster health snapshots (last 30 min)';

-- Action table written by the app -----------------------------------------------------------
CREATE OR REPLACE TABLE LIVEOPS_ACTIONS (
  action_id STRING DEFAULT UUID_STRING(), created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  action_type STRING, title_id INT, target STRING, details STRING, expected_impact_usd FLOAT,
  status STRING DEFAULT 'Submitted', created_by STRING
) COMMENT = 'Actions launched from the app: offers, UA budget shifts, server scaling, experiment rollouts';

SELECT (SELECT COUNT(*) FROM GAME_EVENTS) events, (SELECT COUNT(*) FROM SERVER_CLUSTERS) clusters, (SELECT COUNT(*) FROM SERVER_LOAD_HOURLY) load_rows;


-- >>>>>>>>>>>>>>>>>>>> 04_analytic_views.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Studios mobile gaming demo — 04: analytic views (Amplitude/Mixpanel-style product analytics, A/B, UA, LTV, device health)
USE SCHEMA DEMO.MOBILE_GAMING;

CREATE OR REPLACE VIEW V_DAILY_KPIS_ENRICHED COMMENT = 'Daily KPI fact joined to titles, countries and UA networks' AS
SELECT k.*, t.title_name, t.genre, c.country_name, c.region, n.network_name, n.network_type,
       cal.is_weekend, cal.holiday, l.event_name AS liveops_event
FROM DAILY_KPIS k
JOIN TITLES t USING (title_id) JOIN COUNTRIES c USING (country_code) JOIN UA_NETWORKS n USING (network_id)
JOIN CALENDAR cal ON cal.cal_date = k.kpi_date
LEFT JOIN LIVEOPS_DAILY l ON l.title_id = k.title_id AND l.cal_date = k.kpi_date;

-- DAU / WAU / MAU and stickiness via HLL sketches
CREATE OR REPLACE TABLE ENGAGEMENT_DAILY COMMENT = 'DAU, WAU, MAU and stickiness per title per day (HLL)' AS
WITH d AS (SELECT title_id, activity_date, HLL_EXPORT(HLL_ACCUMULATE(player_id)) h FROM PLAYER_ACTIVITY GROUP BY 1,2),
dates AS (SELECT DISTINCT title_id, activity_date FROM d WHERE activity_date >= '2025-02-01')
SELECT x.title_id, x.activity_date,
  HLL_ESTIMATE(HLL_COMBINE(IFF(d.activity_date = x.activity_date, HLL_IMPORT(d.h), NULL))) AS dau,
  HLL_ESTIMATE(HLL_COMBINE(IFF(d.activity_date > DATEADD(day,-7,x.activity_date), HLL_IMPORT(d.h), NULL))) AS wau,
  HLL_ESTIMATE(HLL_COMBINE(HLL_IMPORT(d.h))) AS mau
FROM dates x JOIN d ON d.title_id = x.title_id AND d.activity_date BETWEEN DATEADD(day,-29,x.activity_date) AND x.activity_date
GROUP BY 1,2;

CREATE OR REPLACE VIEW V_ENGAGEMENT COMMENT = 'DAU/WAU/MAU, stickiness (DAU/MAU) per title' AS
SELECT e.*, t.title_name, ROUND(e.dau / NULLIF(e.mau,0), 3) AS stickiness FROM ENGAGEMENT_DAILY e JOIN TITLES t USING (title_id);

-- Retention cohorts (weekly)
CREATE OR REPLACE VIEW V_RETENTION_COHORTS COMMENT = 'Weekly install cohorts with D1/D7/D14/D30/D60 retention' AS
SELECT DATE_TRUNC(week, s.install_date) AS cohort_week, t.title_name, n.network_name, s.platform, s.country_code,
       COUNT(*) AS cohort_size,
       AVG(IFF(s.age_days > 1, s.ret_d1, NULL)) AS d1_retention,
       AVG(IFF(s.age_days > 7, s.ret_d7, NULL)) AS d7_retention,
       AVG(IFF(s.age_days > 30, s.ret_d30, NULL)) AS d30_retention
FROM PLAYER_SUMMARY s JOIN TITLES t USING (title_id) JOIN UA_NETWORKS n USING (network_id)
GROUP BY ALL;

CREATE OR REPLACE TABLE RETENTION_CURVE COMMENT = 'Retention by day since install per title × install month (cohort triangle)' AS
WITH c AS (SELECT title_id, DATE_TRUNC(month, install_date) cohort_month, COUNT(*) n FROM PLAYERS GROUP BY 1,2),
a AS (SELECT a.title_id, DATE_TRUNC(month, p.install_date) cohort_month, a.day_n, COUNT(*) active,
             SUM(a.iap_revenue_usd + a.ad_revenue_usd) revenue
      FROM PLAYER_ACTIVITY a JOIN PLAYERS p USING (player_id) GROUP BY 1,2,3)
SELECT a.title_id, a.cohort_month, a.day_n, c.n AS cohort_size, a.active,
       ROUND(a.active / c.n, 4) AS retention,
       ROUND(SUM(a.revenue) OVER (PARTITION BY a.title_id, a.cohort_month ORDER BY a.day_n) / c.n, 4) AS cum_arpu_usd
FROM a JOIN c USING (title_id, cohort_month)
WHERE DATEADD(day, a.day_n, LAST_DAY(a.cohort_month)) < CURRENT_DATE();  -- only fully observed cells

-- Funnel (strict order: each step requires the previous one, like an Amplitude/Mixpanel ordered funnel)
CREATE OR REPLACE VIEW V_FUNNEL COMMENT = 'Onboarding/monetisation funnel (strict order): install → tutorial → level 5 → level 20 → first purchase' AS
SELECT t.title_name, s.platform, n.network_name, s.country_code, DATE_TRUNC(month, s.install_date) AS install_month,
       COUNT(*) AS installs,
       SUM(s.tutorial_complete) AS tutorial_complete,
       COUNT_IF(s.tutorial_complete = 1 AND s.reached_level_5 = 1) AS reached_level_5,
       COUNT_IF(s.tutorial_complete = 1 AND s.reached_level_5 = 1 AND s.reached_level_20 = 1) AS reached_level_20,
       COUNT_IF(s.tutorial_complete = 1 AND s.reached_level_5 = 1 AND s.reached_level_20 = 1 AND s.first_purchase_day_n IS NOT NULL) AS first_purchase
FROM PLAYER_SUMMARY s JOIN TITLES t USING (title_id) JOIN UA_NETWORKS n USING (network_id)
GROUP BY ALL;

-- A/B test results with two-proportion z-test (logistic approximation of the normal CDF)
CREATE OR REPLACE VIEW V_AB_RESULTS COMMENT = 'A/B experiment results per variant with lift and p-value on the primary metric' AS
WITH v AS (
  SELECT e.experiment_id, e.experiment_name, t.title_name, e.primary_metric, e.status, e.start_date, e.end_date,
         e.control_desc, e.treatment_desc, s.ab_variant AS variant,
         COUNT(*) AS users,
         AVG(s.ret_d1) AS d1_retention, AVG(IFF(s.age_days > 7, s.ret_d7, NULL)) AS d7_retention,
         AVG(IFF(s.first_purchase_day_n <= 7, 1, 0)) AS payer_conv_d7,
         AVG(s.rev_d7) AS arpu_d7, AVG(s.ad_revenue_usd / NULLIF(s.active_days,0)) AS ad_arpdau,
         AVG(s.tutorial_complete) AS tutorial_rate,
         AVG(CASE e.experiment_id WHEN 1 THEN IFF(s.first_purchase_day_n <= 7, 1, 0) WHEN 2 THEN s.ret_d1
                                  ELSE IFF(s.age_days > 7, s.ret_d7, NULL) END) AS primary_rate
  FROM PLAYER_SUMMARY s JOIN AB_EXPERIMENTS e USING (experiment_id) JOIN TITLES t ON t.title_id = e.title_id
  GROUP BY ALL
),
p AS (
  SELECT c.experiment_id, c.primary_rate pc, tr.primary_rate pt, c.users nc, tr.users nt,
         (c.primary_rate*c.users + tr.primary_rate*tr.users)/(c.users+tr.users) pp
  FROM v c JOIN v tr ON tr.experiment_id = c.experiment_id AND c.variant='Control' AND tr.variant='Treatment'
),
z AS (SELECT experiment_id, pc, pt, (pt - pc) / NULLIF(SQRT(pp*(1-pp)*(1/nc + 1/nt)),0) AS z_score FROM p)
SELECT v.*, ROUND((z.pt - z.pc)/NULLIF(z.pc,0), 4) AS primary_lift, ROUND(z.z_score, 2) AS z_score,
       ROUND(2 * (1 - 1/(1+EXP(-1.702*ABS(z.z_score)))), 5) AS p_value,
       CASE WHEN 2 * (1 - 1/(1+EXP(-1.702*ABS(z.z_score)))) < 0.05 THEN IFF(z.z_score > 0, 'Treatment wins', 'Control wins')
            ELSE 'Not significant' END AS verdict
FROM v JOIN z USING (experiment_id);

-- UA performance by campaign
-- ROAS D7 and D30 both use mature cohorts only (installs older than 7 / 30 days) and player-level CPI, so they compare like for like.
CREATE OR REPLACE VIEW V_UA_PERFORMANCE COMMENT = 'UA campaign performance: spend, installs, CPI, D7/D30 ROAS (mature cohorts), retention' AS
WITH sp AS (SELECT campaign_id, SUM(spend_usd) spend_usd, SUM(installs) installs, SUM(impressions) impressions, SUM(clicks) clicks,
                   MIN(ua_date) first_date, MAX(ua_date) last_date FROM UA_DAILY GROUP BY 1),
rv AS (SELECT campaign_id,
              SUM(IFF(age_days > 7, rev_d7, 0)) rev_d7_mature, SUM(IFF(age_days > 7, cpi_usd, 0)) spend_mature_7,
              SUM(IFF(age_days > 30, rev_d30, 0)) rev_d30_mature, SUM(IFF(age_days > 30, cpi_usd, 0)) spend_mature_30,
              SUM(ltv_to_date_usd) rev_to_date,
              AVG(ret_d1) d1, AVG(IFF(age_days>7, ret_d7, NULL)) d7, AVG(IFF(age_days>30, ret_d30, NULL)) d30
       FROM PLAYER_SUMMARY WHERE campaign_id IS NOT NULL GROUP BY 1)
SELECT c.campaign_id, c.campaign_name, n.network_name, t.title_name, c.country_code, co.region,
       sp.spend_usd, sp.installs, sp.impressions, sp.clicks,
       ROUND(sp.spend_usd / NULLIF(sp.installs,0), 2) AS cpi_usd,
       ROUND(sp.clicks / NULLIF(sp.impressions,0), 4) AS ctr, ROUND(sp.installs / NULLIF(sp.clicks,0), 4) AS cvr,
       ROUND(rv.rev_d7_mature / NULLIF(rv.spend_mature_7,0), 3) AS roas_d7,
       ROUND(rv.rev_d30_mature / NULLIF(rv.spend_mature_30,0), 3) AS roas_d30,
       ROUND(rv.rev_to_date / NULLIF(sp.spend_usd,0), 3) AS roas_to_date,
       rv.d1 AS d1_retention, rv.d7 AS d7_retention, rv.d30 AS d30_retention, rv.rev_to_date
FROM CAMPAIGNS c JOIN sp USING (campaign_id) JOIN rv USING (campaign_id)
JOIN UA_NETWORKS n ON n.network_id = c.network_id JOIN TITLES t ON t.title_id = c.title_id JOIN COUNTRIES co ON co.country_code = c.country_code;

-- Device health from raw events
CREATE OR REPLACE VIEW V_DEVICE_HEALTH COMMENT = 'Crash rate, FPS and latency per device / OS (last 7 days of events)' AS
SELECT device_model, platform, os_version, COUNT_IF(event_name='session_start') AS sessions,
       COUNT_IF(event_name='app_crash') AS crashes,
       ROUND(100 * COUNT_IF(event_name='app_crash') / NULLIF(COUNT_IF(event_name='session_start'),0), 2) AS crash_rate_pct,
       ROUND(AVG(properties:fps::FLOAT),1) AS avg_fps, ROUND(AVG(properties:latency_ms::FLOAT)) AS avg_latency_ms
FROM GAME_EVENTS GROUP BY ALL;

SELECT experiment_name, variant, users, ROUND(primary_rate,4) rate, primary_lift, p_value, verdict FROM V_AB_RESULTS ORDER BY 1,2;


-- >>>>>>>>>>>>>>>>>>>> 05_streaming_procedure.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Studios mobile gaming demo — 05: live streaming procedure
-- Called by the app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N device events from active players, writes one health snapshot per server cluster
-- (CCU follows the regional evening peak, with rare surges, crash and payment-error spikes) with alerts, trims old rows.

CREATE OR REPLACE PROCEDURE DEMO.MOBILE_GAMING.SP_STREAM_GAME_EVENTS(N_EVENTS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates a batch of live mobile device events and server health snapshots; called by the Snow Studios app while it is open'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
  max_id INT;
BEGIN
  SELECT MAX(player_id) INTO :max_id FROM DEMO.MOBILE_GAMING.PLAYERS;

  INSERT INTO DEMO.MOBILE_GAMING.LIVE_GAME_EVENTS
  SELECT UUID_STRING(), DATEADD(millisecond, -UNIFORM(0,5000,RANDOM()), :ts), p.player_id, p.title_id, g.ev,
         p.platform, p.device_model, p.os_version, p.country_code,
         IFF(g.ev = 'purchase', ARRAY_CONSTRUCT(0.99,1.99,4.99,4.99,9.99,19.99,49.99)[UNIFORM(0,6,RANDOM())]::FLOAT, NULL),
         ROUND(DECODE(p.device_tier,'High',100,'Mid',58,38) * (0.8 + UNIFORM(0,30,RANDOM())/100)),
         ROUND(DECODE(p.country_code,'US',45,'DE',38,'JP',35,'TR',70,'BR',95,'IN',120) * (0.7 + UNIFORM(0,80,RANDOM())/100)),
         UNIFORM(1,400,RANDOM())
  FROM (SELECT :max_id - UNIFORM(0, 250000, RANDOM()) AS pid,
               CASE WHEN r <= 14 THEN 'session_start' WHEN r <= 50 THEN 'level_complete' WHEN r <= 62 THEN 'level_fail'
                    WHEN r <= 86 THEN 'ad_impression' WHEN r <= 89 THEN 'purchase' WHEN r <= 90 THEN 'app_crash'
                    ELSE 'session_end' END AS ev
        FROM (SELECT UNIFORM(1,100,RANDOM()) r FROM TABLE(GENERATOR(ROWCOUNT => :N_EVENTS)))) g
  JOIN DEMO.MOBILE_GAMING.PLAYERS p ON p.player_id = g.pid;

  INSERT INTO DEMO.MOBILE_GAMING.LIVE_SERVER_METRICS
  SELECT :ts, cluster_id, region, title_id, ccu, capacity_ccu, ROUND(100*ccu/capacity_ccu,1), lat, crash, payerr,
    CASE WHEN ccu/capacity_ccu >= 0.9 THEN 'Server saturation - scale out cluster'
         WHEN crash >= 2.5 THEN 'Crash-rate spike - check latest build / OS'
         WHEN payerr >= 3 THEN 'Payment error spike - check store gateway'
         WHEN lat >= 220 THEN 'High latency - reroute traffic' ELSE NULL END
  FROM (
    SELECT s.cluster_id, s.region, s.title_id, s.capacity_ccu,
      ROUND(s.peak_ccu_7d * (0.35 + 0.65 * EXP(-POWER(MOD(HOUR(:ts) + DECODE(s.region,'North America',0,'Europe',9,'APAC',16,'LATAM',3) + 24, 24) - 20, 2) / 18))
            * (0.92 + UNIFORM(0,16,RANDOM())/100) * IFF(UNIFORM(1,100,RANDOM()) <= 4, 1.9, 1)) AS ccu,
      ROUND(DECODE(s.region,'North America',60,'Europe',55,'APAC',95,'LATAM',120) * (0.8 + UNIFORM(0,50,RANDOM())/100) + IFF(UNIFORM(1,100,RANDOM())<=3, 150, 0)) AS lat,
      ROUND(0.6 + UNIFORM(0,60,RANDOM())/100 + IFF(UNIFORM(1,100,RANDOM())<=3, 2.5, 0), 2) AS crash,
      ROUND(0.4 + UNIFORM(0,80,RANDOM())/100 + IFF(UNIFORM(1,100,RANDOM())<=2, 3.5, 0), 2) AS payerr
    FROM DEMO.MOBILE_GAMING.SERVER_CLUSTERS s);

  DELETE FROM DEMO.MOBILE_GAMING.LIVE_GAME_EVENTS WHERE event_ts < DATEADD(hour, -24, :ts);
  DELETE FROM DEMO.MOBILE_GAMING.LIVE_SERVER_METRICS WHERE event_ts < DATEADD(minute, -30, :ts);
  RETURN 'ok ' || :N_EVENTS;
END;
$$;

-- Manual test
CALL DEMO.MOBILE_GAMING.SP_STREAM_GAME_EVENTS(60);


-- >>>>>>>>>>>>>>>>>>>> 06_forecasting_ltv_ua_plan.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Studios mobile gaming demo — 06: forecasting, LTV prediction, UA budget plan
-- Same SQL as gaming/Machine Learning/gaming_forecasting.ipynb.
-- Multi-series SNOWFLAKE.ML.FORECAST per region × title for DAU and revenue with weekend / holiday / live-ops features.
USE SCHEMA DEMO.MOBILE_GAMING;

CREATE OR REPLACE VIEW FCST_TRAIN AS
SELECT k.region || ' | ' || k.title_name AS series, k.kpi_date::TIMESTAMP_NTZ AS ts,
       SUM(k.dau)::FLOAT AS dau, SUM(k.total_revenue_usd)::FLOAT AS revenue,
       MAX(IFF(k.is_weekend,1,0)) AS is_weekend, MAX(IFF(k.holiday IS NOT NULL,1,0)) AS is_holiday,
       MAX(IFF(k.liveops_event IS NOT NULL,1,0)) AS liveops_active
FROM V_DAILY_KPIS_ENRICHED k
WHERE k.kpi_date >= '2025-03-01'   -- skip the launch ramp of the synthetic panel
GROUP BY 1,2;

CREATE OR REPLACE VIEW FCST_TRAIN_DAU AS SELECT series, ts, dau, is_weekend, is_holiday, liveops_active FROM FCST_TRAIN;
CREATE OR REPLACE VIEW FCST_TRAIN_REV AS SELECT series, ts, revenue, is_weekend, is_holiday, liveops_active FROM FCST_TRAIN;

-- Backtest: train until 60 days ago, score the held-out 60 days (DAU)
CREATE OR REPLACE VIEW FCST_TRAIN_BT AS SELECT * FROM FCST_TRAIN_DAU WHERE ts < DATEADD(day,-60,CURRENT_DATE());
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST GAMING_DAU_BT(
  INPUT_DATA => TABLE(FCST_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'DAU');

CREATE OR REPLACE TABLE FORECAST_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(GAMING_DAU_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_holiday, liveops_active FROM FCST_TRAIN_DAU WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.dau AS actual FROM f JOIN FCST_TRAIN_DAU t ON t.series = f.series AND t.ts = f.ts;

SELECT SPLIT_PART(series,' | ',2) title, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) mape_pct,
       ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) wape_pct
FROM FORECAST_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production models on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST GAMING_DAU_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN_DAU), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'DAU',
  CONFIG_OBJECT => {'on_error':'skip'});
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST GAMING_REVENUE_MODEL(
  INPUT_DATA => TABLE(FCST_TRAIN_REV), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'REVENUE',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features for the next 90 days (calendar + live-ops plan)
CREATE OR REPLACE VIEW FCST_FUTURE AS
SELECT sr.series, c.cal_date::TIMESTAMP_NTZ AS ts, IFF(c.is_weekend,1,0) AS is_weekend, IFF(c.holiday IS NOT NULL,1,0) AS is_holiday,
       IFF(MAX(l.event_name) IS NOT NULL,1,0) AS liveops_active
FROM (SELECT DISTINCT series FROM FCST_TRAIN) sr
JOIN TITLES t ON t.title_name = SPLIT_PART(sr.series,' | ',2)
JOIN CALENDAR c ON c.cal_date > (SELECT MAX(ts) FROM FCST_TRAIN) AND c.cal_date <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_TRAIN))
LEFT JOIN LIVEOPS_DAILY l ON l.title_id = t.title_id AND l.cal_date = c.cal_date
GROUP BY 1,2,3,4;

CREATE OR REPLACE TABLE FORECAST_RESULTS AS
WITH d AS (SELECT series::STRING series, ts::DATE dt, forecast, lower_bound, upper_bound
           FROM TABLE(GAMING_DAU_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'))),
     r AS (SELECT series::STRING series, ts::DATE dt, forecast, lower_bound, upper_bound
           FROM TABLE(GAMING_REVENUE_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT d.series, SPLIT_PART(d.series,' | ',1) AS region, SPLIT_PART(d.series,' | ',2) AS title_name, d.dt AS forecast_date,
       ROUND(GREATEST(d.forecast,0)) AS forecast_dau, ROUND(GREATEST(d.lower_bound,0)) AS dau_lower, ROUND(d.upper_bound) AS dau_upper,
       ROUND(GREATEST(r.forecast,0),2) AS forecast_revenue_usd, ROUND(GREATEST(r.lower_bound,0),2) AS revenue_lower, ROUND(r.upper_bound,2) AS revenue_upper
FROM d JOIN r ON r.series = d.series AND r.dt = d.dt;

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(GAMING_DAU_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- LTV prediction: D180 / D7 multiplier learned on mature cohorts (≥180 days), applied to every segment
CREATE OR REPLACE TABLE LTV_PREDICTIONS COMMENT = 'Predicted D180 LTV per title × network × country × platform vs CPI' AS
WITH seg AS (
  SELECT title_id, network_id, country_code, platform,
         COUNT(*) players, AVG(cpi_usd) avg_cpi,
         AVG(rev_d7) ltv_d7, AVG(IFF(age_days > 30, rev_d30, NULL)) ltv_d30,
         AVG(IFF(age_days >= 180, ltv_to_date_usd, NULL)) ltv_d180_actual,
         AVG(IFF(age_days >= 180, rev_d7, NULL)) ltv_d7_mature
  FROM PLAYER_SUMMARY GROUP BY ALL),
mult AS (SELECT title_id, network_id, SUM(ltv_d180_actual*players)/NULLIF(SUM(ltv_d7_mature*players),0) m180 FROM seg GROUP BY 1,2)
SELECT s.title_id, t.title_name, s.network_id, n.network_name, s.country_code, s.platform, s.players,
       ROUND(s.avg_cpi,2) cpi_usd, ROUND(s.ltv_d7,3) ltv_d7_usd, ROUND(s.ltv_d30,3) ltv_d30_usd,
       ROUND(m.m180,2) ltv_multiplier_d180,
       ROUND(s.ltv_d7 * m.m180, 3) predicted_ltv_d180_usd,
       ROUND(DIV0(s.ltv_d7 * m.m180, s.avg_cpi), 2) predicted_roas_d180,
       ROUND(s.ltv_d7 * m.m180 - s.avg_cpi, 3) predicted_margin_per_user_usd
FROM seg s JOIN mult m USING (title_id, network_id)
JOIN TITLES t ON t.title_id = s.title_id JOIN UA_NETWORKS n ON n.network_id = s.network_id;

-- UA budget plan per campaign from predicted ROAS net of the 30% store fee (last 30 days of spend)
CREATE OR REPLACE TABLE UA_BUDGET_PLAN COMMENT = 'Recommended daily budget per paid campaign based on predicted D180 ROAS net of store fees' AS
WITH recent AS (SELECT campaign_id, SUM(spend_usd)/30 daily_spend, SUM(installs)/30 daily_installs
                FROM UA_DAILY WHERE ua_date >= DATEADD(day,-30,CURRENT_DATE()) GROUP BY 1),
c AS (
  SELECT c.campaign_id, c.campaign_name, l.network_name, l.title_name, c.country_code,
         ROUND(SUM(r.daily_spend),2) current_daily_spend_usd, ROUND(SUM(r.daily_installs)) daily_installs,
         ROUND(AVG(l.predicted_ltv_d180_usd),3) predicted_ltv_d180_usd, ROUND(AVG(l.cpi_usd),2) cpi_usd,
         ROUND(AVG(l.predicted_roas_d180),2) predicted_roas_d180,
         ROUND(AVG(l.predicted_roas_d180) * 0.7, 2) net_roas_d180   -- after 30% app-store fee
  FROM CAMPAIGNS c JOIN recent r USING (campaign_id)
  JOIN LTV_PREDICTIONS l ON l.title_id = c.title_id AND l.network_id = c.network_id AND l.country_code = c.country_code
  GROUP BY ALL)
SELECT c.*,
       CASE WHEN net_roas_d180 >= 2.0 THEN 'SCALE UP' WHEN net_roas_d180 >= 1.2 THEN 'MAINTAIN' ELSE 'CUT' END recommendation,
       ROUND(current_daily_spend_usd * CASE WHEN net_roas_d180 >= 2.0 THEN 1.3 WHEN net_roas_d180 >= 1.2 THEN 1.0 ELSE 0.5 END, 2) recommended_daily_spend_usd
FROM c;

SELECT recommendation, COUNT(*) campaigns, SUM(current_daily_spend_usd) current_spend, SUM(recommended_daily_spend_usd) new_spend
FROM UA_BUDGET_PLAN GROUP BY 1;


-- >>>>>>>>>>>>>>>>>>>> 07_semantic_view_and_agent.sql <<<<<<<<<<<<<<<<<<<<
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
