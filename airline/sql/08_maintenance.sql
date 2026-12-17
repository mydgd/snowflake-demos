-- Falcon Airways demo — 08: fleet maintenance (tails, engines, engine modules, 30-day engine trends, work orders)
-- All values are synthetic and deterministic (HASH-based), so re-running gives the same fleet.
-- r(x) below = ABS(HASH(...)) % 10000 / 10000 → a repeatable uniform number in [0,1).

-- Individual aircraft, one row per tail, counts taken from FLEET
CREATE OR REPLACE TABLE DEMO.AIRLINE.AIRCRAFT_TAILS AS
WITH p AS (SELECT * FROM VALUES ('A380','EU',4,2008),('B77W','EP',2,2010),('B789','BN',2,2019),('A359','FA',2,2021),('B38M','MX',2,2022)
           AS t(aircraft_type,prefix,engines,first_year)),
s AS (SELECT SEQ4()+1 i FROM TABLE(GENERATOR(ROWCOUNT=>60))),
b AS (SELECT f.aircraft_type, p.prefix, p.engines, p.first_year, s.i,
             'A6-'||p.prefix||CHR(64+CEIL(s.i/26))||CHR(65+MOD(s.i-1,26)) AS tail_id,
             ABS(HASH(f.aircraft_type, s.i, 'age')) % 10000 / 10000 AS r_age,
             ABS(HASH(f.aircraft_type, s.i, 'st')) % 10000 / 10000 AS r_st
      FROM DEMO.AIRLINE.FLEET f JOIN p ON p.aircraft_type=f.aircraft_type JOIN s ON s.i<=f.fleet_count)
SELECT tail_id, aircraft_type, engines,
  LEAST(2026, first_year + FLOOR(r_age*(2026-first_year+1)))::INT AS delivery_year,
  ROUND((2026.9 - LEAST(2026, first_year + FLOOR(r_age*(2026-first_year+1)))) * IFF(aircraft_type='B38M',3100,4300) * (0.85+r_st*0.3))::INT AS flight_hours,
  ROUND((2026.9 - LEAST(2026, first_year + FLOOR(r_age*(2026-first_year+1)))) * IFF(aircraft_type='B38M',1500,IFF(aircraft_type='A380',520,650)) * (0.85+r_st*0.3))::INT AS flight_cycles,
  CASE WHEN r_st < 0.04 THEN 'AOG' WHEN r_st < 0.12 THEN 'In check' ELSE 'In service' END AS mx_status,
  CASE WHEN MOD(i,3)=0 THEN 'Hangar 1' WHEN MOD(i,3)=1 THEN 'Hangar 2' ELSE 'Hangar 3' END AS home_hangar,
  IFF(MOD(i,4)=0,'C-check','A-check') AS next_check,
  DATEADD(day, 2 + FLOOR(r_age*58), CURRENT_DATE()) AS next_check_due
FROM b;

-- Engines, one row per installed engine
CREATE OR REPLACE TABLE DEMO.AIRLINE.ENGINES AS
WITH m AS (SELECT * FROM VALUES ('A380','EA GP7270'),('B77W','GE90-115B'),('B789','GEnx-1B'),('A359','Rolls-Royce Trent XWB-84'),('B38M','CFM LEAP-1B')
           AS t(aircraft_type,engine_model)),
e AS (SELECT t.*, m.engine_model, s.pos FROM DEMO.AIRLINE.AIRCRAFT_TAILS t JOIN m ON m.aircraft_type=t.aircraft_type
      JOIN (SELECT SEQ4()+1 pos FROM TABLE(GENERATOR(ROWCOUNT=>4))) s ON s.pos<=t.engines)
SELECT tail_id, pos AS engine_pos, engine_model,
  'ESN-'||LPAD(ABS(HASH(tail_id,pos)) % 900000 + 100000, 6, '0') AS esn,
  ROUND(flight_cycles * (0.15 + (ABS(HASH(tail_id,pos,'csv')) % 10000 / 10000)*0.6))::INT AS cycles_since_shop_visit,
  ROUND(0.08 + (ABS(HASH(tail_id,pos,'oil')) % 10000 / 10000)*0.22, 2) AS oil_qt_per_hr
FROM e;

-- Engine modules (front → back). health_pct drives the colour in the 3D engine.
CREATE OR REPLACE TABLE DEMO.AIRLINE.ENGINE_MODULES AS
WITH md AS (SELECT * FROM VALUES
  (1,'FAN','Fan & spinner',1.0,25000),(2,'LPC','Low-pressure compressor',0.8,25000),(3,'HPC','High-pressure compressor',1.1,20000),
  (4,'COMB','Combustor',1.5,15000),(5,'HPT','High-pressure turbine',1.8,12000),(6,'LPT','Low-pressure turbine',1.2,20000),
  (7,'BRG','Main bearings',0.9,25000),(8,'GBX','Accessory gearbox',0.7,30000),(9,'NAC','Nacelle & thrust reverser',0.6,30000),(10,'EXH','Exhaust nozzle & plug',0.5,30000)
  AS t(module_order,module_code,module_name,wear,life_cycles)),
x AS (SELECT e.tail_id, e.engine_pos, e.cycles_since_shop_visit, md.*,
        ABS(HASH(e.tail_id,e.engine_pos,md.module_code,'h')) % 10000 / 10000 AS r1,
        ABS(HASH(e.tail_id,e.engine_pos,md.module_code,'d')) % 10000 / 10000 AS r2
      FROM DEMO.AIRLINE.ENGINES e CROSS JOIN md),
h AS (SELECT x.*, ROUND(LEAST(99.5, 99 - r1*7*wear
        - IFF(r2 < 0.012*wear, 42, IFF(r2 < 0.06*wear, 24, 0))
        -- guaranteed story for the demo: A6-EPAA engine 2 has a hot-section problem
        - IFF(tail_id='A6-EPAA' AND engine_pos=2 AND module_code='HPT', 48, 0)
        - IFF(tail_id='A6-EPAA' AND engine_pos=2 AND module_code='COMB', 22, 0)), 1) AS health_pct
      FROM x)
SELECT tail_id, engine_pos, module_order, module_code, module_name, health_pct,
  CASE WHEN health_pct < 60 THEN 'Critical' WHEN health_pct < 80 THEN 'Monitor' ELSE 'Healthy' END AS status,
  LEAST(cycles_since_shop_visit, life_cycles) AS cycles_since_overhaul,
  GREATEST(40, ROUND((health_pct-45)/55 * life_cycles * (0.5 + r1*0.3)))::INT AS rul_cycles,
  CASE module_code
    WHEN 'HPT'  THEN IFF(health_pct<60,'Blade tip erosion and coating loss seen on borescope', IFF(health_pct<80,'EGT margin trending down','No findings'))
    WHEN 'COMB' THEN IFF(health_pct<80,'Liner hot spot / nozzle coking suspected','No findings')
    WHEN 'FAN'  THEN IFF(health_pct<80,'Leading-edge erosion, blend repair due','No findings')
    WHEN 'BRG'  THEN IFF(health_pct<80,'Chip detector event, vibration rising','No findings')
    WHEN 'HPC'  THEN IFF(health_pct<80,'Fouling — water wash recommended','No findings')
    ELSE IFF(health_pct<80,'Wear above trend, inspect at next check','No findings') END AS finding
FROM h;

-- 30 days of engine trend monitoring (EGT margin, N1 vibration) per engine
CREATE OR REPLACE TABLE DEMO.AIRLINE.ENGINE_TRENDS AS
WITH d AS (SELECT DATEADD(day, -SEQ4(), CURRENT_DATE()) AS date_day, SEQ4() AS ago FROM TABLE(GENERATOR(ROWCOUNT=>30))),
hot AS (SELECT tail_id, engine_pos, MIN(IFF(module_code IN ('HPT','COMB','HPC'), health_pct, NULL)) hot_h, MIN(IFF(module_code IN ('BRG','FAN'), health_pct, NULL)) rot_h
        FROM DEMO.AIRLINE.ENGINE_MODULES GROUP BY 1,2)
SELECT h.tail_id, h.engine_pos, d.date_day,
  ROUND(h.hot_h*0.55 - 12 + d.ago*(100-h.hot_h)*0.012 + ((ABS(HASH(h.tail_id,h.engine_pos,d.date_day,'egt')) % 1000)/1000 - 0.5)*3, 1) AS egt_margin_c,
  ROUND(0.25 + (100-h.rot_h)*0.03 - d.ago*(100-h.rot_h)*0.0006 + ((ABS(HASH(h.tail_id,h.engine_pos,d.date_day,'vib')) % 1000)/1000)*0.12, 2) AS vibration_ips
FROM hot h CROSS JOIN d;

-- Maintenance work orders: planned checks, borescopes on degraded modules, defects, AD/SB, MEL deferrals
CREATE OR REPLACE TABLE DEMO.AIRLINE.MX_WORK_ORDERS (
  wo_id STRING, tail_id STRING, engine_pos INT, module_code STRING, wo_type STRING, priority STRING, status STRING,
  description STRING, hangar STRING, est_hours NUMBER(6,1), opened_at TIMESTAMP_NTZ, due_date DATE, closed_at TIMESTAMP_NTZ,
  source STRING DEFAULT 'MRO planning');

INSERT INTO DEMO.AIRLINE.MX_WORK_ORDERS (wo_id, tail_id, engine_pos, module_code, wo_type, priority, status, description, hangar, est_hours, opened_at, due_date)
-- one engine work order per non-healthy module
SELECT 'WO-'||LPAD(ROW_NUMBER() OVER (ORDER BY m.health_pct, m.tail_id, m.engine_pos, m.module_order) + 24000, 6, '0'),
  m.tail_id, m.engine_pos, m.module_code,
  IFF(m.status='Critical','Engine borescope','Condition monitoring'),
  IFF(m.status='Critical', IFF(t.mx_status='AOG','AOG','High'), 'Medium'),
  IFF(m.status='Critical' AND t.mx_status IN ('AOG','In check'),'In progress','Open'),
  m.module_name||' (ENG '||m.engine_pos||'): '||m.finding, t.home_hangar,
  IFF(m.status='Critical', 18, 6),
  DATEADD(hour, -(ABS(HASH(m.tail_id,m.engine_pos,m.module_code,'o')) % 240), CURRENT_TIMESTAMP())::TIMESTAMP_NTZ,
  DATEADD(day, IFF(m.status='Critical', (ABS(HASH(m.tail_id,m.module_code)) % 6) - 2, 5 + ABS(HASH(m.tail_id,m.module_code)) % 20), CURRENT_DATE())
FROM DEMO.AIRLINE.ENGINE_MODULES m JOIN DEMO.AIRLINE.AIRCRAFT_TAILS t ON t.tail_id=m.tail_id
WHERE m.status <> 'Healthy'
UNION ALL
-- airframe / scheduled work
SELECT 'WO-'||LPAD(ROW_NUMBER() OVER (ORDER BY t.tail_id, k.k) + 30000, 6, '0'), t.tail_id, NULL, NULL,
  k.wo_type, k.priority,
  CASE WHEN t.mx_status='In check' AND k.wo_type IN ('A-check','C-check') THEN 'In progress' WHEN ABS(HASH(t.tail_id,k.k,'s')) % 10 < 2 THEN 'Deferred' ELSE 'Open' END,
  k.descr, t.home_hangar, k.est_hours,
  DATEADD(hour, -(ABS(HASH(t.tail_id,k.k,'o')) % 480), CURRENT_TIMESTAMP())::TIMESTAMP_NTZ,
  IFF(k.wo_type IN ('A-check','C-check'), t.next_check_due, DATEADD(day, (ABS(HASH(t.tail_id,k.k,'d')) % 30) - 4, CURRENT_DATE()))
FROM DEMO.AIRLINE.AIRCRAFT_TAILS t
JOIN (SELECT * FROM VALUES
  (1,'A-check','Medium','Scheduled A-check',60),
  (2,'Defect','Medium','Cabin: IFE seat units inoperative (MEL 44-11)',3),
  (3,'AD/SB','High','Airworthiness directive: wing slat track inspection',12),
  (4,'MEL deferral','Low','APU bleed valve deferred under MEL 36-11',4),
  (5,'Defect','High','Landing gear: brake wear pin at limit',5)
  AS v(k,wo_type,priority,descr,est_hours)) k
  ON ABS(HASH(t.tail_id,k.k)) % 10 < IFF(k.k=1, 10, 3) AND (k.k<>1 OR t.next_check='A-check')
UNION ALL
SELECT 'WO-'||LPAD(ROW_NUMBER() OVER (ORDER BY tail_id) + 36000, 6, '0'), tail_id, NULL, NULL, 'C-check', 'High',
  IFF(mx_status='In check','In progress','Open'), 'Scheduled C-check (heavy maintenance)', 'Hangar 1', 1800,
  DATEADD(day,-3,CURRENT_TIMESTAMP())::TIMESTAMP_NTZ, next_check_due
FROM DEMO.AIRLINE.AIRCRAFT_TAILS WHERE next_check='C-check';

-- Some history: closed work orders over the past 90 days
INSERT INTO DEMO.AIRLINE.MX_WORK_ORDERS (wo_id, tail_id, wo_type, priority, status, description, hangar, est_hours, opened_at, due_date, closed_at)
SELECT 'WO-'||LPAD(SEQ4() + 10000, 6, '0'), t.tail_id, 'Defect', 'Medium', 'Closed', 'Routine defect rectified', t.home_hangar, 4,
  DATEADD(day, -(ABS(HASH(t.tail_id,s.i)) % 90), CURRENT_TIMESTAMP())::TIMESTAMP_NTZ,
  DATEADD(day, -(ABS(HASH(t.tail_id,s.i)) % 90) + 3, CURRENT_DATE()),
  DATEADD(day, -(ABS(HASH(t.tail_id,s.i)) % 90) + 1, CURRENT_TIMESTAMP())::TIMESTAMP_NTZ
FROM DEMO.AIRLINE.AIRCRAFT_TAILS t JOIN (SELECT SEQ4()+1 i FROM TABLE(GENERATOR(ROWCOUNT=>4))) s ON TRUE;

-- One row per tail: worst engine module, open/overdue work and an overall health score
CREATE OR REPLACE VIEW DEMO.AIRLINE.V_FLEET_HEALTH AS
WITH m AS (SELECT tail_id, MIN(health_pct) worst_module_pct, ROUND(AVG(health_pct),1) avg_module_pct,
             COUNT_IF(status='Critical') critical_modules, COUNT_IF(status='Monitor') monitor_modules, MIN(rul_cycles) min_rul_cycles
           FROM DEMO.AIRLINE.ENGINE_MODULES GROUP BY 1),
w AS (SELECT tail_id, COUNT_IF(status<>'Closed') open_wos, COUNT_IF(status<>'Closed' AND due_date < CURRENT_DATE()) overdue_wos,
             COUNT_IF(status<>'Closed' AND priority='AOG') aog_wos
      FROM DEMO.AIRLINE.MX_WORK_ORDERS GROUP BY 1)
SELECT t.tail_id, t.aircraft_type, f.aircraft_name, t.engines, t.delivery_year, t.flight_hours, t.flight_cycles,
  IFF(COALESCE(w.aog_wos,0)>0, 'AOG', t.mx_status) AS mx_status, t.home_hangar, t.next_check, t.next_check_due,
  m.worst_module_pct, m.avg_module_pct, m.critical_modules, m.monitor_modules, m.min_rul_cycles,
  COALESCE(w.open_wos,0) open_wos, COALESCE(w.overdue_wos,0) overdue_wos,
  ROUND(GREATEST(0, m.avg_module_pct - m.critical_modules*8 - m.monitor_modules*2 - COALESCE(w.overdue_wos,0)*3), 1) AS health_score
FROM DEMO.AIRLINE.AIRCRAFT_TAILS t JOIN DEMO.AIRLINE.FLEET f ON f.aircraft_type=t.aircraft_type
JOIN m ON m.tail_id=t.tail_id LEFT JOIN w ON w.tail_id=t.tail_id;

SELECT mx_status, COUNT(*) tails, SUM(critical_modules) critical_modules, SUM(open_wos) open_wos, SUM(overdue_wos) overdue_wos
FROM DEMO.AIRLINE.V_FLEET_HEALTH GROUP BY 1 ORDER BY 1;
