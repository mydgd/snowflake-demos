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
