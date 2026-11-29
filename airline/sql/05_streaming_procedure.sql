-- Falcon Airways demo — 05: live streaming procedure
-- Called by the app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N passenger-journey scans (booking, check-in, security, bag, boarding), occasionally pushes a delay
-- onto an upcoming departure, writes one sensor snapshot per DXB zone with alerts, and trims old live rows.

CREATE OR REPLACE PROCEDURE DEMO.AIRLINE.SP_STREAM_FALCON_EVENTS(N_EVENTS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates live passenger scans and DXB terminal sensor readings for the Falcon Airways ops app'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  INSERT INTO DEMO.AIRLINE.LIVE_SCANS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), f.flight_no, f.gate_id, g.scan_type, g.cabin_code,
         IFF(g.scan_type='BOOKING', UNIFORM(1,4,RANDOM()), 1),
         IFF(g.scan_type='BOOKING', ROUND(r.dist_km*c.fare_per_km*r.yield_factor*(0.8+UNIFORM(0,40,RANDOM())/100),2), 0)
  FROM (SELECT ARRAY_CONSTRUCT('BOOKING','BOOKING','CHECKIN','SECURITY','SECURITY','BAG','BAG','BOARDING','BOARDING','BOARDING')[UNIFORM(0,9,RANDOM())]::STRING scan_type,
               ARRAY_CONSTRUCT('Y','Y','Y','Y','Y','Y','Y','J','J','F')[UNIFORM(0,9,RANDOM())]::STRING cabin_code,
               UNIFORM(1,1000000,RANDOM()) pick
        FROM TABLE(GENERATOR(ROWCOUNT=>:N_EVENTS))) g
  JOIN (SELECT flight_no, gate_id, route_id, ROW_NUMBER() OVER (ORDER BY flight_no)-1 rn, COUNT(*) OVER () cnt
        FROM DEMO.AIRLINE.FLIGHT_SCHEDULE WHERE direction='DEP') f ON f.rn = MOD(g.pick, f.cnt)
  JOIN DEMO.AIRLINE.ROUTES r ON r.route_id=f.route_id
  JOIN DEMO.AIRLINE.CABINS c ON c.cabin_code=g.cabin_code;

  -- ~8% of ticks: knock-on delay (+5..20 min) on one departure in the next 3 hours
  UPDATE DEMO.AIRLINE.FLIGHT_SCHEDULE SET delay_min = delay_min + UNIFORM(5,20,RANDOM())
  WHERE flight_no = (SELECT flight_no FROM DEMO.AIRLINE.FLIGHT_SCHEDULE
                     WHERE direction='DEP' AND sched_ts BETWEEN :ts AND DATEADD(hour,3,:ts) ORDER BY RANDOM() LIMIT 1)
    AND UNIFORM(1,100,RANDOM()) <= 8;

  INSERT INTO DEMO.AIRLINE.LIVE_ZONE_SENSORS
  SELECT :ts, z.zone_id, occ, ROUND(100*occ/NULLIF(z.capacity,0),1), q, belt,
    CASE WHEN z.zone_type='security' AND q > 25 THEN 'Long security queue - open extra lanes'
         WHEN z.zone_type='baggage' AND belt > 95 THEN 'Baggage belt jam - dispatch BHS technician'
         WHEN z.zone_type='concourse' AND COALESCE(dl.n,0) >= 3 THEN 'Delay cascade - ' || dl.n || ' late departures'
         ELSE NULL END
  FROM (
    SELECT z.zone_id, z.zone_type, z.capacity,
      -- DXB banks: ~03:00, ~09:00, ~15:00, ~22:00 (Dubai time, UTC+4)
      ROUND(z.capacity * LEAST(1.05, (0.25 + EXP(-POWER(MOD(HOUR(:ts)+4,24)-3,2)/3)*0.6 + EXP(-POWER(MOD(HOUR(:ts)+4,24)-9,2)/4)*0.55
        + EXP(-POWER(MOD(HOUR(:ts)+4,24)-15,2)/4)*0.4 + EXP(-POWER(MOD(HOUR(:ts)+4,24)-22,2)/3)*0.6)
        * (0.75 + MOD(LENGTH(z.zone_name)*7,5)*0.06 + UNIFORM(0,20,RANDOM())/100))) occ,
      IFF(z.zone_type IN ('security','immigration','checkin'), ROUND(4 + UNIFORM(0,14,RANDOM()) + IFF(UNIFORM(1,100,RANDOM())<=5, UNIFORM(14,25,RANDOM()),0),1), NULL) q,
      IFF(z.zone_type IN ('baggage','reclaim'), ROUND(LEAST(100, 55 + UNIFORM(0,30,RANDOM()) + IFF(UNIFORM(1,100,RANDOM())<=4,20,0)),1), NULL) belt
    FROM DEMO.AIRLINE.TERMINAL_ZONES z WHERE z.capacity > 0 OR z.zone_type='baggage') z
  LEFT JOIN (SELECT g.zone_id, COUNT(*) n FROM DEMO.AIRLINE.FLIGHT_SCHEDULE f JOIN DEMO.AIRLINE.GATES g USING(gate_id)
             WHERE f.direction='DEP' AND f.delay_min >= 30 AND f.sched_ts BETWEEN DATEADD(hour,-1,:ts) AND DATEADD(hour,3,:ts)
             GROUP BY 1) dl ON dl.zone_id = z.zone_id;

  DELETE FROM DEMO.AIRLINE.LIVE_SCANS WHERE event_ts < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.AIRLINE.LIVE_ZONE_SENSORS WHERE event_ts < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_EVENTS;
END;
$$;

-- Manual test
CALL DEMO.AIRLINE.SP_STREAM_FALCON_EVENTS(30);
