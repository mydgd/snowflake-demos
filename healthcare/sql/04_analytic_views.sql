-- Snow Health hospital-network demo — 04: analytic views used by the app, the agent and the notebook

CREATE OR REPLACE VIEW DEMO.HEALTHCARE.V_ACTIVITY_ENRICHED AS
SELECT a.date_day, a.hospital_id, h.hospital_name, h.city, h.region, h.tier, a.dept_id, d.dept_name, d.service_line, d.is_elective,
 a.admissions, a.discharges, a.occupied_beds, a.bed_capacity, ROUND(DIV0(a.occupied_beds,a.bed_capacity),3) occupancy_rate,
 a.revenue_try, a.cost_try, a.revenue_try-a.cost_try margin_try, a.ed_avg_wait_min, a.in_campaign,
 c.holiday, c.is_weekend, c.flu_index, c.avg_temp_c
FROM DEMO.HEALTHCARE.DAILY_ACTIVITY a JOIN DEMO.HEALTHCARE.HOSPITALS h USING(hospital_id) JOIN DEMO.HEALTHCARE.DEPARTMENTS d USING(dept_id)
JOIN DEMO.HEALTHCARE.CALENDAR c ON c.date_day=a.date_day;

CREATE OR REPLACE VIEW DEMO.HEALTHCARE.V_BED_STATUS AS
SELECT b.hospital_id, h.hospital_name, h.city, h.region, b.dept_id, d.dept_name, d.service_line,
 b.bed_capacity, b.overflow_beds_open, b.occupied_beds, b.bed_capacity+b.overflow_beds_open-b.occupied_beds available_beds,
 ROUND(DIV0(b.occupied_beds, b.bed_capacity+b.overflow_beds_open),3) occupancy_rate,
 b.nurses_on_shift, b.nurses_required, b.nurses_required-b.nurses_on_shift nurse_gap,
 ROUND(DIV0(b.occupied_beds, b.nurses_on_shift),1) patients_per_nurse,
 b.avg_daily_admissions, b.expected_discharges_today,
 CASE WHEN DIV0(b.occupied_beds,b.bed_capacity+b.overflow_beds_open)>=0.95 THEN 'Critical'
      WHEN DIV0(b.occupied_beds,b.bed_capacity+b.overflow_beds_open)>=0.88 THEN 'High'
      WHEN DIV0(b.occupied_beds,b.bed_capacity+b.overflow_beds_open)<0.6 THEN 'Low' ELSE 'Normal' END capacity_status,
 b.last_updated
FROM DEMO.HEALTHCARE.BED_STATE b JOIN DEMO.HEALTHCARE.HOSPITALS h USING(hospital_id) JOIN DEMO.HEALTHCARE.DEPARTMENTS d USING(dept_id);

CREATE OR REPLACE VIEW DEMO.HEALTHCARE.V_SUPPLY_STATUS AS
SELECT i.hospital_id, h.hospital_name, h.region, i.supply_id, s.supply_name, s.supply_category, s.supplier, s.primary_dept, s.lead_time_days,
 i.on_hand_units, i.on_order_units, i.reorder_point, i.safety_stock, i.avg_daily_use,
 ROUND(DIV0(i.on_hand_units, i.avg_daily_use),1) days_of_supply,
 ROUND(i.on_hand_units*s.unit_cost_try,2) inventory_value_try,
 CASE WHEN i.on_hand_units=0 THEN 'Out of Stock' WHEN i.on_hand_units < i.safety_stock THEN 'Critical'
      WHEN i.on_hand_units < i.reorder_point THEN 'Reorder' WHEN DIV0(i.on_hand_units,i.avg_daily_use) > 40 THEN 'Overstock' ELSE 'Healthy' END supply_status,
 ROUND(GREATEST(0, i.reorder_point*2 - i.on_hand_units - i.on_order_units)) suggested_order_qty,
 ROUND(GREATEST(0, i.reorder_point*2 - i.on_hand_units - i.on_order_units)*s.unit_cost_try,2) suggested_order_cost_try,
 i.last_updated
FROM DEMO.HEALTHCARE.SUPPLY_INVENTORY i JOIN DEMO.HEALTHCARE.SUPPLIES s USING(supply_id) JOIN DEMO.HEALTHCARE.HOSPITALS h USING(hospital_id);

SELECT capacity_status, COUNT(*) FROM DEMO.HEALTHCARE.V_BED_STATUS GROUP BY 1;
SELECT supply_status, COUNT(*) FROM DEMO.HEALTHCARE.V_SUPPLY_STATUS GROUP BY 1;
