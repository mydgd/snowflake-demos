-- Falcon Airways demo — 03: today's schedule, gates, crew, terminal traffic, DXB digital-twin layout, live + action tables

-- DXB twin layout. Coordinates are in the "airport frame" (1000 x 360): runways run horizontally and the app rotates
-- the whole group by +30 deg so they appear at the real 120/300 deg orientation (12L/30R north, 12R/30L south).
-- NW -> SE order matches the real airport: Concourse D / Terminal 1, Concourse C, Terminal 3 + Concourse B, Concourse A.
CREATE OR REPLACE TABLE DEMO.AIRLINE.TERMINAL_ZONES AS
SELECT * FROM VALUES
 ('RW1','Runway 12L/30R','runway','AIRSIDE',40,20,920,22,0),
 ('RW2','Runway 12R/30L','runway','AIRSIDE',40,318,920,22,0),
 ('CD','Concourse D','concourse','T1',60,110,170,46,1800),
 ('T1','Terminal 1 Check-in','checkin','T1',70,190,150,48,2200),
 ('S1','T1 Security','security','T1',230,190,46,48,600),
 ('CC','Concourse C','concourse','T3',270,100,250,46,3200),
 ('T3','Terminal 3 Check-in','checkin','T3',380,190,150,48,3500),
 ('S3','T3 Security','security','T3',540,190,50,48,900),
 ('IM','Immigration T3','immigration','T3',600,190,60,48,800),
 ('BH','Baggage Hall','baggage','T3',380,246,210,30,0),
 ('RC','Arrivals Reclaim','reclaim','T3',600,246,60,30,1200),
 ('CB','Concourse B','concourse','T3',560,100,330,46,4200),
 ('TR','APM Train A-B','train','T3',780,160,30,90,300),
 ('CA','Concourse A (A380 pier)','concourse','T3',690,252,260,46,3800),
 ('RS','Remote Stands','apron','AIRSIDE',60,262,280,36,0)
AS t(zone_id,zone_name,zone_type,terminal,x,y,w,h,capacity);

-- Gates (contact) along each concourse
CREATE OR REPLACE TABLE DEMO.AIRLINE.GATES AS
WITH c AS (SELECT * FROM VALUES ('A','CA',16,'A380'),('B','CB',20,'B77W'),('C','CC',16,'B77W'),('D','CD',10,'B789') AS t(concourse,zone_id,n,max_type)),
g AS (SELECT c.*, s.i FROM c JOIN (SELECT SEQ4()+1 i FROM TABLE(GENERATOR(ROWCOUNT=>20))) s ON s.i<=c.n)
SELECT g.concourse||g.i AS gate_id, g.concourse, g.zone_id,
 -- even gates on the airside edge (top), odd on the landside edge (bottom) of the concourse
 ROUND(z.x + 8 + (FLOOR((g.i-1)/2)) * (z.w-16)/GREATEST(1,CEIL(g.n/2)-1)) AS gx,
 IFF(MOD(g.i,2)=0, z.y-6, z.y+z.h+6) AS gy,
 IFF(g.concourse='A' OR MOD(g.i,4)=0,'A380','B77W') AS max_aircraft
FROM g JOIN DEMO.AIRLINE.TERMINAL_ZONES z ON z.zone_id=g.zone_id;

-- Today's schedule: every route's departures (and the matching inbound) with gates, times and booked pax
CREATE OR REPLACE TABLE DEMO.AIRLINE.FLIGHT_SCHEDULE AS
WITH f AS (
 SELECT r.*, s.n AS leg_no,
  -- DXB banks: late night, morning, afternoon, evening
  DATEADD(minute, ARRAY_CONSTRUCT(150,520,870,1290)[MOD(r.route_id+s.n,4)]::INT + MOD(r.route_id*37,55) - 20, CURRENT_DATE()::TIMESTAMP_NTZ) AS sched_dep
 FROM DEMO.AIRLINE.ROUTES r JOIN (SELECT SEQ4()+1 n FROM TABLE(GENERATOR(ROWCOUNT=>4))) s ON s.n<=r.daily_freq),
d AS (
 SELECT 'FW'||LPAD((route_id*10+leg_no)*2+1,4,'0') AS flight_no, 'DEP' AS direction, route_id, route_code, dest_iata, aircraft_type, sched_dep AS sched_ts, block_hours
 FROM f
 UNION ALL
 SELECT 'FW'||LPAD((route_id*10+leg_no)*2+2,4,'0'), 'ARR', route_id, dest_iata||'-DXB', dest_iata, aircraft_type,
  DATEADD(minute, -ROUND(75 + MOD(route_id*13,40)), sched_dep), block_hours FROM f),
gt AS (SELECT gate_id, concourse, max_aircraft, ROW_NUMBER() OVER (PARTITION BY IFF(max_aircraft='A380','A','N') ORDER BY concourse, gate_id) rn,
       COUNT(*) OVER (PARTITION BY IFF(max_aircraft='A380','A','N')) cnt FROM DEMO.AIRLINE.GATES)
SELECT d.flight_no, d.direction, d.route_id, d.route_code, d.dest_iata, d.aircraft_type, d.sched_ts, d.block_hours,
 g.gate_id,
 IFF(UNIFORM(1,100,RANDOM())<=18, UNIFORM(15,95,RANDOM()), UNIFORM(-5,10,RANDOM())) AS delay_min,
 ROUND((f.seats_f+f.seats_j+f.seats_y) * (0.72+UNIFORM(0,26,RANDOM())/100)) AS pax_booked,
 f.seats_f+f.seats_j+f.seats_y AS seats,
 ROUND((f.seats_f+f.seats_j+f.seats_y) * (0.72+UNIFORM(0,26,RANDOM())/100) * 1.25) AS bags
FROM (SELECT d.*, ROW_NUMBER() OVER (PARTITION BY IFF(aircraft_type='A380','A','N') ORDER BY sched_ts) k FROM d) d
JOIN DEMO.AIRLINE.FLEET f USING(aircraft_type)
-- round-robin gates in time order; every 19th flight deliberately reuses the previous gate (conflict to resolve)
JOIN gt g ON g.rn = MOD(d.k - IFF(MOD(d.k,19)=0,1,0), g.cnt)+1 AND IFF(d.aircraft_type='A380','A','N') = IFF(g.max_aircraft='A380','A','N');

-- Crew availability by rank, last 60 days and next 14 days
CREATE OR REPLACE TABLE DEMO.AIRLINE.CREW_ROSTER AS
WITH r AS (SELECT * FROM VALUES ('Captain',2,520),('First Officer',2,540),('Cabin Crew',16,4300) AS t(crew_rank,per_flight,pool))
SELECT k.date_day, r.crew_rank,
 ROUND((SELECT SUM(daily_freq*2) FROM DEMO.AIRLINE.ROUTES) * r.per_flight * 1.08) AS required,
 ROUND(r.pool*0.60*(0.92+UNIFORM(0,16,RANDOM())/100) * IFF(k.mon IN (7,8),0.94,1) * IFF(k.event_name IN ('Eid al-Fitr','Eid al-Adha','Winter Holidays'),0.95,1)) AS available,
 ROUND(r.pool*0.04*(0.8+UNIFORM(0,40,RANDOM())/100)) AS standby,
 ROUND(r.pool*0.025*(0.6+UNIFORM(0,80,RANDOM())/100)) AS sick
FROM DEMO.AIRLINE.CALENDAR k CROSS JOIN r
WHERE k.date_day BETWEEN DATEADD(day,-60,CURRENT_DATE()) AND DATEADD(day,14,CURRENT_DATE());

-- Hourly terminal passengers at DXB for the last 365 days (bank structure)
CREATE OR REPLACE TABLE DEMO.AIRLINE.HOURLY_TERMINAL_PAX AS
SELECT k.date_day, t.terminal, h.hr,
 ROUND(IFF(t.terminal='T3',2600,900)
  * (0.25 + EXP(-POWER(h.hr-3,2)/3)*0.9 + EXP(-POWER(h.hr-9,2)/4)*0.8 + EXP(-POWER(h.hr-15,2)/4)*0.6 + EXP(-POWER(h.hr-22,2)/3)*0.85)
  * IFF(k.event_name IN ('Eid al-Fitr','Eid al-Adha','Winter Holidays','UAE National Day'),1.25,1) * IFF(k.event_name='Ramadan',0.88,1)
  * (0.88+UNIFORM(0,24,RANDOM())/100)) AS pax,
 ROUND(6 + UNIFORM(0,8,RANDOM()) + EXP(-POWER(h.hr-3,2)/3)*10 + EXP(-POWER(h.hr-22,2)/3)*8,1) AS avg_security_wait_min
FROM DEMO.AIRLINE.CALENDAR k CROSS JOIN (SELECT column1 terminal FROM VALUES ('T1'),('T3')) t CROSS JOIN (SELECT SEQ4() hr FROM TABLE(GENERATOR(ROWCOUNT=>24))) h
WHERE k.date_day BETWEEN DATEADD(day,-365,CURRENT_DATE()) AND DATEADD(day,-1,CURRENT_DATE());

-- Live tables fed by SP_STREAM_FALCON_EVENTS while the app is open
CREATE OR REPLACE TABLE DEMO.AIRLINE.LIVE_SCANS (scan_id STRING, event_ts TIMESTAMP_NTZ, flight_no STRING, gate_id STRING, scan_type STRING, cabin_code STRING, pax INT, revenue_usd NUMBER(12,2));
CREATE OR REPLACE TABLE DEMO.AIRLINE.LIVE_ZONE_SENSORS (event_ts TIMESTAMP_NTZ, zone_id STRING, occupancy INT, occupancy_pct FLOAT, queue_min FLOAT, belt_load_pct FLOAT, alert STRING);

-- Ops actions raised from the app (gate reassignment, standby crew call-in, extra frequency)
CREATE TABLE IF NOT EXISTS DEMO.AIRLINE.OPS_ACTIONS (
  action_id STRING DEFAULT UUID_STRING(),
  created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  action_type STRING, flight_no STRING, route_code STRING, from_value STRING, to_value STRING, detail STRING,
  status STRING DEFAULT 'SUBMITTED', source STRING DEFAULT 'Falcon Ops Center');
