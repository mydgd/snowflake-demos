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
