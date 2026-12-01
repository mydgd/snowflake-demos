-- =====================================================================
-- banking demo - FULL SETUP (all numbered scripts in one file)
-- Run top-to-bottom in a new account as SYSADMIN.
-- =====================================================================
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE DATABASE IF NOT EXISTS DEMO;


-- >>>>>>>>>>>>>>>>>>>> 01_schema_and_dimensions.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Bank retail banking demo — 01: schema and dimension tables (synthetic data)
-- Run on ADAPTIVE_WH.

CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
CREATE SCHEMA IF NOT EXISTS DEMO.BANKING;

-- 16 branches across 5 Turkish regions, 3 formats
CREATE OR REPLACE TABLE DEMO.BANKING.BRANCHES AS
WITH c AS (SELECT * FROM VALUES
 (1,'Istanbul Levent','Istanbul','Marmara',41.0819,29.0110),(2,'Istanbul Kadikoy','Istanbul','Marmara',40.9903,29.0290),(3,'Istanbul Bakirkoy','Istanbul','Marmara',40.9800,28.8720),
 (4,'Bursa','Bursa','Marmara',40.1885,29.0610),(5,'Kocaeli','Kocaeli','Marmara',40.7654,29.9408),
 (6,'Ankara Kizilay','Ankara','Central Anatolia',39.9208,32.8541),(7,'Ankara Cankaya','Ankara','Central Anatolia',39.9000,32.8600),(8,'Konya','Konya','Central Anatolia',37.8746,32.4932),(9,'Eskisehir','Eskisehir','Central Anatolia',39.7767,30.5206),
 (10,'Izmir Alsancak','Izmir','Aegean',38.4370,27.1428),(11,'Denizli','Denizli','Aegean',37.7765,29.0864),
 (12,'Antalya','Antalya','Mediterranean',36.8969,30.7133),(13,'Adana','Adana','Mediterranean',37.0000,35.3213),(14,'Mersin','Mersin','Mediterranean',36.8121,34.6415),
 (15,'Trabzon','Trabzon','Black Sea',41.0015,39.7178),(16,'Samsun','Samsun','Black Sea',41.2867,36.3300)
 AS t(branch_id,name,city,region,lat,lon))
SELECT branch_id, 'Snow Bank '||name AS branch_name, city, region, lat, lon,
 CASE WHEN branch_id IN (1,6,10) THEN 'Flagship' WHEN MOD(branch_id,3)=0 THEN 'Express' ELSE 'Standard' END AS branch_format,
 CASE WHEN branch_id IN (1,6,10) THEN 8 WHEN MOD(branch_id,3)=0 THEN 3 ELSE 5 END AS teller_count,
 CASE WHEN branch_id IN (1,6,10) THEN 4 WHEN MOD(branch_id,3)=0 THEN 1 ELSE 2 END AS advisor_count,
 DATEADD(year,-UNIFORM(3,25,RANDOM()),'2024-01-01')::DATE AS open_date
FROM c;

-- 4 ATMs per branch (64): lobby, drive-through, mall, metro
CREATE OR REPLACE TABLE DEMO.BANKING.ATMS AS
SELECT ROW_NUMBER() OVER (ORDER BY b.branch_id, l.n) AS atm_id,
 'ATM-'||LPAD(ROW_NUMBER() OVER (ORDER BY b.branch_id, l.n),3,'0') AS atm_code,
 b.branch_id, b.city, b.region, l.location_type,
 ROUND(b.lat + UNIFORM(-30,30,RANDOM())/1000,5) AS lat, ROUND(b.lon + UNIFORM(-30,30,RANDOM())/1000,5) AS lon,
 l.cash_capacity_try
FROM DEMO.BANKING.BRANCHES b CROSS JOIN (SELECT * FROM VALUES
 (1,'Branch Lobby',1200000),(2,'Drive-Through',800000),(3,'Shopping Mall',1500000),(4,'Metro Station',1000000)
 AS t(n,location_type,cash_capacity_try)) l;

-- 70 products: 10 subcategories x 7 variants, with fee, interest rate, avg ticket and rate/price elasticity
CREATE OR REPLACE TABLE DEMO.BANKING.PRODUCTS AS
WITH cat AS (SELECT * FROM VALUES
 ('Accounts','Current Account',  0.0, 15,   2500, -0.6),
 ('Cards','Credit Card',         48.0, 30,    850, -1.2),
 ('Cards','Debit Card',           0.0, 5,     420, -0.5),
 ('Loans','Personal Loan',       52.0, 250, 85000, -2.2),
 ('Loans','Auto Loan',           45.0, 400,320000, -1.8),
 ('Mortgages','Mortgage',        38.0, 900,2400000,-2.6),
 ('Deposits','Time Deposit',     44.0, 0,  150000, 1.9),
 ('Investments','Mutual Fund',    0.0, 60,  40000, -1.0),
 ('FX','FX & Gold',               0.0, 25,  18000, -0.9),
 ('Insurance','Bancassurance',    0.0, 120,  6000, -1.1)
 AS t(category,subcategory,interest_rate,fee,avg_ticket,elasticity)),
b AS (SELECT c.*, g.n FROM cat c CROSS JOIN (SELECT SEQ4()+1 n FROM TABLE(GENERATOR(ROWCOUNT=>7))) g)
SELECT ROW_NUMBER() OVER (ORDER BY category,subcategory,n) AS product_id,
 'PRD-'||LPAD(ROW_NUMBER() OVER (ORDER BY category,subcategory,n),4,'0') AS product_code,
 'Snow '||ARRAY_CONSTRUCT('Classic','Gold','Platinum','Young','Premier','Digital','Plus')[n-1]::STRING||' '||subcategory AS product_name,
 category, subcategory,
 ARRAY_CONSTRUCT('Mass','Mass','Affluent','Youth','Private','Digital','Mass')[n-1]::STRING AS target_segment,
 ROUND(interest_rate*(0.9+UNIFORM(0,20,RANDOM())/100),2) AS interest_rate_pct,
 ROUND(fee*(0.7+UNIFORM(0,60,RANDOM())/100),2) AS fee_try,
 ROUND(avg_ticket*(0.6+UNIFORM(0,80,RANDOM())/100)) AS avg_ticket_try,
 ROUND(elasticity*(0.8+UNIFORM(0,40,RANDOM())/100),2) AS rate_elasticity
FROM b;

-- Calendar: Turkish holidays, paydays, month-end, rate decision days (2024-01-01 .. today + 90)
CREATE OR REPLACE TABLE DEMO.BANKING.CALENDAR AS
SELECT d AS date_day, YEAR(d) yr, MONTH(d) mon, DAY(d) dom, DAYOFWEEKISO(d) dow, WEEKOFYEAR(d) wk,
 DAYOFWEEKISO(d)>=6 AS is_weekend,
 DAY(d) IN (1,15) OR d=LAST_DAY(d) AS is_payday,
 CASE WHEN d BETWEEN '2024-04-10' AND '2024-04-12' OR d BETWEEN '2025-03-30' AND '2025-04-01' OR d BETWEEN '2026-03-20' AND '2026-03-22' THEN 'Ramazan Bayrami'
      WHEN d BETWEEN '2024-06-16' AND '2024-06-19' OR d BETWEEN '2025-06-06' AND '2025-06-09' OR d BETWEEN '2026-05-27' AND '2026-05-30' THEN 'Kurban Bayrami'
      WHEN d IN ('2024-04-09','2024-06-15','2025-03-29','2025-06-05','2026-03-19','2026-05-26') THEN 'Bayram Eve'
      WHEN MONTH(d)=1 AND DAY(d)=1 THEN 'New Year'
      WHEN MONTH(d)=12 AND DAY(d) BETWEEN 26 AND 31 THEN 'Year-End'
      WHEN MONTH(d)=4 AND DAY(d)=23 THEN 'National Sovereignty Day'
      WHEN MONTH(d)=5 AND DAY(d)=1 THEN 'Labour Day'
      WHEN MONTH(d)=5 AND DAY(d)=19 THEN 'Youth Day'
      WHEN MONTH(d)=7 AND DAY(d)=15 THEN 'Democracy Day'
      WHEN MONTH(d)=8 AND DAY(d)=30 THEN 'Victory Day'
      WHEN MONTH(d)=10 AND DAY(d)=29 THEN 'Republic Day'
      WHEN MONTH(d)=11 AND DAY(d) BETWEEN 23 AND 29 AND DAYOFWEEKISO(d)=5 THEN 'Black Friday'
      ELSE NULL END AS holiday,
 -- policy rate path (%): high in 2024, easing through 2025-2026
 CASE WHEN d < '2024-03-21' THEN 45 WHEN d < '2024-12-26' THEN 50 WHEN d < '2025-01-23' THEN 47.5 WHEN d < '2025-03-06' THEN 45
      WHEN d < '2025-07-24' THEN 46 WHEN d < '2025-09-11' THEN 43 WHEN d < '2025-10-23' THEN 40.5 WHEN d < '2025-12-11' THEN 39.5
      WHEN d < '2026-03-12' THEN 38 WHEN d < '2026-06-11' THEN 35 WHEN d < '2026-09-10' THEN 33 ELSE 31 END AS policy_rate_pct
FROM (SELECT DATEADD(day,SEQ4(),'2024-01-01')::DATE d FROM TABLE(GENERATOR(ROWCOUNT=>1200))) WHERE d<=DATEADD(day,90,CURRENT_DATE());

-- ~85 marketing campaigns, one every 12 days, each ~10 days long
CREATE OR REPLACE TABLE DEMO.BANKING.CAMPAIGNS AS
SELECT campaign_id, campaign_name, category, channel, start_date, DATEADD(day,9,start_date) end_date, uplift_pct, budget_try FROM (
SELECT SEQ4()+1 campaign_id,
 ARRAY_CONSTRUCT('Zero-Interest Loan','Cashback Boost','Welcome Bonus','High-Yield Deposit','Mortgage Rate Cut','FX Fee Waiver','Card Points x3')[MOD(SEQ4(),7)]::STRING campaign_name,
 ARRAY_CONSTRUCT('Loans','Cards','Accounts','Deposits','Mortgages','FX','Cards','Investments','Insurance')[MOD(SEQ4()*4,9)]::STRING category,
 ARRAY_CONSTRUCT('Mobile App','TV','Social','Branch','SMS')[MOD(SEQ4(),5)]::STRING channel,
 DATEADD(day,SEQ4()*12,'2024-01-08')::DATE start_date, ROUND(UNIFORM(10,35,RANDOM())/100,2) uplift_pct,
 UNIFORM(500,5000,RANDOM())*1000 budget_try
FROM TABLE(GENERATOR(ROWCOUNT=>90)));

-- 30k customers with segment, age band, home branch, credit score, digital flag
CREATE OR REPLACE TABLE DEMO.BANKING.CUSTOMERS AS
SELECT SEQ4()+1 customer_id,
 ARRAY_CONSTRUCT('Mass','Mass','Mass','Affluent','Affluent','Youth','Private','SME')[UNIFORM(0,7,RANDOM())]::STRING segment,
 ARRAY_CONSTRUCT('18-24','25-34','35-44','45-54','55+')[UNIFORM(0,4,RANDOM())]::STRING age_band,
 UNIFORM(1,16,RANDOM()) home_branch_id, UNIFORM(450,1900,RANDOM()) credit_score,
 UNIFORM(1,100,RANDOM())<=68 is_digital_active,
 DATEADD(day,-UNIFORM(0,4000,RANDOM()),CURRENT_DATE()) customer_since
FROM TABLE(GENERATOR(ROWCOUNT=>30000));

SELECT (SELECT COUNT(*) FROM DEMO.BANKING.BRANCHES) branches, (SELECT COUNT(*) FROM DEMO.BANKING.ATMS) atms,
 (SELECT COUNT(*) FROM DEMO.BANKING.PRODUCTS) products, (SELECT COUNT(*) FROM DEMO.BANKING.CALENDAR) days,
 (SELECT COUNT(*) FROM DEMO.BANKING.CAMPAIGNS) campaigns, (SELECT COUNT(*) FROM DEMO.BANKING.CUSTOMERS) customers;

-- ATM coordinates: within ~1 km of their branch, on land (checked against the Natural Earth Türkiye border)
UPDATE DEMO.BANKING.ATMS a SET lat = v.lat, lon = v.lon
FROM (SELECT column1 atm_id, column2 lat, column3 lon FROM VALUES
 (1,41.08190,29.02610),
 (2,41.08757,29.00911),
 (3,41.07361,29.00957),
 (4,41.09074,29.00462),
 (5,40.98538,29.04129),
 (6,40.99602,29.03679),
 (7,40.98586,29.04023),
 (8,40.98437,29.04172),
 (9,40.98490,28.86573),
 (10,40.98534,28.87696),
 (11,40.98282,28.86425),
 (12,40.98270,28.86535),
 (13,40.18599,29.06609),
 (14,40.19365,29.05502),
 (15,40.17870,29.05335),
 (16,40.18799,29.05384),
 (17,40.76898,29.93378),
 (18,40.77105,29.93427),
 (19,40.77265,29.93534),
 (20,40.76145,29.93481),
 (21,39.91649,32.86253),
 (22,39.91386,32.86188),
 (23,39.91465,32.84697),
 (24,39.92050,32.84162),
 (25,39.89730,32.86883),
 (26,39.89405,32.85792),
 (27,39.89640,32.85227),
 (28,39.90634,32.85541),
 (29,37.86399,32.49708),
 (30,37.88141,32.50348),
 (31,37.87806,32.50145),
 (32,37.87855,32.49667),
 (33,39.77656,30.52830),
 (34,39.77276,30.51593),
 (35,39.77905,30.50953),
 (36,39.78538,30.53020),
 (37,38.42961,27.15345),
 (38,38.42955,27.15362),
 (39,38.43067,27.14337),
 (40,38.42900,27.14223),
 (41,37.77090,29.08347),
 (42,37.77243,29.09203),
 (43,37.78445,29.07647),
 (44,37.78193,29.09386),
 (45,36.89711,30.72745),
 (46,36.88826,30.70401),
 (47,36.89838,30.72721),
 (48,36.90778,30.71887),
 (49,36.99621,35.31039),
 (50,37.00591,35.32054),
 (51,37.00832,35.32405),
 (52,37.00330,35.33339),
 (53,36.80280,34.63778),
 (54,36.81215,34.63594),
 (55,36.81936,34.65242),
 (56,36.81910,34.64964),
 (57,40.99870,39.72245),
 (58,40.99418,39.72854),
 (59,41.00097,39.73321),
 (60,40.99406,39.71872),
 (61,41.29658,36.33015),
 (62,41.28177,36.33718),
 (63,41.29402,36.33094),
 (64,41.28112,36.33864)) v
WHERE a.atm_id = v.atm_id;


-- >>>>>>>>>>>>>>>>>>>> 02_daily_fact.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Bank retail banking demo — 02: daily facts (2024-01-01 .. yesterday)
--  a) DAILY_BANKING: branch x product x day (~1.2M rows): transactions, new accounts, volume, fee income, NII
--     Demand = base x branch format x trend x weekday x payday x holidays/bayram x policy-rate effect (elasticity) x campaign lift x noise
--  b) ATM_WITHDRAWALS: ATM x day: count + TRY cash withdrawn (forecast target for cash replenishment)

CREATE OR REPLACE TABLE DEMO.BANKING.DAILY_BANKING AS
WITH base AS (
 SELECT b.branch_id, b.branch_format, p.product_id, p.category, p.subcategory, p.fee_try, p.interest_rate_pct, p.avg_ticket_try, p.rate_elasticity,
  CASE p.subcategory WHEN 'Current Account' THEN 120 WHEN 'Credit Card' THEN 200 WHEN 'Debit Card' THEN 260 WHEN 'Personal Loan' THEN 6
   WHEN 'Auto Loan' THEN 1.5 WHEN 'Mortgage' THEN 0.8 WHEN 'Time Deposit' THEN 10 WHEN 'Mutual Fund' THEN 8 WHEN 'FX & Gold' THEN 25 ELSE 3 END
  * CASE b.branch_format WHEN 'Flagship' THEN 1.7 WHEN 'Standard' THEN 1.0 ELSE 0.55 END
  * (0.6 + MOD(p.product_id*7+b.branch_id*3,10)/10) AS base_txns
 FROM DEMO.BANKING.BRANCHES b CROSS JOIN DEMO.BANKING.PRODUCTS p),
d AS (
 SELECT bs.*, c.date_day, c.holiday, c.dow, c.is_payday, c.policy_rate_pct, cp.uplift_pct,
  bs.base_txns
  * (1 + 0.12*DATEDIFF(day,'2024-01-01',c.date_day)/365)
  * CASE WHEN bs.category='Cards' THEN IFF(c.dow>=6,1.15,IFF(c.dow=5,1.1,1))
         ELSE CASE WHEN c.dow=7 THEN 0.25 WHEN c.dow=6 THEN 0.45 WHEN c.dow=1 THEN 1.15 WHEN c.dow=5 THEN 1.1 ELSE 1 END END
  * IFF(c.is_payday AND bs.category IN ('Cards','Accounts','FX','Investments'), 1.35, 1)
  * CASE c.holiday WHEN 'Bayram Eve' THEN IFF(bs.category IN ('Cards','Accounts'),1.6,1.1)
     WHEN 'Ramazan Bayrami' THEN IFF(bs.category='Cards',1.2,0.3) WHEN 'Kurban Bayrami' THEN IFF(bs.category='Cards',1.2,0.3)
     WHEN 'Black Friday' THEN IFF(bs.category='Cards',2.2,IFF(bs.subcategory='Personal Loan',1.5,1))
     WHEN 'Year-End' THEN IFF(bs.category IN ('Deposits','Investments'),1.5,1.1)
     WHEN 'New Year' THEN 0.4 ELSE IFF(c.holiday IS NOT NULL, IFF(bs.category='Cards',1,0.35), 1) END
  * IFF(bs.category IN ('Loans','Mortgages','Deposits'), GREATEST(0.3, 1 + bs.rate_elasticity*(c.policy_rate_pct-40)/100), 1)
  * IFF(cp.uplift_pct IS NOT NULL, 1 + 1.5*cp.uplift_pct, 1) AS lam
 FROM base bs JOIN DEMO.BANKING.CALENDAR c ON c.date_day BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())
 LEFT JOIN DEMO.BANKING.CAMPAIGNS cp ON cp.category=bs.category AND c.date_day BETWEEN cp.start_date AND cp.end_date),
t AS (
 SELECT date_day, branch_id, product_id, category, fee_try, interest_rate_pct, avg_ticket_try, uplift_pct,
  GREATEST(0, ROUND(lam*(0.7+UNIFORM(0,60,RANDOM())/100))) AS transactions
 FROM d)
SELECT date_day, branch_id, product_id, transactions,
 ROUND(transactions * CASE category WHEN 'Accounts' THEN 0.03 WHEN 'Cards' THEN 0.006 WHEN 'Loans' THEN 0.6 WHEN 'Mortgages' THEN 0.5
   WHEN 'Deposits' THEN 0.35 WHEN 'Investments' THEN 0.2 WHEN 'Insurance' THEN 0.7 ELSE 0 END * (0.7+UNIFORM(0,60,RANDOM())/100)) AS new_accounts,
 ROUND(transactions * avg_ticket_try * (0.75+UNIFORM(0,50,RANDOM())/100), 2) AS txn_volume_try,
 ROUND(transactions * fee_try * 2.0, 2) AS fee_income_try,
 ROUND(transactions * avg_ticket_try * interest_rate_pct/100/365 * 30 * IFF(category='Deposits',-0.85,1), 2) AS net_interest_income_try,
 COALESCE(uplift_pct,0) AS campaign_uplift_pct, uplift_pct IS NOT NULL AS on_campaign
FROM t;

-- Daily ATM cash withdrawals per ATM (location mix, weekday, payday, bayram eve spikes, inflation trend)
CREATE OR REPLACE TABLE DEMO.BANKING.ATM_WITHDRAWALS AS
WITH x AS (
 SELECT c.date_day, a.atm_id, a.branch_id, a.location_type,
  CASE a.location_type WHEN 'Shopping Mall' THEN 280000 WHEN 'Branch Lobby' THEN 220000 WHEN 'Metro Station' THEN 180000 ELSE 120000 END
  * CASE b.branch_format WHEN 'Flagship' THEN 1.5 WHEN 'Standard' THEN 1.0 ELSE 0.7 END
  * (0.8 + MOD(a.atm_id*13,9)/20)
  * (1 + 0.25*DATEDIFF(day,'2024-01-01',c.date_day)/365)
  * CASE c.dow WHEN 5 THEN 1.25 WHEN 6 THEN IFF(a.location_type='Shopping Mall',1.45,1.1) WHEN 7 THEN IFF(a.location_type='Metro Station',0.5,IFF(a.location_type='Shopping Mall',1.2,0.8)) ELSE 1 END
  * IFF(c.is_payday, 1.45, 1)
  * CASE c.holiday WHEN 'Bayram Eve' THEN 2.2 WHEN 'Ramazan Bayrami' THEN 1.3 WHEN 'Kurban Bayrami' THEN 1.3 WHEN 'Year-End' THEN 1.2 WHEN 'Black Friday' THEN 1.3 ELSE 1 END AS lam_try
 FROM DEMO.BANKING.ATMS a JOIN DEMO.BANKING.BRANCHES b USING(branch_id)
 JOIN DEMO.BANKING.CALENDAR c ON c.date_day BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE()))
SELECT date_day, atm_id, branch_id,
 ROUND(lam_try*(0.8+UNIFORM(0,40,RANDOM())/100), -2) AS cash_withdrawn_try,
 ROUND(lam_try*(0.8+UNIFORM(0,40,RANDOM())/100) / (1200*(1+0.25*DATEDIFF(day,'2024-01-01',date_day)/365))) AS withdrawal_count
FROM x;

SELECT 'DAILY_BANKING' t, COUNT(*), SUM(transactions), MIN(date_day), MAX(date_day) FROM DEMO.BANKING.DAILY_BANKING
UNION ALL SELECT 'ATM_WITHDRAWALS', COUNT(*), SUM(cash_withdrawn_try), MIN(date_day), MAX(date_day) FROM DEMO.BANKING.ATM_WITHDRAWALS;


-- >>>>>>>>>>>>>>>>>>>> 03_state_traffic_twin.sql <<<<<<<<<<<<<<<<<<<<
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


-- >>>>>>>>>>>>>>>>>>>> 04_analytic_views.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Bank retail banking demo — 04: analytic views used by the app, the agent and the notebook

CREATE OR REPLACE VIEW DEMO.BANKING.V_BANKING_ENRICHED AS
SELECT d.date_day, d.branch_id, b.branch_name, b.city, b.region, b.branch_format, d.product_id, p.product_code, p.product_name, p.category, p.subcategory,
 p.target_segment, d.transactions, d.new_accounts, d.txn_volume_try, d.fee_income_try, d.net_interest_income_try,
 d.fee_income_try + d.net_interest_income_try AS total_revenue_try, d.campaign_uplift_pct, d.on_campaign,
 c.holiday, c.is_weekend, c.is_payday, c.policy_rate_pct
FROM DEMO.BANKING.DAILY_BANKING d JOIN DEMO.BANKING.BRANCHES b USING(branch_id) JOIN DEMO.BANKING.PRODUCTS p USING(product_id)
JOIN DEMO.BANKING.CALENDAR c ON c.date_day=d.date_day;

CREATE OR REPLACE VIEW DEMO.BANKING.V_ATM_WITHDRAWALS_ENRICHED AS
SELECT w.date_day, w.atm_id, a.atm_code, a.location_type, w.branch_id, b.branch_name, b.city, b.region,
 w.cash_withdrawn_try, w.withdrawal_count, c.holiday, c.is_weekend, c.is_payday, c.dow
FROM DEMO.BANKING.ATM_WITHDRAWALS w JOIN DEMO.BANKING.ATMS a USING(atm_id) JOIN DEMO.BANKING.BRANCHES b ON b.branch_id=w.branch_id
JOIN DEMO.BANKING.CALENDAR c ON c.date_day=w.date_day;

CREATE OR REPLACE VIEW DEMO.BANKING.V_ATM_CASH_STATUS AS
SELECT c.atm_id, a.atm_code, a.location_type, c.branch_id, b.branch_name, b.city, b.region, a.lat, a.lon, c.lead_time_days,
 c.cash_capacity_try, c.current_cash_try, c.on_order_cash_try, c.reorder_point_try, c.safety_cash_try, c.avg_daily_withdrawal_try,
 ROUND(100*DIV0(c.current_cash_try, c.cash_capacity_try),1) cash_fill_pct,
 ROUND(DIV0(c.current_cash_try, c.avg_daily_withdrawal_try),1) days_of_cash,
 CASE WHEN c.current_cash_try < c.avg_daily_withdrawal_try*0.2 THEN 'Cash Out'
      WHEN c.current_cash_try < c.safety_cash_try THEN 'Critical'
      WHEN c.current_cash_try < c.reorder_point_try THEN 'Reorder'
      WHEN c.current_cash_try >= 0.95*c.cash_capacity_try OR DIV0(c.current_cash_try, c.avg_daily_withdrawal_try) > 6 THEN 'Idle Cash'
      ELSE 'Healthy' END cash_status,
 ROUND(GREATEST(0, LEAST(c.cash_capacity_try, c.avg_daily_withdrawal_try*(c.lead_time_days+4)) - c.current_cash_try - c.on_order_cash_try),-3) suggested_order_try,
 -- withdrawals that would be declined before the next delivery lands (customer impact proxy)
 ROUND(GREATEST(0, c.avg_daily_withdrawal_try*c.lead_time_days - c.current_cash_try - c.on_order_cash_try),-2) withdrawals_at_risk_try,
 -- cost of carry on cash above 7 days of demand (policy rate, annualised -> daily)
 ROUND(GREATEST(0, c.current_cash_try - c.avg_daily_withdrawal_try*7) * 0.31/365, 2) idle_cash_cost_daily_try,
 c.last_updated
FROM DEMO.BANKING.ATM_CASH c JOIN DEMO.BANKING.ATMS a USING(atm_id) JOIN DEMO.BANKING.BRANCHES b ON b.branch_id=c.branch_id;

SELECT cash_status, COUNT(*), SUM(withdrawals_at_risk_try), SUM(suggested_order_try) FROM DEMO.BANKING.V_ATM_CASH_STATUS GROUP BY 1;


-- >>>>>>>>>>>>>>>>>>>> 05_streaming_procedure.sql <<<<<<<<<<<<<<<<<<<<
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


-- >>>>>>>>>>>>>>>>>>>> 06_forecasting_and_actions.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Bank retail banking demo — 06: forecasting & cash replenishment (same SQL as banking/Machine Learning/banking_forecasting.ipynb)
-- Model 1: ATM cash demand  — multi-series SNOWFLAKE.ML.FORECAST per region x ATM location type (20 series)
-- Model 2: product demand   — multi-series per product category (10 series), with policy rate + campaign features
-- Output: FORECAST_* tables + CASH_REPLENISHMENT_PLAN per ATM.

USE SCHEMA DEMO.BANKING;

-- ===== Model 1: ATM cash demand =====
CREATE OR REPLACE VIEW FCST_ATM_TRAIN AS
SELECT w.region || ' | ' || w.location_type AS series, w.date_day::TIMESTAMP_NTZ AS ts, SUM(w.cash_withdrawn_try)::FLOAT AS cash_try,
  MAX(IFF(c.is_weekend,1,0)) is_weekend, MAX(IFF(c.is_payday,1,0)) is_payday,
  MAX(IFF(c.holiday='Bayram Eve',1,0)) is_bayram_eve, MAX(IFF(c.holiday IN ('Ramazan Bayrami','Kurban Bayrami'),1,0)) is_bayram,
  MAX(IFF(c.holiday IS NOT NULL AND c.holiday NOT IN ('Bayram Eve','Ramazan Bayrami','Kurban Bayrami'),1,0)) is_holiday
FROM V_ATM_WITHDRAWALS_ENRICHED w JOIN CALENDAR c ON c.date_day=w.date_day
GROUP BY 1,2;

-- Backtest: train until 60 days ago, score the held-out 60 days
CREATE OR REPLACE VIEW FCST_ATM_TRAIN_BT AS SELECT * FROM FCST_ATM_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST ATM_CASH_BT(
  INPUT_DATA => TABLE(FCST_ATM_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'CASH_TRY');

CREATE OR REPLACE TABLE FORECAST_ATM_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(ATM_CASH_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_payday, is_bayram_eve, is_bayram, is_holiday FROM FCST_ATM_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.cash_try actual FROM f JOIN FCST_ATM_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT SPLIT_PART(series,' | ',2) location_type, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) mape_pct,
  ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) wape_pct
FROM FORECAST_ATM_BACKTEST GROUP BY 1 ORDER BY wape_pct;

-- Production model on full history
CREATE OR REPLACE SNOWFLAKE.ML.FORECAST ATM_CASH_MODEL(
  INPUT_DATA => TABLE(FCST_ATM_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'CASH_TRY',
  CONFIG_OBJECT => {'on_error':'skip'});

CREATE OR REPLACE VIEW FCST_ATM_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend, IFF(c.is_payday,1,0) is_payday,
  IFF(c.holiday='Bayram Eve',1,0) is_bayram_eve, IFF(c.holiday IN ('Ramazan Bayrami','Kurban Bayrami'),1,0) is_bayram,
  IFF(c.holiday IS NOT NULL AND c.holiday NOT IN ('Bayram Eve','Ramazan Bayrami','Kurban Bayrami'),1,0) is_holiday
FROM (SELECT DISTINCT series FROM FCST_ATM_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_ATM_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_ATM_TRAIN));

CREATE OR REPLACE TABLE FORECAST_ATM_RESULTS AS
SELECT series::STRING series, SPLIT_PART(series::STRING,' | ',1) region, SPLIT_PART(series::STRING,' | ',2) location_type, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),-2) forecast_cash_try, ROUND(GREATEST(lower_bound,0),-2) lower_bound, ROUND(upper_bound,-2) upper_bound
FROM TABLE(ATM_CASH_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_ATM_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

-- ===== Model 2: product demand (transactions per category) =====
CREATE OR REPLACE VIEW FCST_PRODUCT_TRAIN AS
SELECT e.category AS series, e.date_day::TIMESTAMP_NTZ ts, SUM(e.transactions)::FLOAT transactions,
  MAX(IFF(e.is_weekend,1,0)) is_weekend, MAX(IFF(e.is_payday,1,0)) is_payday, MAX(IFF(e.holiday IS NOT NULL,1,0)) is_holiday,
  MAX(e.campaign_uplift_pct) campaign_uplift, MAX(e.policy_rate_pct) policy_rate
FROM V_BANKING_ENRICHED e GROUP BY 1,2;

CREATE OR REPLACE VIEW FCST_PRODUCT_TRAIN_BT AS SELECT * FROM FCST_PRODUCT_TRAIN WHERE ts < DATEADD(day,-60,CURRENT_DATE());

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST PRODUCT_DEMAND_BT(
  INPUT_DATA => TABLE(FCST_PRODUCT_TRAIN_BT), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'TRANSACTIONS');

CREATE OR REPLACE TABLE FORECAST_PRODUCT_BACKTEST AS
WITH f AS (
  SELECT series::STRING series, ts, forecast FROM TABLE(PRODUCT_DEMAND_BT!FORECAST(
    INPUT_DATA => TABLE(SELECT series, ts, is_weekend, is_payday, is_holiday, campaign_uplift, policy_rate FROM FCST_PRODUCT_TRAIN WHERE ts >= DATEADD(day,-60,CURRENT_DATE())),
    SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS')))
SELECT f.series, f.ts, f.forecast, t.transactions actual FROM f JOIN FCST_PRODUCT_TRAIN t ON t.series=f.series AND t.ts=f.ts;

SELECT series category, ROUND(100*AVG(ABS(forecast-actual)/NULLIF(actual,0)),1) mape_pct,
  ROUND(100*SUM(ABS(forecast-actual))/SUM(actual),1) wape_pct
FROM FORECAST_PRODUCT_BACKTEST GROUP BY 1 ORDER BY wape_pct;

CREATE OR REPLACE SNOWFLAKE.ML.FORECAST PRODUCT_DEMAND_MODEL(
  INPUT_DATA => TABLE(FCST_PRODUCT_TRAIN), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS', TARGET_COLNAME => 'TRANSACTIONS',
  CONFIG_OBJECT => {'on_error':'skip'});

-- Known future features: calendar, scheduled campaigns, current policy rate held flat
CREATE OR REPLACE VIEW FCST_PRODUCT_FUTURE AS
SELECT sr.series, c.date_day::TIMESTAMP_NTZ ts, IFF(c.is_weekend,1,0) is_weekend, IFF(c.is_payday,1,0) is_payday, IFF(c.holiday IS NOT NULL,1,0) is_holiday,
  COALESCE(MAX(cp.uplift_pct),0) campaign_uplift, c.policy_rate_pct policy_rate
FROM (SELECT DISTINCT series FROM FCST_PRODUCT_TRAIN) sr
JOIN CALENDAR c ON c.date_day > (SELECT MAX(ts) FROM FCST_PRODUCT_TRAIN) AND c.date_day <= DATEADD(day,90,(SELECT MAX(ts) FROM FCST_PRODUCT_TRAIN))
LEFT JOIN CAMPAIGNS cp ON cp.category=sr.series AND c.date_day BETWEEN cp.start_date AND cp.end_date
GROUP BY 1,2,3,4,5,7;

CREATE OR REPLACE TABLE FORECAST_PRODUCT_RESULTS AS
SELECT series::STRING category, ts::DATE forecast_date,
  ROUND(GREATEST(forecast,0),1) forecast_transactions, ROUND(GREATEST(lower_bound,0),1) lower_bound, ROUND(upper_bound,1) upper_bound
FROM TABLE(PRODUCT_DEMAND_MODEL!FORECAST(INPUT_DATA => TABLE(FCST_PRODUCT_FUTURE), SERIES_COLNAME => 'SERIES', TIMESTAMP_COLNAME => 'TS'));

CREATE OR REPLACE TABLE FORECAST_FEATURE_IMPORTANCE AS
SELECT 'ATM_CASH' model, series::STRING series, feature_name, ROUND(score,4) score, feature_type FROM TABLE(ATM_CASH_MODEL!EXPLAIN_FEATURE_IMPORTANCE())
UNION ALL
SELECT 'PRODUCT_DEMAND', series::STRING, feature_name, ROUND(score,4), feature_type FROM TABLE(PRODUCT_DEMAND_MODEL!EXPLAIN_FEATURE_IMPORTANCE());

-- ===== Forecast-driven cash replenishment plan per ATM =====
CREATE OR REPLACE TABLE CASH_REPLENISHMENT_PLAN AS
WITH mix AS (
  SELECT atm_id, region, location_type, SUM(cash_withdrawn_try) amt,
    RATIO_TO_REPORT(SUM(cash_withdrawn_try)) OVER (PARTITION BY region, location_type) share
  FROM V_ATM_WITHDRAWALS_ENRICHED WHERE date_day >= DATEADD(day,-28,CURRENT_DATE()) GROUP BY 1,2,3),
fc AS (SELECT region, location_type,
        SUM(IFF(forecast_date <= DATEADD(day,7,CURRENT_DATE()), forecast_cash_try,0))/7 daily_fc_7d,
        SUM(IFF(forecast_date <= DATEADD(day,30,CURRENT_DATE()), forecast_cash_try,0)) fc_30d
       FROM FORECAST_ATM_RESULTS GROUP BY 1,2)
SELECT v.atm_id, v.atm_code, v.location_type, v.branch_id, v.branch_name, v.city, v.region, v.lead_time_days,
  v.cash_capacity_try, v.current_cash_try, v.on_order_cash_try, v.cash_status,
  ROUND(m.share*fc.daily_fc_7d,-2) forecast_daily_cash_try, ROUND(m.share*fc.fc_30d,-3) forecast_30d_cash_try,
  ROUND(DIV0(v.current_cash_try, m.share*fc.daily_fc_7d),1) days_until_cash_out,
  DATEADD(day, LEAST(60,FLOOR(DIV0(v.current_cash_try, m.share*fc.daily_fc_7d))), CURRENT_DATE()) projected_cash_out_date,
  ROUND(GREATEST(0, LEAST(v.cash_capacity_try, m.share*fc.daily_fc_7d*(v.lead_time_days+4) + v.safety_cash_try) - v.current_cash_try - v.on_order_cash_try),-3) recommended_order_try,
  CASE WHEN DIV0(v.current_cash_try, m.share*fc.daily_fc_7d) < v.lead_time_days THEN 'URGENT'
       WHEN DIV0(v.current_cash_try, m.share*fc.daily_fc_7d) < v.lead_time_days+1 THEN 'SOON' ELSE 'OK' END priority,
  IFF(v.region IN ('Marmara','Aegean'),'Brinks Guvenlik','Loomis Nakit Tasima') cit_provider
FROM V_ATM_CASH_STATUS v JOIN mix m ON m.atm_id=v.atm_id
JOIN fc ON fc.region=m.region AND fc.location_type=m.location_type;

SELECT priority, COUNT(*) atms, SUM(recommended_order_try) cash_to_order_try FROM CASH_REPLENISHMENT_PLAN GROUP BY 1 ORDER BY 1 DESC;


-- >>>>>>>>>>>>>>>>>>>> 07_semantic_view_and_agent.sql <<<<<<<<<<<<<<<<<<<<
-- Snow Bank retail banking demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 06_forecasting_and_actions.sql (FORECAST_ATM_RESULTS, FORECAST_PRODUCT_RESULTS, CASH_REPLENISHMENT_PLAN).

CREATE OR REPLACE SEMANTIC VIEW DEMO.BANKING.BANKING_SV
TABLES (
  banking AS DEMO.BANKING.DAILY_BANKING PRIMARY KEY (date_day, branch_id, product_id) COMMENT='Daily banking activity by branch and product: transactions, new accounts, volume, fee income, net interest income',
  branches AS DEMO.BANKING.BRANCHES PRIMARY KEY (branch_id) COMMENT='Branch master: city, region, format, tellers',
  products AS DEMO.BANKING.PRODUCTS PRIMARY KEY (product_id) COMMENT='Banking products: category, subcategory, segment, interest rate, fee',
  cal AS DEMO.BANKING.CALENDAR PRIMARY KEY (date_day) COMMENT='Calendar with Turkish holidays, bayram, paydays and the central bank policy rate',
  atms AS DEMO.BANKING.ATMS PRIMARY KEY (atm_id) COMMENT='ATM master: location type, capacity, branch',
  withdrawals AS DEMO.BANKING.ATM_WITHDRAWALS PRIMARY KEY (date_day, atm_id) COMMENT='Daily ATM cash withdrawals (TRY) per ATM',
  atm_cash AS DEMO.BANKING.V_ATM_CASH_STATUS PRIMARY KEY (atm_id) COMMENT='Current ATM cash position and cash status',
  cash_plan AS DEMO.BANKING.CASH_REPLENISHMENT_PLAN PRIMARY KEY (atm_id) COMMENT='Forecast-driven ATM cash replenishment recommendations',
  atm_forecast AS DEMO.BANKING.FORECAST_ATM_RESULTS PRIMARY KEY (region, location_type, forecast_date) COMMENT='90-day ML forecast of ATM cash withdrawals by region and ATM location type (TRY)',
  product_forecast AS DEMO.BANKING.FORECAST_PRODUCT_RESULTS PRIMARY KEY (category, forecast_date) COMMENT='90-day ML forecast of daily transactions by product category',
  live_txn AS DEMO.BANKING.LIVE_TRANSACTIONS PRIMARY KEY (txn_id) COMMENT='Live transactions of the last 24 hours with fraud score and fraud flag'
)
RELATIONSHIPS (
  banking_branch AS banking(branch_id) REFERENCES branches,
  banking_product AS banking(product_id) REFERENCES products,
  banking_cal AS banking(date_day) REFERENCES cal,
  wd_atm AS withdrawals(atm_id) REFERENCES atms,
  wd_cal AS withdrawals(date_day) REFERENCES cal,
  atm_branch AS atms(branch_id) REFERENCES branches,
  cash_atm AS atm_cash(atm_id) REFERENCES atms,
  plan_atm AS cash_plan(atm_id) REFERENCES atms,
  live_branch AS live_txn(branch_id) REFERENCES branches
)
FACTS (
  banking.transactions AS transactions, banking.new_accounts AS new_accounts, banking.txn_volume_try AS txn_volume_try,
  banking.fee_income_try AS fee_income_try, banking.net_interest_income_try AS net_interest_income_try,
  withdrawals.cash_withdrawn_try AS cash_withdrawn_try, withdrawals.withdrawal_count AS withdrawal_count,
  atm_cash.current_cash_try AS current_cash_try, atm_cash.cash_capacity_try AS cash_capacity_try, atm_cash.cash_fill_pct AS cash_fill_pct,
  atm_cash.days_of_cash AS days_of_cash, atm_cash.suggested_order_try AS suggested_order_try, atm_cash.withdrawals_at_risk_try AS withdrawals_at_risk_try,
  atm_cash.idle_cash_cost_daily_try AS idle_cash_cost_daily_try,
  cash_plan.recommended_order_try AS recommended_order_try, cash_plan.forecast_30d_cash_try AS forecast_30d_cash_try, cash_plan.days_until_cash_out AS days_until_cash_out,
  atm_forecast.forecast_cash_try AS forecast_cash_try, atm_forecast.atm_lower_bound AS lower_bound, atm_forecast.atm_upper_bound AS upper_bound,
  product_forecast.forecast_transactions AS forecast_transactions,
  live_txn.amount_try AS amount_try, live_txn.fraud_score AS fraud_score
)
DIMENSIONS (
  banking.activity_date AS date_day WITH SYNONYMS=('date','day') COMMENT='Activity date',
  banking.activity_month AS DATE_TRUNC('month', date_day) COMMENT='Activity month',
  banking.activity_week AS DATE_TRUNC('week', date_day) COMMENT='Activity week',
  banking.on_campaign AS on_campaign COMMENT='Whether a marketing campaign was running for the product category that day',
  branches.branch_name AS branch_name WITH SYNONYMS=('branch','sube','location'), branches.city AS city,
  branches.region AS region WITH SYNONYMS=('bolge','area') COMMENT='Marmara, Central Anatolia, Aegean, Mediterranean, Black Sea',
  branches.branch_format AS branch_format COMMENT='Flagship, Standard, Express',
  products.product_name AS product_name WITH SYNONYMS=('product','urun'),
  products.category AS category WITH SYNONYMS=('product category','product line') COMMENT='Accounts, Cards, Loans, Mortgages, Deposits, Investments, FX, Insurance',
  products.subcategory AS subcategory COMMENT='Current Account, Credit Card, Debit Card, Personal Loan, Auto Loan, Mortgage, Time Deposit, Mutual Fund, FX & Gold, Bancassurance',
  products.target_segment AS target_segment COMMENT='Mass, Affluent, Youth, Private, Digital',
  cal.holiday AS holiday COMMENT='Holiday/event e.g. Ramazan Bayrami, Kurban Bayrami, Bayram Eve, Black Friday, Year-End, Republic Day',
  cal.is_weekend AS is_weekend, cal.is_payday AS is_payday COMMENT='1st, 15th and last day of month (salary days)',
  cal.policy_rate_pct AS policy_rate_pct COMMENT='Central bank policy rate (%) in effect that day',
  atms.atm_code AS atm_code WITH SYNONYMS=('atm'), atms.location_type AS location_type COMMENT='Branch Lobby, Drive-Through, Shopping Mall, Metro Station',
  withdrawals.withdrawal_date AS date_day COMMENT='ATM withdrawal date',
  withdrawals.withdrawal_month AS DATE_TRUNC('month', date_day),
  atm_cash.cash_status AS cash_status COMMENT='Cash Out, Critical, Reorder, Healthy, Idle Cash',
  cash_plan.priority AS priority COMMENT='Cash replenishment urgency: URGENT, SOON, OK',
  cash_plan.projected_cash_out_date AS projected_cash_out_date,
  cash_plan.cit_provider AS cit_provider WITH SYNONYMS=('cash in transit','CIT'),
  atm_forecast.atm_forecast_date AS forecast_date, atm_forecast.atm_forecast_region AS region, atm_forecast.atm_forecast_location AS location_type,
  product_forecast.product_forecast_date AS forecast_date, product_forecast.product_forecast_category AS category,
  live_txn.event_ts AS event_ts, live_txn.channel AS channel COMMENT='ATM, POS, E-Commerce, Contactless, Mobile App, Internet Banking, Branch',
  live_txn.txn_type AS txn_type COMMENT='Card Purchase, ATM Withdrawal, Money Transfer, Bill Payment, FX Trade',
  live_txn.merchant_category AS merchant_category, live_txn.is_flagged AS is_flagged WITH SYNONYMS=('fraud flag','suspicious')
)
METRICS (
  banking.total_transactions AS SUM(banking.transactions) WITH SYNONYMS=('transaction count','volume'),
  banking.total_new_accounts AS SUM(banking.new_accounts) WITH SYNONYMS=('new customers','originations','acquisitions'),
  banking.total_txn_volume AS SUM(banking.txn_volume_try) COMMENT='Transaction volume in TRY',
  banking.total_fee_income AS SUM(banking.fee_income_try) WITH SYNONYMS=('fees','commission income'),
  banking.total_nii AS SUM(banking.net_interest_income_try) WITH SYNONYMS=('net interest income','NII'),
  banking.total_revenue AS SUM(banking.fee_income_try + banking.net_interest_income_try) WITH SYNONYMS=('revenue','income') COMMENT='Fee income + net interest income (TRY)',
  withdrawals.total_cash_withdrawn AS SUM(withdrawals.cash_withdrawn_try) WITH SYNONYMS=('ATM cash demand','withdrawals'),
  withdrawals.total_withdrawal_count AS SUM(withdrawals.withdrawal_count),
  atm_cash.total_current_cash AS SUM(atm_cash.current_cash_try) COMMENT='Cash currently loaded in ATMs (TRY)',
  atm_cash.total_withdrawals_at_risk AS SUM(atm_cash.withdrawals_at_risk_try) COMMENT='Withdrawals likely declined before next delivery (TRY)',
  atm_cash.total_idle_cash_cost AS SUM(atm_cash.idle_cash_cost_daily_try) COMMENT='Daily cost of carry for excess ATM cash (TRY)',
  atm_cash.cash_out_count AS COUNT_IF(atm_cash.cash_status = 'Cash Out') WITH SYNONYMS=('empty ATMs'),
  atm_cash.avg_cash_fill_pct AS AVG(atm_cash.cash_fill_pct),
  cash_plan.total_recommended_order AS SUM(cash_plan.recommended_order_try) WITH SYNONYMS=('cash to order','replenishment amount'),
  atm_forecast.total_forecast_cash AS SUM(atm_forecast.forecast_cash_try) WITH SYNONYMS=('forecast withdrawals','predicted cash demand'),
  product_forecast.total_forecast_transactions AS SUM(product_forecast.forecast_transactions),
  live_txn.live_txn_count AS COUNT(live_txn.txn_id), live_txn.live_amount AS SUM(live_txn.amount_try),
  live_txn.flagged_count AS COUNT_IF(live_txn.is_flagged) WITH SYNONYMS=('fraud alerts','suspected fraud')
)
COMMENT='Snow Bank retail banking analytics: branch & product activity, ATM cash, forecasts, cash replenishment, live fraud';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.BANKING.BANKING_SV DIMENSIONS branches.region METRICS banking.total_revenue, banking.total_new_accounts) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.BANKING.BANKING_AGENT
COMMENT='Snow Bank CoWork: branch & product performance, ATM cash, forecasts, cash replenishment and live fraud'
PROFILE='{"display_name":"Snow Bank CoWork","color":"blue"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are CoWork, Snow Bank's retail banking operations copilot for branch managers, cash operations, product managers and the fraud team. Lead with the direct answer and key number, then 2-3 concise business insights and a recommended action. Currency is Turkish lira: format as ₺ with K/M/B suffixes. Use charts for trends and comparisons."
  orchestration: "Use the Banking Analytics tool for all questions about transactions, new accounts, fee income, net interest income, revenue, branches, regions, products, campaigns, policy rate, ATM withdrawals, ATM cash status, cash replenishment, forecasts and live transactions/fraud. Default time range for activity questions is the last 30 days unless specified. For 'which ATMs need cash' use cash plan priority URGENT first."
  sample_questions:
    - question: "Which ATMs will run out of cash first and how much should we load?"
    - question: "How did new loan originations change as the policy rate fell?"
    - question: "Compare ATM withdrawals on Bayram Eve vs a normal day by location type"
    - question: "Top 5 branches by fee income in the last 90 days"
    - question: "How many flagged transactions in the last 24 hours by channel?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: banking_analytics
      description: "Snow Bank daily activity by branch and product (transactions, new accounts, volume, fees, NII), branches, products, calendar/holidays/policy rate, ATM withdrawals, current ATM cash status, 90-day ML forecasts for ATM cash and product demand, forecast-driven cash replenishment plan, and live transactions with fraud flags."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  banking_analytics:
    semantic_view: DEMO.BANKING.BANKING_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.BANKING.BANKING_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"Which ATMs will run out of cash first and how much should we load?"}]}]}') AS resp;
