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
