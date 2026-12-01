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
