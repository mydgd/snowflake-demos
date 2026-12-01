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
