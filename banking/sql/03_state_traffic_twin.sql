-- Snow Bank retail banking demo — 03: ATM cash state, cash history, branch footfall, digital-twin layout, live tables, cash orders

-- Current ATM cash position (deliberate mix of near-empty, critical, idle-cash and healthy ATMs)
CREATE OR REPLACE TABLE DEMO.BANKING.ATM_CASH AS
WITH avgd AS (SELECT atm_id, AVG(cash_withdrawn_try) avg_daily, STDDEV(cash_withdrawn_try) sd_daily
 FROM DEMO.BANKING.ATM_WITHDRAWALS WHERE date_day >= DATEADD(day,-28,CURRENT_DATE()) GROUP BY 1),
s AS (SELECT a.*, t.cash_capacity_try, t.branch_id, IFF(t.city IN ('Istanbul','Ankara','Izmir'),1,2) lead_time_days, UNIFORM(1,100,RANDOM()) r
 FROM avgd a JOIN DEMO.BANKING.ATMS t USING(atm_id))
SELECT atm_id, branch_id, cash_capacity_try, lead_time_days,
 ROUND(avg_daily,-2) avg_daily_withdrawal_try,
 ROUND(1.65*sd_daily*SQRT(lead_time_days),-2) safety_cash_try,
 ROUND(avg_daily*lead_time_days + 1.65*sd_daily*SQRT(lead_time_days),-2) reorder_point_try,
 ROUND(LEAST(cash_capacity_try, CASE WHEN MOD(atm_id*37,64)<4 THEN avg_daily*UNIFORM(2,15,RANDOM())/100
   WHEN MOD(atm_id*37,64)<10 THEN 1.65*sd_daily*SQRT(lead_time_days)*UNIFORM(40,90,RANDOM())/100
   WHEN MOD(atm_id*37,64)<20 THEN (avg_daily*lead_time_days + 1.65*sd_daily*SQRT(lead_time_days))*UNIFORM(70,95,RANDOM())/100
   WHEN MOD(atm_id*37,64)<27 THEN cash_capacity_try
   ELSE LEAST(cash_capacity_try*0.85, GREATEST(avg_daily*lead_time_days + 1.65*sd_daily*SQRT(lead_time_days), avg_daily*UNIFORM(250,450,RANDOM())/100)*1.1) END),-2) current_cash_try,
 IFF(UNIFORM(1,100,RANDOM())<=25, ROUND(LEAST(cash_capacity_try*0.6, avg_daily*3),-3), 0) on_order_cash_try,
 CURRENT_TIMESTAMP()::TIMESTAMP_NTZ last_updated
FROM s;

-- 180-day end-of-day cash balance and cash-out events per branch (sum of its ATMs)
CREATE OR REPLACE TABLE DEMO.BANKING.ATM_CASH_HISTORY AS
SELECT w.date_day, w.branch_id,
 SUM(c.cash_capacity_try*(0.35+UNIFORM(0,40,RANDOM())/100 + 0.1*SIN(DATEDIFF(day,'2024-01-01',w.date_day)/7))) cash_balance_try,
 SUM(w.cash_withdrawn_try) cash_withdrawn_try,
 SUM(IFF(UNIFORM(1,100,RANDOM())<=3 + IFF(cal.holiday='Bayram Eve',20,0) + IFF(cal.is_payday,4,0),1,0)) cash_out_events
FROM DEMO.BANKING.ATM_WITHDRAWALS w JOIN DEMO.BANKING.ATM_CASH c USING(atm_id) JOIN DEMO.BANKING.CALENDAR cal USING(date_day)
WHERE w.date_day >= DATEADD(day,-180,CURRENT_DATE())
GROUP BY 1,2;

-- Hourly branch footfall (09:00-17:00, weekdays + Saturday morning) for 365 days, with lunch peak and wait times
CREATE OR REPLACE TABLE DEMO.BANKING.BRANCH_FOOTFALL AS
SELECT c.date_day, b.branch_id, h.hr,
 ROUND(CASE b.branch_format WHEN 'Flagship' THEN 70 WHEN 'Standard' THEN 40 ELSE 18 END
  * (0.45 + EXP(-POWER(h.hr-12.5,2)/3)*0.8 + EXP(-POWER(h.hr-16,2)/2)*0.35)
  * IFF(c.dow=1,1.25,1) * IFF(c.is_payday,1.35,1) * IFF(c.holiday='Bayram Eve',1.5,1) * (0.85+UNIFORM(0,30,RANDOM())/100)) visitors,
 b.teller_count
FROM DEMO.BANKING.CALENDAR c CROSS JOIN DEMO.BANKING.BRANCHES b CROSS JOIN (SELECT SEQ4()+9 hr FROM TABLE(GENERATOR(ROWCOUNT=>9))) h
WHERE c.date_day BETWEEN DATEADD(day,-365,CURRENT_DATE()) AND DATEADD(day,-1,CURRENT_DATE())
  AND c.dow<=6 AND NOT (c.dow=6 AND h.hr>12) AND (c.holiday IS NULL OR c.holiday IN ('Bayram Eve','Black Friday','Year-End'));

CREATE OR REPLACE TABLE DEMO.BANKING.BRANCH_FOOTFALL AS
SELECT date_day, branch_id, hr, visitors,
 ROUND(GREATEST(1, visitors/(teller_count*6.0))*4 + UNIFORM(0,30,RANDOM())/10,1) avg_wait_min,
 ROUND(0.18+UNIFORM(0,14,RANDOM())/100,3) sales_conversion_rate
FROM DEMO.BANKING.BRANCH_FOOTFALL;

-- Digital-twin branch floor plan: 13 zones per branch with SVG coordinates (810 x 560 canvas)
CREATE OR REPLACE TABLE DEMO.BANKING.BRANCH_ZONES AS
SELECT b.branch_id, z.* FROM DEMO.BANKING.BRANCHES b CROSS JOIN (SELECT * FROM VALUES
 ('Z01','ATM Lobby','Cash','atm',40,60,200,110),('Z02','Self-Service Kiosks','Accounts','kiosk',260,60,140,110),('Z03','Digital Corner','Cards','kiosk',420,60,150,110),
 ('Z04','Teller Line','Accounts','teller',40,200,250,120),('Z05','Waiting Area','Queue','waiting',310,200,260,120),
 ('Z06','Loan Office','Loans','advisor',600,60,170,110),('Z07','Mortgage Desk','Mortgages','advisor',600,190,170,90),('Z08','Wealth & Deposits','Deposits','advisor',600,300,170,90),
 ('Z09','Card Services','Cards','advisor',40,340,160,100),('Z10','FX & Gold Desk','FX','teller',220,340,160,100),('Z11','Cash Vault','Cash','vault',400,340,170,100),
 ('Z12','Queue Kiosk','Queue','checkout',600,410,170,70),('Z13','Entrance','Entrance','entrance',40,500,730,40)
 AS t(zone_id,zone_name,category,zone_type,x,y,w,h)) z;

-- Live tables fed by SP_STREAM_BANKING_EVENTS while the app is open
CREATE OR REPLACE TABLE DEMO.BANKING.LIVE_TRANSACTIONS (txn_id STRING, event_ts TIMESTAMP_NTZ, branch_id INT, atm_id INT, product_id INT, customer_id INT,
  amount_try NUMBER(14,2), channel STRING, txn_type STRING, merchant_category STRING, fraud_score FLOAT, is_flagged BOOLEAN);
CREATE OR REPLACE TABLE DEMO.BANKING.LIVE_ZONE_SENSORS (event_ts TIMESTAMP_NTZ, branch_id INT, zone_id STRING, occupancy INT, temperature_c FLOAT,
  cash_fill_pct FLOAT, queue_length INT, alert STRING);

-- Cash replenishment orders raised from the app ("Approve cash order") or the forecasting plan
CREATE TABLE IF NOT EXISTS DEMO.BANKING.CASH_ORDERS (
  order_id STRING DEFAULT UUID_STRING(),
  created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  atm_id INT, branch_id INT, cit_provider STRING, order_amount_try NUMBER(14,2), delivery_date DATE,
  status STRING DEFAULT 'SUBMITTED', source STRING DEFAULT 'Control Tower');

SELECT (SELECT COUNT(*) FROM DEMO.BANKING.ATM_CASH) atm_cash, (SELECT COUNT(*) FROM DEMO.BANKING.ATM_CASH_HISTORY) cash_hist,
 (SELECT COUNT(*) FROM DEMO.BANKING.BRANCH_FOOTFALL) footfall, (SELECT COUNT(*) FROM DEMO.BANKING.BRANCH_ZONES) zones;
