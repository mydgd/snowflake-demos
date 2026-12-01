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
