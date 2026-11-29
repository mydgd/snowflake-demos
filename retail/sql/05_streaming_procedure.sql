-- Snow Mart retail demo — 05: live streaming procedure
-- Called by the React app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N POS transactions, decrements inventory (with occasional auto-replenishment),
-- writes one sensor snapshot per store zone with alerts, and trims old live rows.

CREATE OR REPLACE PROCEDURE DEMO.RETAIL.SP_STREAM_RETAIL_EVENTS(N_TXNS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates a batch of live POS transactions and store-zone sensor readings; called by the Control Tower app while it is open'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  INSERT INTO DEMO.RETAIL.LIVE_TRANSACTIONS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), g.store_id, p.product_id, UNIFORM(1,20000,RANDOM()),
         g.units, ROUND(g.units*p.unit_price,2),
         ARRAY_CONSTRUCT('In-Store','In-Store','In-Store','Online','Click & Collect','Mobile App')[UNIFORM(0,5,RANDOM())]::STRING,
         ARRAY_CONSTRUCT('Card','Card','Mobile Wallet','Cash','Loyalty Points')[UNIFORM(0,4,RANDOM())]::STRING
  FROM (SELECT UNIFORM(1,20,RANDOM()) store_id, UNIFORM(1,216,RANDOM()) pid, UNIFORM(1,4,RANDOM()) units
        FROM TABLE(GENERATOR(ROWCOUNT=>:N_TXNS))) g
  JOIN DEMO.RETAIL.PRODUCTS p ON p.product_id=g.pid;

  MERGE INTO DEMO.RETAIL.INVENTORY i USING (
     SELECT store_id, product_id, SUM(units) u FROM DEMO.RETAIL.LIVE_TRANSACTIONS WHERE event_ts >= DATEADD(second,-6,:ts) GROUP BY 1,2) s
  ON i.store_id=s.store_id AND i.product_id=s.product_id
  WHEN MATCHED THEN UPDATE SET on_hand_units = IFF(i.on_hand_units - s.u <= 0 AND UNIFORM(1,100,RANDOM())<=30,
        i.on_hand_units + i.on_order_units + ROUND(i.avg_daily_units*14), GREATEST(0,i.on_hand_units - s.u)), last_updated=:ts;

  INSERT INTO DEMO.RETAIL.LIVE_ZONE_SENSORS
  SELECT :ts, z.store_id, z.zone_id, occ, temp, fill, q,
    CASE WHEN z.zone_type='cooler' AND temp > 7 THEN 'Cooler temperature breach'
         WHEN q >= 7 THEN 'Long checkout queue - open lane'
         WHEN fill < 30 THEN 'Low shelf stock - replenish' ELSE NULL END
  FROM (
    SELECT z.store_id, z.zone_id, z.zone_type,
      ROUND(CASE z.zone_type WHEN 'checkout' THEN 25 WHEN 'entrance' THEN 15 ELSE 10 END
        * (0.4+EXP(-POWER(HOUR(:ts)-12,2)/10)*0.5+EXP(-POWER(HOUR(:ts)-18,2)/6)*0.7) * (0.6+UNIFORM(0,80,RANDOM())/100)) occ,
      ROUND(IFF(z.zone_type='cooler', 3.5 + UNIFORM(-10,10,RANDOM())/10 + IFF(UNIFORM(1,100,RANDOM())<=3,5,0), 21 + UNIFORM(-15,15,RANDOM())/10),1) temp,
      IFF(z.zone_type IN ('checkout','entrance'), NULL,
        ROUND(GREATEST(3, LEAST(100, COALESCE(f.fill,100) * (0.72 + MOD(TRY_TO_NUMBER(SUBSTR(z.zone_id,2)) * 7 + z.store_id, 5) * 0.09) + UNIFORM(-2,2,RANDOM()))),1)) fill,
      IFF(z.zone_type='checkout', UNIFORM(0,9,RANDOM()), 0) q
    FROM DEMO.RETAIL.STORE_ZONES z
    LEFT JOIN (SELECT i.store_id, p.category, LEAST(100, 100*AVG(LEAST(1, i.on_hand_units/NULLIF(i.reorder_point*2,0)))) fill
               FROM DEMO.RETAIL.INVENTORY i JOIN DEMO.RETAIL.PRODUCTS p USING(product_id) GROUP BY 1,2) f
      ON f.store_id=z.store_id AND f.category=z.category) z;

  DELETE FROM DEMO.RETAIL.LIVE_TRANSACTIONS WHERE event_ts < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.RETAIL.LIVE_ZONE_SENSORS WHERE event_ts < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_TXNS;
END;
$$;

-- Manual test
CALL DEMO.RETAIL.SP_STREAM_RETAIL_EVENTS(20);
