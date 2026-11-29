-- Snow Bank retail banking demo — 05: live streaming procedure
-- Called by the React app (POST /api/live) every ~5 s while the app is open and LIVE is on.
-- Each call: inserts N card/ATM/transfer transactions with a fraud score, draws down ATM cash (with occasional CIT auto-refill),
-- writes one sensor snapshot per branch zone (ATM lobby shows the emptiest ATM of the branch) with alerts (queue, ATM cash, vault HVAC, fraud spike), and trims old live rows.

CREATE OR REPLACE PROCEDURE DEMO.BANKING.SP_STREAM_BANKING_EVENTS(N_TXNS INT)
RETURNS STRING
LANGUAGE SQL
COMMENT = 'Generates a batch of live banking transactions and branch-zone sensor readings; called by the Snow Bank Control Tower app while it is open'
AS
$$
DECLARE
  ts TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
BEGIN
  INSERT INTO DEMO.BANKING.LIVE_TRANSACTIONS
  SELECT UUID_STRING(), DATEADD(millisecond,-UNIFORM(0,5000,RANDOM()),:ts), g.branch_id,
         IFF(g.txn_type='ATM Withdrawal', (g.branch_id-1)*4 + UNIFORM(1,4,RANDOM()), NULL),
         g.product_id, UNIFORM(1,30000,RANDOM()),
         CASE g.txn_type WHEN 'ATM Withdrawal' THEN UNIFORM(2,50,RANDOM())*100
              WHEN 'Card Purchase' THEN ROUND(50 + POWER(UNIFORM(0,1000,RANDOM())/1000,3)*12000,2)
              WHEN 'Money Transfer' THEN ROUND(200 + POWER(UNIFORM(0,1000,RANDOM())/1000,3)*80000,2)
              WHEN 'FX Trade' THEN ROUND(500 + UNIFORM(0,1000,RANDOM())/1000*40000,2)
              ELSE ROUND(100 + UNIFORM(0,1000,RANDOM())/1000*3000,2) END,
         CASE g.txn_type WHEN 'ATM Withdrawal' THEN 'ATM' WHEN 'Card Purchase' THEN ARRAY_CONSTRUCT('POS','POS','E-Commerce','Contactless')[UNIFORM(0,3,RANDOM())]::STRING
              ELSE ARRAY_CONSTRUCT('Mobile App','Mobile App','Mobile App','Internet Banking','Branch')[UNIFORM(0,4,RANDOM())]::STRING END,
         g.txn_type,
         IFF(g.txn_type='Card Purchase', ARRAY_CONSTRUCT('Grocery','Fuel','Restaurants','Electronics','Travel','Fashion','Online Gaming')[UNIFORM(0,6,RANDOM())]::STRING, NULL),
         ROUND(g.fs,3), g.fs > 0.85
  FROM (SELECT UNIFORM(1,16,RANDOM()) branch_id,
               ARRAY_CONSTRUCT('Card Purchase','Card Purchase','Card Purchase','Card Purchase','ATM Withdrawal','ATM Withdrawal','Money Transfer','Money Transfer','Bill Payment','FX Trade')[UNIFORM(0,9,RANDOM())]::STRING txn_type,
               UNIFORM(1,70,RANDOM()) product_id,
               POWER(UNIFORM(0,1000,RANDOM())/1000, 6) fs
        FROM TABLE(GENERATOR(ROWCOUNT=>:N_TXNS))) g;

  -- Each live ATM withdrawal stands for ~8 real ones (demo acceleration). Near-empty ATMs get a CIT refill 30% of the time.
  MERGE INTO DEMO.BANKING.ATM_CASH c USING (
     SELECT atm_id, SUM(amount_try)*8 amt FROM DEMO.BANKING.LIVE_TRANSACTIONS
     WHERE event_ts >= DATEADD(second,-6,:ts) AND atm_id IS NOT NULL GROUP BY 1) s
  ON c.atm_id=s.atm_id
  WHEN MATCHED THEN UPDATE SET current_cash_try = IFF(c.current_cash_try - s.amt <= c.cash_capacity_try*0.05 AND UNIFORM(1,100,RANDOM())<=30,
        ROUND(c.cash_capacity_try*0.8,-2), GREATEST(0, c.current_cash_try - s.amt)), last_updated=:ts;

  INSERT INTO DEMO.BANKING.LIVE_ZONE_SENSORS
  SELECT :ts, z.branch_id, z.zone_id, occ, temp, fill, q,
    CASE WHEN z.zone_type='vault' AND temp > 25 THEN 'Vault HVAC temperature breach'
         WHEN z.zone_type='waiting' AND q >= 10 THEN 'Long queue - open another teller'
         WHEN z.zone_type='atm' AND fill < 15 THEN 'ATM low cash - dispatch CIT'
         WHEN z.zone_id='Z09' AND fr.flagged >= 1 THEN 'Fraud spike - review flagged cards'
         ELSE NULL END
  FROM (
    SELECT z.branch_id, z.zone_id, z.zone_type,
      ROUND(CASE z.zone_type WHEN 'waiting' THEN 18 WHEN 'teller' THEN 8 WHEN 'atm' THEN 6 WHEN 'entrance' THEN 8 WHEN 'checkout' THEN 4 WHEN 'vault' THEN 1 ELSE 3 END
        * CASE b.branch_format WHEN 'Flagship' THEN 1.6 WHEN 'Standard' THEN 1 ELSE 0.6 END
        * (0.3+EXP(-POWER(HOUR(:ts)-12.5,2)/4)*0.8+EXP(-POWER(HOUR(:ts)-16,2)/3)*0.4) * (0.6+UNIFORM(0,80,RANDOM())/100)) occ,
      ROUND(IFF(z.zone_type='vault', 18 + UNIFORM(-10,10,RANDOM())/10 + IFF(UNIFORM(1,100,RANDOM())<=3,9,0), 22 + UNIFORM(-15,15,RANDOM())/10),1) temp,
      CASE WHEN z.zone_type='atm' THEN ROUND(GREATEST(2, LEAST(100, COALESCE(f.fill,60) + UNIFORM(-2,2,RANDOM()))),1)
           WHEN z.zone_type='vault' THEN ROUND(55 + MOD(z.branch_id*7,30) + UNIFORM(-3,3,RANDOM()),1) ELSE NULL END fill,
      CASE z.zone_type WHEN 'waiting' THEN UNIFORM(0,14,RANDOM()) WHEN 'checkout' THEN UNIFORM(0,20,RANDOM()) WHEN 'teller' THEN UNIFORM(0,6,RANDOM()) ELSE 0 END q
    FROM DEMO.BANKING.BRANCH_ZONES z JOIN DEMO.BANKING.BRANCHES b ON b.branch_id=z.branch_id
    LEFT JOIN (SELECT branch_id, 100*MIN(current_cash_try/NULLIF(cash_capacity_try,0)) fill FROM DEMO.BANKING.ATM_CASH GROUP BY 1) f
      ON f.branch_id=z.branch_id) z
  LEFT JOIN (SELECT branch_id, COUNT(*) flagged FROM DEMO.BANKING.LIVE_TRANSACTIONS
             WHERE event_ts >= DATEADD(second,-6,:ts) AND is_flagged GROUP BY 1) fr ON fr.branch_id=z.branch_id;

  DELETE FROM DEMO.BANKING.LIVE_TRANSACTIONS WHERE event_ts < DATEADD(hour,-24,:ts);
  DELETE FROM DEMO.BANKING.LIVE_ZONE_SENSORS WHERE event_ts < DATEADD(minute,-30,:ts);
  RETURN 'ok ' || :N_TXNS;
END;
$$;

-- Manual test
CALL DEMO.BANKING.SP_STREAM_BANKING_EVENTS(25);
