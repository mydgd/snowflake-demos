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
