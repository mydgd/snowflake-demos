-- Snow Logistics demo — 05: live streaming procedure
-- Called by the app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N parcel scan events, advances every truck along its lane (GPS),
-- updates hub backlog, writes one sensor snapshot per hub zone with alerts, trims old live rows.

CREATE OR REPLACE PROCEDURE DEMO.LOGISTICS.SP_STREAM_LOGISTICS_EVENTS(N_SCANS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates live parcel scans, truck GPS movement and hub-zone sensor readings; called by the Snow Logistics control tower app while open'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  INSERT INTO DEMO.LOGISTICS.LIVE_SCANS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), l.origin_hub_id, l.lane_id, g.svc, g.seg, UNIFORM(1,240,RANDOM()),
         g.parcels, ROUND(g.parcels * CASE g.svc WHEN 'Express' THEN 14.5 WHEN 'Standard' THEN 8.9 ELSE 6.2 END * (0.8+l.distance_km/2500),2),
         ARRAY_CONSTRUCT('Inbound','Sorted','Sorted','Loaded','Loaded','Delivered','Exception')[UNIFORM(0,6,RANDOM())]::STRING
  FROM (SELECT UNIFORM(1,40,RANDOM()) lid, UNIFORM(5,120,RANDOM()) parcels,
          ARRAY_CONSTRUCT('Express','Standard','Standard','Economy')[UNIFORM(0,3,RANDOM())]::STRING svc,
          ARRAY_CONSTRUCT('E-commerce','E-commerce','FMCG','Automotive','Pharma')[UNIFORM(0,4,RANDOM())]::STRING seg
        FROM TABLE(GENERATOR(ROWCOUNT=>:N_SCANS))) g
  JOIN DEMO.LOGISTICS.LANES l ON l.lane_id=g.lid;

  -- move trucks (~1-3% of the lane per tick); arrive -> unload and start a new lane from the destination
  UPDATE DEMO.LOGISTICS.FLEET f SET
    progress = IFF(f.progress >= 1, 0, LEAST(1, f.progress + IFF(f.status='Delayed',0.004,0.01+UNIFORM(0,20,RANDOM())/1000))),
    status = CASE WHEN f.progress >= 1 THEN 'Loading' WHEN UNIFORM(1,100,RANDOM())<=2 THEN 'Delayed'
                  WHEN f.status IN ('Loading','Unloading') OR (f.status='Delayed' AND UNIFORM(1,100,RANDOM())<=20) THEN 'En route' ELSE f.status END,
    delay_min = IFF(f.status='Delayed', f.delay_min + 1, GREATEST(0, f.delay_min - 1)),
    lane_id = IFF(f.progress >= 1, COALESCE(n.next_lane_id, f.lane_id), f.lane_id)
  FROM DEMO.LOGISTICS.NEXT_LANE n WHERE n.lane_id = f.lane_id;

  MERGE INTO DEMO.LOGISTICS.HUB_CAPACITY h USING (
     SELECT hub_id, SUM(parcels) p FROM DEMO.LOGISTICS.LIVE_SCANS WHERE event_ts >= DATEADD(second,-6,:ts) AND scan_type='Inbound' GROUP BY 1) s
  ON h.hub_id=s.hub_id
  WHEN MATCHED THEN UPDATE SET backlog_parcels = IFF(UNIFORM(1,100,RANDOM())<=25, GREATEST(0, h.backlog_parcels - s.p*4), h.backlog_parcels + s.p), last_updated=:ts;

  INSERT INTO DEMO.LOGISTICS.LIVE_ZONE_SENSORS
  SELECT :ts, z.hub_id, z.zone_id, util, thr, q, temp,
    CASE WHEN z.zone_type='sorter' AND util < 15 THEN 'Sorter jam - throughput collapsed'
         WHEN z.zone_type='dock' AND q >= 6 THEN 'Dock overflow - trucks queuing'
         WHEN z.zone_type='cold' AND temp > 8 THEN 'Cold room breach - pharma at risk'
         WHEN z.zone_type='yard' AND q >= 9 THEN 'Late linehaul - yard congestion' ELSE NULL END
  FROM (
    SELECT z.hub_id, z.zone_id, z.zone_type,
      ROUND(LEAST(100, GREATEST(3, 100*COALESCE(b.load,0.7) * (0.7 + MOD(TRY_TO_NUMBER(SUBSTR(z.zone_id,2))*7 + z.hub_id, 5)*0.08)
        * (0.75 + 0.35*EXP(-POWER(MOD(HOUR(:ts)+1,24)-0,2)/10)) + UNIFORM(-6,6,RANDOM())
        - IFF(z.zone_type='sorter' AND UNIFORM(1,100,RANDOM())<=2, 80, 0))),1) util,
      IFF(z.zone_type='sorter', ROUND(h.sort_capacity_daily/20*(0.6+UNIFORM(0,40,RANDOM())/100)), NULL) thr,
      IFF(z.zone_type IN ('dock','yard'), IFF(COALESCE(b.load,0.7)>0.9, UNIFORM(0,10,RANDOM()), UNIFORM(0,7,RANDOM())), 0) q,
      ROUND(IFF(z.zone_type='cold', 4.5 + UNIFORM(-10,10,RANDOM())/10 + IFF(UNIFORM(1,100,RANDOM())<=3,5,0), 17 + UNIFORM(-20,20,RANDOM())/10),1) temp
    FROM DEMO.LOGISTICS.HUB_ZONES z JOIN DEMO.LOGISTICS.HUBS h USING(hub_id)
    LEFT JOIN (SELECT hub_id, (parcels_expected_tomorrow+backlog_parcels)/sort_capacity_daily load FROM DEMO.LOGISTICS.HUB_CAPACITY) b USING(hub_id)) z;

  DELETE FROM DEMO.LOGISTICS.LIVE_SCANS WHERE event_ts < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.LOGISTICS.LIVE_ZONE_SENSORS WHERE event_ts < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_SCANS;
END;
$$;

-- Manual test
CALL DEMO.LOGISTICS.SP_STREAM_LOGISTICS_EVENTS(20);
