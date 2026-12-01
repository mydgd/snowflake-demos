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
