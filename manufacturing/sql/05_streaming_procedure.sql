-- Snow Factory manufacturing demo — 05: live streaming procedure
-- Called by the app (POST /api/live) every ~5 s while the app is open and LIVE is on. Zero cost when nobody watches.
-- Each call: 1) one IoT JSON reading per machine (48) with inline alerts, 2) N in-line quality checks,
--            3) raw-material consumption on SAP_MARD (with occasional goods receipt), 4) one status row per twin zone, 5) trims.

CREATE OR REPLACE PROCEDURE DEMO.MANUFACTURING.SP_STREAM_MFG_EVENTS(N_CHECKS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates live IoT machine telemetry, quality checks and twin zone status for the Snow Factory app'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  -- 1) IoT telemetry: baseline from the last 72 h per machine (degraded machines stay hot), random spikes and stops
  INSERT INTO DEMO.MANUFACTURING.LIVE_MACHINE_TELEMETRY
  SELECT :ts, x.DEVICE_ID, x.EQUNR, x.EQUIPMENT_ID, x.WERKS, x.LINE_ID, x.ZONE_ID,
    OBJECT_CONSTRUCT('deviceId',x.DEVICE_ID,'ts',TO_VARCHAR(:ts,'YYYY-MM-DD"T"HH24:MI:SS"Z"'),'schema','telemetry.v2','status',x.st,
      'metrics',OBJECT_CONSTRUCT('temperature_c',x.temp,'vibration_mm_s',x.vib,'power_kw',x.kw,'parts_count',x.parts)),
    x.temp, x.vib, x.kw, x.parts, x.st,
    CASE WHEN x.st='STOPPED' THEN 'Line stop - machine stopped'
         WHEN x.temp > x.TEMP_LIMIT_C THEN 'Overheating'
         WHEN x.vib > x.VIB_LIMIT_MM_S THEN 'Vibration anomaly' ELSE NULL END
  FROM (
    SELECT h.DEVICE_ID, h.EQUNR, h.EQUIPMENT_ID, h.PLANT_CODE WERKS, h.LINE_ID, h.ZONE_ID, h.TEMP_LIMIT_C, h.VIB_LIMIT_MM_S,
      IFF(UNIFORM(1,1000,RANDOM())<=6,'STOPPED','RUNNING') st,
      ROUND(h.TEMP_RECENT_C*(0.97+UNIFORM(0,60,RANDOM())/1000) + IFF(UNIFORM(1,100,RANDOM())<=2, 22, 0),1) temp,
      ROUND(h.VIB_RECENT_MM_S*(0.85+UNIFORM(0,30,RANDOM())/100) + IFF(UNIFORM(1,100,RANDOM())<=2, 4.5, 0),2) vib,
      ROUND(h.POWER_RECENT_KW*(0.9+UNIFORM(0,20,RANDOM())/100),1) kw,
      UNIFORM(0,3,RANDOM()) + IFF(h.EQUIPMENT_TYPE IN ('Hydraulic Press','Robotic Welder'),3,0) parts
    FROM DEMO.MANUFACTURING.V_MACHINE_HEALTH h) x;

  -- 2) In-line quality checks (critical dimension 50.00 mm +/- 0.05); Izmir machining (line 7) drifts
  INSERT INTO DEMO.MANUFACTURING.LIVE_QUALITY_CHECKS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), v.WERKS, v.LINE_ID, v.MATNR, 'Critical dimension (mm)', v.meas, 49.95, 50.05,
    IFF(v.meas BETWEEN 49.95 AND 50.05,'PASS','FAIL'),
    IFF(v.meas BETWEEN 49.95 AND 50.05, NULL, IFF(v.meas > 50.05,'Oversize','Undersize'))
  FROM (
    SELECT c.WERKS, c.LINE_ID, m.MATNR, ROUND(50 + IFF(c.LINE_ID=7, 0.02 + g.z*0.03, g.z*0.016), 3) meas
    FROM (SELECT UNIFORM(1,12,RANDOM()) line_id, UNIFORM(1,8,RANDOM()) k, NORMAL(0,1,RANDOM()) z FROM TABLE(GENERATOR(ROWCOUNT=>:N_CHECKS))) g
    JOIN DEMO.MANUFACTURING.SAP_CRHD c ON c.LINE_ID=g.line_id
    JOIN (SELECT MATNR, LINE_TYPE, ROW_NUMBER() OVER (PARTITION BY LINE_TYPE ORDER BY MATNR) rn FROM DEMO.MANUFACTURING.SAP_MARA WHERE LINE_TYPE IS NOT NULL) m
      ON m.LINE_TYPE=c.LINE_TYPE AND m.rn=g.k) v;

  -- 3) Raw material consumption (accelerated) with a 5% chance of a goods receipt when below safety stock
  UPDATE DEMO.MANUFACTURING.SAP_MARD
  SET LABST = IFF(LABST < EISBE AND UNIFORM(1,100,RANDOM())<=5, LABST + MINBE, GREATEST(0, ROUND(LABST - AVG_DAILY_CONSUMPTION*UNIFORM(0,20,RANDOM())/1000))),
      LAST_UPDATED = :ts;

  -- 4) Digital-twin zone status: machine zones from this tick's telemetry, storage from stock, docks from truck counts
  INSERT INTO DEMO.MANUFACTURING.LIVE_ZONE_STATUS
  SELECT :ts, z.WERKS, z.ZONE_ID,
    CASE WHEN z.ZONE_TYPE='machine' THEN ROUND(100*DIV0(t.running, t.n)*(0.72+UNIFORM(0,23,RANDOM())/100),1) ELSE NULL END,
    t.temp, t.vib,
    CASE WHEN z.ZONE_ID='Z02' THEN ROUND(f.fill,1) WHEN z.ZONE_ID='Z11' THEN ROUND(55+UNIFORM(0,300,RANDOM())/10,1) ELSE NULL END,
    IFF(z.ZONE_TYPE='dock', UNIFORM(0,6,RANDOM()), NULL),
    CASE WHEN t.alert IS NOT NULL THEN 'ALERT' WHEN t.vib > 4.5 THEN 'WARNING' WHEN z.ZONE_ID='Z02' AND f.fill < 30 THEN 'WARNING' ELSE 'OK' END,
    COALESCE(t.alert, IFF(z.ZONE_ID='Z02' AND f.fill < 30, 'Raw material low - expedite PO', NULL))
  FROM DEMO.MANUFACTURING.PLANT_ZONES z
  LEFT JOIN (SELECT WERKS, ZONE_ID, COUNT(*) n, COUNT_IF(STATUS='RUNNING') running, ROUND(AVG(TEMPERATURE_C),1) temp, MAX(VIBRATION_MM_S) vib, MAX(ALERT) alert
             FROM DEMO.MANUFACTURING.LIVE_MACHINE_TELEMETRY WHERE EVENT_TS = :ts GROUP BY 1,2) t ON t.WERKS=z.WERKS AND t.ZONE_ID=z.ZONE_ID
  LEFT JOIN (SELECT WERKS, 100*AVG(LEAST(1, LABST/NULLIF(MINBE*2,0))) fill FROM DEMO.MANUFACTURING.SAP_MARD GROUP BY 1) f ON f.WERKS=z.WERKS;

  -- 5) Keep live tables small
  DELETE FROM DEMO.MANUFACTURING.LIVE_MACHINE_TELEMETRY WHERE EVENT_TS < DATEADD(hour,-2,:ts);
  DELETE FROM DEMO.MANUFACTURING.LIVE_QUALITY_CHECKS WHERE EVENT_TS < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.MANUFACTURING.LIVE_ZONE_STATUS WHERE EVENT_TS < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_CHECKS;
END;
$$;

-- Manual test
CALL DEMO.MANUFACTURING.SP_STREAM_MFG_EVENTS(20);
