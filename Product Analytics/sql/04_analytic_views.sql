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
