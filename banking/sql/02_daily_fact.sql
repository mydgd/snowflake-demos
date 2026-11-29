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
