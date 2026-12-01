-- Snow Health hospital-network demo — 05: live streaming procedure
-- Called by the app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N patient-flow events, updates bed occupancy, consumes supplies (with occasional auto-delivery),
-- writes one sensor snapshot per hospital zone with alerts, and trims old live rows.

CREATE OR REPLACE PROCEDURE DEMO.HEALTHCARE.SP_STREAM_HC_EVENTS(N_EVENTS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates a batch of live patient-flow events and hospital-zone sensor readings; called by the Care Control Tower app while it is open'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  INSERT INTO DEMO.HEALTHCARE.LIVE_PATIENT_EVENTS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), g.hospital_id,
         IFF(g.etype='ED Arrival', 1, g.dept_id), g.etype,
         IFF(g.etype='ED Arrival', ARRAY_CONSTRUCT(1,2,2,3,3,3,4,4,5)[UNIFORM(0,8,RANDOM())]::INT, UNIFORM(2,4,RANDOM())),
         IFF(g.etype='ED Arrival', ARRAY_CONSTRUCT('Walk-in','Walk-in','Walk-in','Ambulance','Referral')[UNIFORM(0,4,RANDOM())]::STRING, 'Internal'),
         IFF(g.etype='Admission', ROUND(d.revenue_per_case_try*(0.8+UNIFORM(0,40,RANDOM())/100),2), 0)
  FROM (SELECT ARRAY_CONSTRUCT(1,1,2,2,3,4,5,6,7,8)[UNIFORM(0,9,RANDOM())]::INT hospital_id, UNIFORM(2,12,RANDOM()) dept_id,
               ARRAY_CONSTRUCT('ED Arrival','ED Arrival','ED Arrival','Admission','Admission','Admission','Discharge','Discharge','Discharge','Transfer')[UNIFORM(0,9,RANDOM())]::STRING etype
        FROM TABLE(GENERATOR(ROWCOUNT=>:N_EVENTS))) g
  JOIN DEMO.HEALTHCARE.DEPARTMENTS d ON d.dept_id=g.dept_id;

  -- Net bed movement in the last tick, with mean reversion so occupancy stays plausible
  MERGE INTO DEMO.HEALTHCARE.BED_STATE b USING (
     SELECT hospital_id, dept_id, SUM(IFF(event_type='Admission',1,0)) adm, SUM(IFF(event_type='Discharge',1,0)) dis
     FROM DEMO.HEALTHCARE.LIVE_PATIENT_EVENTS WHERE event_ts >= DATEADD(second,-6,:ts) AND event_type IN ('Admission','Discharge') GROUP BY 1,2) s
  ON b.hospital_id=s.hospital_id AND b.dept_id=s.dept_id
  WHEN MATCHED THEN UPDATE SET
    occupied_beds = LEAST(b.bed_capacity+b.overflow_beds_open+2, GREATEST(0, b.occupied_beds + s.adm - s.dis
                    - IFF(b.occupied_beds > b.bed_capacity*0.97 AND UNIFORM(1,100,RANDOM())<=40, 1, 0))),
    last_updated = :ts;

  -- Supply consumption by hospital, with a 30% chance of a delivery when an item runs out
  UPDATE DEMO.HEALTHCARE.SUPPLY_INVENTORY i SET
    on_hand_units = IFF(i.on_hand_units <= 1 AND UNIFORM(1,100,RANDOM())<=30, i.on_hand_units + i.on_order_units + ROUND(i.avg_daily_use*10),
                        GREATEST(0, i.on_hand_units - IFF(UNIFORM(1,100,RANDOM())<=25, CEIL(i.avg_daily_use/40), 0))),
    last_updated = :ts;

  INSERT INTO DEMO.HEALTHCARE.LIVE_ZONE_SENSORS
  SELECT :ts, z.hospital_id, z.zone_id, z.occ_pct, z.patients, z.waiting, z.wait_min, z.fill,
    CASE WHEN z.zone_type='critical' AND z.occ_pct >= 90 THEN 'ICU near capacity'
         WHEN z.zone_type IN ('triage','ed') AND z.wait_min >= 240 THEN 'ED wait breach (>4h)'
         WHEN z.zone_type='pharmacy' AND z.fill < 35 THEN 'Supply shortage - order now'
         WHEN z.zone_type='ward' AND z.occ_pct >= 97 THEN 'Ward full - open overflow beds' ELSE NULL END
  FROM (
    SELECT z.hospital_id, z.zone_id, z.zone_type,
      ROUND(LEAST(110, GREATEST(0, COALESCE(100*DIV0(b.occupied_beds, b.bed_capacity+b.overflow_beds_open), 50+UNIFORM(-20,20,RANDOM()))
            * (0.96 + UNIFORM(0,8,RANDOM())/100))),1) occ_pct,
      COALESCE(b.occupied_beds, UNIFORM(2,25,RANDOM())) patients,
      IFF(z.zone_type IN ('triage','ed','discharge'), ROUND(CASE z.zone_type WHEN 'triage' THEN 14 WHEN 'ed' THEN 9 ELSE 6 END * hs.size_factor
            * (0.3+EXP(-POWER(HOUR(:ts)-11,2)/12)*0.9+EXP(-POWER(HOUR(:ts)-19,2)/8)*0.8) * (0.5+UNIFORM(0,100,RANDOM())/100)), 0) waiting,
      IFF(z.zone_type IN ('triage','ed'), ROUND((40 + 160*GREATEST(0, DIV0(b.occupied_beds,b.bed_capacity)-0.75)*2)
            * (0.3+EXP(-POWER(HOUR(:ts)-11,2)/12)*0.9+EXP(-POWER(HOUR(:ts)-19,2)/8)*0.8) * (0.6+UNIFORM(0,80,RANDOM())/100)
            + IFF(UNIFORM(1,100,RANDOM())<=4, 120, 0)), NULL) wait_min,
      IFF(z.zone_type='pharmacy', ROUND(GREATEST(3, LEAST(100, f.fill*(0.9+MOD(z.hospital_id*7,5)*0.05) + UNIFORM(-2,2,RANDOM()))),1), NULL) fill
    FROM DEMO.HEALTHCARE.HOSPITAL_ZONES z
    JOIN DEMO.HEALTHCARE.HOSPITALS hs ON hs.hospital_id=z.hospital_id
    LEFT JOIN DEMO.HEALTHCARE.BED_STATE b ON b.hospital_id=z.hospital_id AND b.dept_id=COALESCE(z.dept_id, IFF(z.zone_type='discharge',3,NULL))
    LEFT JOIN (SELECT hospital_id, 100*AVG(LEAST(1, on_hand_units/NULLIF(reorder_point*1.6,0))) fill
               FROM DEMO.HEALTHCARE.SUPPLY_INVENTORY GROUP BY 1) f ON f.hospital_id=z.hospital_id) z;

  DELETE FROM DEMO.HEALTHCARE.LIVE_PATIENT_EVENTS WHERE event_ts < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.HEALTHCARE.LIVE_ZONE_SENSORS WHERE event_ts < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_EVENTS;
END;
$$;

-- Manual test
CALL DEMO.HEALTHCARE.SP_STREAM_HC_EVENTS(25);
