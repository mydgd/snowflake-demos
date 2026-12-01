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
