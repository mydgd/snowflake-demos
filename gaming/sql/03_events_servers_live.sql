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
