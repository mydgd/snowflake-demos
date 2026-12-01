-- Snow Health hospital-network demo — 02: daily activity fact (hospital x department x day, 2024-01-01 .. yesterday)
-- Admissions = base x hospital size x trend x weekday (elective dip at weekends) x flu season x holidays x heat x campaign uplift x noise.
-- Occupied beds use a length-of-stay convolution approximation (admissions x avg LOS, smoothed).

CREATE OR REPLACE TABLE DEMO.HEALTHCARE.DAILY_ACTIVITY AS
WITH base AS (
 SELECT h.hospital_id, h.size_factor, d.dept_id, d.dept_name, d.base_admissions, d.avg_los_days, d.revenue_per_case_try, d.margin,
  d.is_elective, d.flu_sensitivity, hd.bed_capacity, (0.85 + MOD(h.hospital_id*5+d.dept_id*3,7)/20) AS mix
 FROM DEMO.HEALTHCARE.HOSPITALS h CROSS JOIN DEMO.HEALTHCARE.DEPARTMENTS d
 JOIN DEMO.HEALTHCARE.HOSPITAL_DEPARTMENTS hd ON hd.hospital_id=h.hospital_id AND hd.dept_id=d.dept_id),
d AS (
 SELECT b.*, c.date_day, c.dow, c.holiday, c.flu_index, c.avg_temp_c, cp.uplift_pct,
  b.base_admissions * b.size_factor * b.mix
  * (1 + 0.08*DATEDIFF(day,'2024-01-01',c.date_day)/365)
  * CASE WHEN b.is_elective THEN IFF(c.dow>=6,0.35,1.12) WHEN b.dept_id=1 THEN IFF(c.dow=1,1.15,IFF(c.dow>=6,1.08,0.97)) ELSE IFF(c.dow>=6,0.85,1.04) END
  * (1 + (b.flu_sensitivity-1)*c.flu_index*0.9)
  * CASE WHEN c.holiday IS NULL THEN 1 WHEN b.is_elective THEN 0.3 WHEN b.dept_id=1 THEN 1.25 ELSE 0.8 END
  * IFF(b.dept_id IN (1,12,5) AND c.avg_temp_c>28, 1+(c.avg_temp_c-28)/20, 1)
  * IFF(cp.uplift_pct IS NOT NULL, 1+cp.uplift_pct, 1) AS lam
 FROM base b
 JOIN DEMO.HEALTHCARE.CALENDAR c ON c.date_day BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())
 LEFT JOIN DEMO.HEALTHCARE.CAMPAIGNS cp ON cp.dept_name=b.dept_name AND c.date_day BETWEEN cp.start_date AND cp.end_date),
a AS (
 SELECT d.*, GREATEST(0, ROUND(lam*(0.75+UNIFORM(0,50,RANDOM())/100))) AS admissions FROM d)
SELECT date_day, hospital_id, dept_id, admissions,
 IFF(dept_id=1, admissions, ROUND(admissions*0.35)) AS ed_arrivals_attributed,
 ROUND(AVG(admissions) OVER (PARTITION BY hospital_id, dept_id ORDER BY date_day ROWS BETWEEN 6 PRECEDING AND CURRENT ROW)*(0.95+UNIFORM(0,10,RANDOM())/100)) AS discharges,
 LEAST(ROUND(bed_capacity*1.12), ROUND(AVG(admissions) OVER (PARTITION BY hospital_id, dept_id ORDER BY date_day ROWS BETWEEN 13 PRECEDING AND CURRENT ROW)*avg_los_days*IFF(dept_id=1,0.6,1))) AS occupied_beds,
 bed_capacity,
 ROUND(admissions*revenue_per_case_try*(0.9+UNIFORM(0,20,RANDOM())/100),2) AS revenue_try,
 ROUND(admissions*revenue_per_case_try*(1-margin),2) AS cost_try,
 ROUND(IFF(dept_id=1, 45 + 140*GREATEST(0, LEAST(1.2, admissions/NULLIF(base_admissions*size_factor*mix,0)) - 0.8) + UNIFORM(0,25,RANDOM()), NULL)) AS ed_avg_wait_min,
 uplift_pct IS NOT NULL AS in_campaign
FROM a;

SELECT COUNT(*), SUM(admissions), SUM(revenue_try), MIN(date_day), MAX(date_day),
 ROUND(AVG(occupied_beds/NULLIF(bed_capacity,0)),3) avg_occ FROM DEMO.HEALTHCARE.DAILY_ACTIVITY;
