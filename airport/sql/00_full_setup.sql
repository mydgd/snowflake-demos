-- =====================================================================
-- Enable Cortex cross-region inference to ALL regions (account-level).
-- Run once per account BEFORE the demo setup. Requires ACCOUNTADMIN.
-- =====================================================================
USE ROLE ACCOUNTADMIN;
ALTER ACCOUNT SET CORTEX_ENABLED_CROSS_REGION = 'ANY_REGION';

-- =====================================================================
-- SnowPort International (SNW) - FULL SETUP (01..06 in one script)
-- Run top-to-bottom in a new account as a role that can create
-- warehouses/databases (SYSADMIN). Generated from 01_setup.sql .. 06_agent.sql.
-- =====================================================================
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE DATABASE IF NOT EXISTS DEMO;



-- >>>>>>>>>>>>>>>>>>>> 01_setup.sql <<<<<<<<<<<<<<<<<<<<
-- =====================================================================
-- SnowPort International (SNW) - 01 Setup: schema + reference data
-- Map canvas: 1600 x 980 (x right, y down). Geometry JSON in the app
-- is generated from GATES / BAGGAGE_ZONES / RUNWAYS coordinates.
-- =====================================================================
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE SCHEMA IF NOT EXISTS DEMO.AIRPORT COMMENT = 'SnowPort International (SNW) airport ops + baggage demo';
USE SCHEMA DEMO.AIRPORT;

CREATE OR REPLACE TABLE AIRLINES (
  AIRLINE_CODE STRING, AIRLINE_NAME STRING, ALLIANCE STRING, HOME_TERMINAL STRING, SHARE FLOAT);
INSERT INTO AIRLINES VALUES
 ('SN','SnowAir','Polar Alliance','T1',0.22),('BA','British Airways','oneworld','T1',0.07),
 ('LH','Lufthansa','Star Alliance','T2',0.07),('AF','Air France','SkyTeam','T2',0.06),
 ('EK','Emirates',NULL,'T2',0.06),('TK','Turkish Airlines','Star Alliance','T2',0.08),
 ('QR','Qatar Airways','oneworld','T1',0.05),('KL','KLM','SkyTeam','T2',0.05),
 ('U2','easyJet',NULL,'T1',0.09),('FR','Ryanair',NULL,'T1',0.09),
 ('UA','United Airlines','Star Alliance','T2',0.04),('DL','Delta Air Lines','SkyTeam','T2',0.04),
 ('IB','Iberia','oneworld','T1',0.04),('PC','Pegasus',NULL,'T1',0.04);

CREATE OR REPLACE TABLE AIRCRAFT_TYPES (
  TYPE_CODE STRING, TYPE_NAME STRING, BODY STRING, SEATS INT, MIN_TURN_MIN INT, WEIGHT_SHARE FLOAT);
INSERT INTO AIRCRAFT_TYPES VALUES
 ('A20N','Airbus A320neo','NARROW',180,40,0.30),('A21N','Airbus A321neo','NARROW',220,45,0.18),
 ('B38M','Boeing 737 MAX 8','NARROW',189,40,0.20),('E195','Embraer E195-E2','NARROW',132,35,0.07),
 ('B789','Boeing 787-9','WIDE',290,75,0.10),('A359','Airbus A350-900','WIDE',315,80,0.08),
 ('B77W','Boeing 777-300ER','WIDE',360,90,0.07);

-- 4 piers x 8 contact gates + 8 remote stands = 40 gates
CREATE OR REPLACE TABLE GATES AS
WITH p AS (
  SELECT * FROM VALUES ('A','T1',360),('B','T1',560),('C','T2',1040),('D','T2',1240) AS v(PIER,TERMINAL,SPINE_X)
), n AS (SELECT SEQ4()+1 AS I FROM TABLE(GENERATOR(ROWCOUNT=>8)))
SELECT p.PIER||n.I AS GATE_ID, p.TERMINAL, p.PIER, 'CONTACT' AS GATE_TYPE,
       IFF(n.I % 2 = 1, p.SPINE_X - 45, p.SPINE_X + 45) AS X,
       270 + FLOOR((n.I-1)/2)*48 AS Y,
       IFF(n.I <= 2, 'WIDE', 'NARROW') AS MAX_BODY,
       TRUE AS HAS_BRIDGE
FROM p CROSS JOIN n
UNION ALL
SELECT 'R'||n.I, IFF(n.I<=4,'T1','T2'), 'REMOTE', 'REMOTE',
       700 + MOD(n.I-1,4)*67, 300 + FLOOR((n.I-1)/4)*90, 'WIDE', FALSE
FROM n;

CREATE OR REPLACE TABLE STANDS AS
SELECT 'S-'||GATE_ID AS STAND_ID, GATE_ID, IFF(MAX_BODY='WIDE','E','C') AS ICAO_CODE,
       HAS_BRIDGE, IFF(GATE_TYPE='REMOTE', 'BUS', 'BRIDGE') AS BOARDING_MODE, X, Y
FROM GATES;

CREATE OR REPLACE TABLE RUNWAYS (
  RUNWAY_ID STRING, DESIGNATOR STRING, LENGTH_M INT, PRIMARY_USE STRING, X1 INT, Y1 INT, X2 INT, Y2 INT);
INSERT INTO RUNWAYS VALUES
 ('RWY1','09L/27R',3800,'ARRIVALS',120,70,1480,70),
 ('RWY2','09R/27L',3400,'DEPARTURES',120,150,1480,150);

CREATE OR REPLACE TABLE BAGGAGE_ZONES (
  ZONE_ID STRING, ZONE_NAME STRING, ZONE_TYPE STRING, TERMINAL STRING, CAPACITY_PER_HR INT, X INT, Y INT);
INSERT INTO BAGGAGE_ZONES VALUES
 ('CHK_T1','Check-in T1','CHECKIN','T1',4200,460,500),('CHK_T2','Check-in T2','CHECKIN','T2',4200,1140,500),
 ('SCR_T1','Hold Screening T1','SCREENING','T1',3600,420,660),('SCR_T2','Hold Screening T2','SCREENING','T2',3600,1180,660),
 ('SORTER','Central Sorter','SORTER',NULL,9000,800,700),
 ('MU_A','Makeup A','MAKEUP','T1',2000,440,780),('MU_B','Makeup B','MAKEUP','T1',2000,620,780),
 ('MU_C','Makeup C','MAKEUP','T2',2000,980,780),('MU_D','Makeup D','MAKEUP','T2',2000,1160,780),
 ('RC1','Reclaim Belt 1','RECLAIM','T1',900,330,900),('RC2','Reclaim Belt 2','RECLAIM','T1',900,430,900),
 ('RC3','Reclaim Belt 3','RECLAIM','T1',900,530,900),('RC4','Reclaim Belt 4','RECLAIM','T1',900,630,900),
 ('RC5','Reclaim Belt 5','RECLAIM','T2',900,970,900),('RC6','Reclaim Belt 6','RECLAIM','T2',900,1070,900),
 ('RC7','Reclaim Belt 7','RECLAIM','T2',900,1170,900),('RC8','Reclaim Belt 8','RECLAIM','T2',900,1270,900);

CREATE OR REPLACE TABLE DELAY_CODES (DELAY_CODE STRING, CATEGORY STRING, DESCRIPTION STRING);
INSERT INTO DELAY_CODES VALUES
 ('RA','Reactionary','Late inbound aircraft'),('WX','Weather','Low visibility / fog / wind'),
 ('AT','ATC','ATC flow restriction'),('GH','Ground Handling','Ramp / pushback / fuelling'),
 ('BG','Baggage','Baggage loading / sorter'),('PX','Passenger','Late boarding / missing pax'),
 ('TE','Technical','Aircraft technical defect'),('SE','Security','Security / screening hold');

-- Replay clock: single row. SIM_TS = "now" inside the demo.
CREATE OR REPLACE TABLE REPLAY_CLOCK (SIM_TS TIMESTAMP_NTZ, SPEED_X INT, LAST_TICK TIMESTAMP_NTZ);

-- Write-back audit log (agent actions)
CREATE OR REPLACE TABLE ACTIONS_LOG (
  ACTION_ID STRING DEFAULT UUID_STRING(), ACTION_TS TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  ACTION_TYPE STRING, TARGET STRING, OLD_VALUE STRING, NEW_VALUE STRING, REASON STRING, ACTOR STRING);


-- >>>>>>>>>>>>>>>>>>>> 02_data.sql <<<<<<<<<<<<<<<<<<<<
-- =====================================================================
-- SnowPort International (SNW) - 02 Synthetic data
-- 7 days history + today. Today's "future" events live in *_PLAN tables
-- and are revealed by the SNW_REPLAY task (03) as the clock advances.
-- Story beats:
--   * Today 06:30-09:30  : fog / Low Visibility Procedures -> WX delays
--   * Today 07:00-08:30  : Security T2 lane closure -> queue spike
--   * Today 09:10        : Reclaim belt RC6 motor fault (ongoing)
--   * D-3   14:00-16:00  : Central sorter jam -> BG delays + mishandled bags
-- =====================================================================
USE ROLE SYSADMIN;
USE WAREHOUSE ADAPTIVE_WH;
USE SCHEMA DEMO.AIRPORT;

-- ---------------------------------------------------------------------
-- Helper: flight status at time T (used by replay task, app, time slider)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION STATUS_AT(DIRECTION STRING, CANCELLED BOOLEAN, SCHED TIMESTAMP_NTZ,
  EST TIMESTAMP_NTZ, BLK TIMESTAMP_NTZ, RWY TIMESTAMP_NTZ, T TIMESTAMP_NTZ)
RETURNS STRING AS
$$
  CASE
    WHEN CANCELLED THEN 'CANCELLED'
    WHEN DIRECTION = 'DEP' THEN
      CASE WHEN T >= DATEADD(minute, 2, RWY) THEN 'DEPARTED'
           WHEN T >= RWY THEN 'TAKEOFF'
           WHEN T >= BLK THEN 'TAXI_OUT'
           WHEN T >= DATEADD(minute, -5, BLK) THEN 'GATE_CLOSED'
           WHEN T >= DATEADD(minute, -40, BLK) THEN 'BOARDING'
           WHEN DATEDIFF(minute, SCHED, EST) >= 15 THEN 'DELAYED'
           ELSE 'SCHEDULED' END
    ELSE
      CASE WHEN T >= DATEADD(minute, 30, BLK) THEN 'ARRIVED'
           WHEN T >= BLK THEN 'ON_BLOCK'
           WHEN T >= RWY THEN 'TAXI_IN'
           WHEN T >= DATEADD(minute, -15, RWY) THEN 'APPROACH'
           WHEN DATEDIFF(minute, SCHED, EST) >= 15 THEN 'DELAYED'
           ELSE 'SCHEDULED' END
  END
$$;

-- ---------------------------------------------------------------------
-- FLIGHTS (~600/day). Schedule attributes are deterministic per SEQ
-- (same daily timetable), delays are random per day.
-- ---------------------------------------------------------------------
CREATE OR REPLACE TEMPORARY TABLE _FSEED AS
SELECT d.D, DATEADD(day, d.D - 7, CURRENT_DATE()) AS FLIGHT_DATE, s.SEQ,
  UNIFORM(0::float, 1::float, HASH(s.SEQ, 'bank')) R_BANK,
  UNIFORM(0::float, 1::float, HASH(s.SEQ, 'min'))  R_MIN,
  UNIFORM(0::float, 1::float, HASH(s.SEQ, 'al'))   R_AL,
  UNIFORM(0::float, 1::float, HASH(s.SEQ, 'ac'))   R_AC,
  UNIFORM(0::float, 1::float, HASH(s.SEQ, 'dst'))  R_DEST,
  UNIFORM(0::float, 1::float, RANDOM()) R_DEL,
  UNIFORM(0::float, 1::float, RANDOM()) R_DEL2,
  UNIFORM(0::float, 1::float, RANDOM()) R_CODE,
  UNIFORM(0::float, 1::float, RANDOM()) R_RWY,
  UNIFORM(0::float, 1::float, RANDOM()) R_LOAD,
  UNIFORM(0::float, 1::float, RANDOM()) R_CANX,
  UNIFORM(0::float, 1::float, RANDOM()) R_EVT,
  UNIFORM(0::float, 1::float, RANDOM()) R_JIT,
  UNIFORM(0::float, 1::float, RANDOM()) R_TAXI
FROM (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1 AS D FROM TABLE(GENERATOR(ROWCOUNT => 8))) d
CROSS JOIN (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1 AS SEQ FROM TABLE(GENERATOR(ROWCOUNT => 600))) s;

CREATE OR REPLACE TABLE FLIGHTS AS
WITH al AS (
  SELECT *, SUM(SHARE) OVER (ORDER BY AIRLINE_CODE) AS CUM_HI, CUM_HI - SHARE AS CUM_LO FROM AIRLINES
), ac AS (
  SELECT *, SUM(WEIGHT_SHARE) OVER (ORDER BY TYPE_CODE) AS CUM_HI, CUM_HI - WEIGHT_SHARE AS CUM_LO FROM AIRCRAFT_TYPES
), g AS (
  SELECT *, ROW_NUMBER() OVER (ORDER BY GATE_ID) - 1 AS GIDX FROM GATES
), base AS (
  SELECT s.*,
    IFF(MOD(s.SEQ, 2) = 0, 'DEP', 'ARR') AS DIRECTION,
    DATEADD(minute,
      FLOOR(CASE WHEN R_BANK < 0.12 THEN 360 + R_MIN * 180
                 WHEN R_BANK < 0.24 THEN 1020 + R_MIN * 210
                 ELSE 300 + R_MIN * 1110 END / 5) * 5,
      s.FLIGHT_DATE::TIMESTAMP_NTZ) AS SCHED_TS
  FROM _FSEED s
), d1 AS (
  SELECT b.*, al.AIRLINE_CODE, ac.TYPE_CODE, ac.BODY, ac.SEATS,
    -- base delay distribution
    CASE WHEN R_DEL < 0.62 THEN -5 + R_DEL2 * 10
         WHEN R_DEL < 0.80 THEN 5 + R_DEL2 * 9
         ELSE 15 + POW(R_DEL2, 2) * 105 END AS BASE_DELAY,
    (b.D = 7 AND HOUR(b.SCHED_TS) * 60 + MINUTE(b.SCHED_TS) BETWEEN 390 AND 570 AND R_EVT < 0.65) AS FOG_HIT,
    (b.D = 4 AND b.DIRECTION = 'DEP' AND HOUR(b.SCHED_TS) BETWEEN 14 AND 15 AND R_EVT < 0.55) AS SORTER_HIT
  FROM base b
  JOIN al ON b.R_AL >= al.CUM_LO AND b.R_AL < al.CUM_HI
  JOIN ac ON b.R_AC >= ac.CUM_LO AND b.R_AC < ac.CUM_HI
), d2 AS (
  SELECT d1.*,
    ROUND(CASE WHEN FOG_HIT THEN GREATEST(BASE_DELAY, 20 + R_DEL2 * 55)
               WHEN SORTER_HIT THEN GREATEST(BASE_DELAY, 15 + R_DEL2 * 40)
               ELSE BASE_DELAY END) AS EST_DELAY,
    ROW_NUMBER() OVER (PARTITION BY D ORDER BY SCHED_TS, SEQ) AS RN
  FROM d1
)
SELECT
  'SNW' || TO_CHAR(d2.FLIGHT_DATE, 'YYYYMMDD') || LPAD(d2.SEQ, 4, '0') AS FLIGHT_ID,
  d2.FLIGHT_DATE,
  d2.AIRLINE_CODE || (100 + MOD(d2.SEQ * 37, 900)) AS FLIGHT_NO,
  d2.AIRLINE_CODE, d2.DIRECTION,
  IFF(d2.DIRECTION = 'ARR', dst.VALUE::STRING, 'SNW') AS ORIGIN,
  IFF(d2.DIRECTION = 'DEP', dst.VALUE::STRING, 'SNW') AS DESTINATION,
  dst.VALUE::STRING AS OTHER_AIRPORT,
  d2.TYPE_CODE AS AIRCRAFT_TYPE, d2.BODY,
  ROUND(d2.SEATS * (0.68 + d2.R_LOAD * 0.27)) AS PAX_COUNT,
  g.GATE_ID, g.TERMINAL, g.PIER,
  IFF((d2.DIRECTION = 'DEP') = (d2.R_RWY > 0.1), 'RWY2', 'RWY1') AS RUNWAY_ID,
  d2.SCHED_TS,
  IFF(d2.R_CANX < 0.012, NULL, DATEADD(minute, d2.EST_DELAY, d2.SCHED_TS)) AS EST_TS,
  -- truth (hidden for today until replay reveals it)
  IFF(d2.R_CANX < 0.012, NULL, DATEADD(minute, d2.EST_DELAY + ROUND(d2.R_JIT * 4 - 2), d2.SCHED_TS)) AS PLAN_BLOCK_TS,
  IFF(d2.R_CANX < 0.012, NULL,
      DATEADD(minute, d2.EST_DELAY + ROUND(d2.R_JIT * 4 - 2) + IFF(d2.DIRECTION = 'DEP', 1, -1) * (7 + ROUND(d2.R_TAXI * 7)), d2.SCHED_TS)) AS PLAN_RUNWAY_TS,
  d2.R_CANX < 0.012 AS IS_CANCELLED,
  IFF(d2.R_CANX < 0.012, NULL, d2.EST_DELAY + ROUND(d2.R_JIT * 4 - 2)) AS PLAN_DELAY_MIN,
  CASE WHEN d2.R_CANX < 0.012 OR d2.EST_DELAY < 15 THEN NULL
       WHEN d2.FOG_HIT THEN 'WX'
       WHEN d2.SORTER_HIT THEN 'BG'
       WHEN d2.R_CODE < 0.35 THEN 'RA' WHEN d2.R_CODE < 0.50 THEN 'AT' WHEN d2.R_CODE < 0.65 THEN 'GH'
       WHEN d2.R_CODE < 0.75 THEN 'PX' WHEN d2.R_CODE < 0.83 THEN 'TE' WHEN d2.R_CODE < 0.90 THEN 'BG'
       WHEN d2.R_CODE < 0.95 THEN 'WX' ELSE 'SE' END AS DELAY_CODE,
  -- public (revealed) columns
  CAST(NULL AS TIMESTAMP_NTZ) AS ACTUAL_BLOCK_TS,
  CAST(NULL AS TIMESTAMP_NTZ) AS ACTUAL_RUNWAY_TS,
  CAST(NULL AS INT) AS DELAY_MIN,
  CAST(NULL AS STRING) AS STATUS
FROM d2
JOIN g ON g.GIDX = MOD(d2.RN, 40)
JOIN (SELECT INDEX AS IDX, VALUE FROM TABLE(FLATTEN(INPUT => ARRAY_CONSTRUCT(
    'LHR','CDG','FRA','AMS','IST','DXB','DOH','MAD','FCO','MUC','ZRH','VIE','JFK','ORD','ATL',
    'BCN','LIS','CPH','OSL','ARN','ATH','SAW','AYT','DUB','BRU','MXP','WAW','PRG','BUD','TLV')))) dst
  ON dst.IDX = FLOOR(d2.R_DEST * 30);

-- Reveal history (everything before today)
UPDATE FLIGHTS SET ACTUAL_BLOCK_TS = PLAN_BLOCK_TS, ACTUAL_RUNWAY_TS = PLAN_RUNWAY_TS, DELAY_MIN = PLAN_DELAY_MIN,
  STATUS = IFF(IS_CANCELLED, 'CANCELLED', IFF(DIRECTION = 'DEP', 'DEPARTED', 'ARRIVED'))
WHERE FLIGHT_DATE < CURRENT_DATE();

-- ---------------------------------------------------------------------
-- TURNAROUND_EVENTS + GATE_ASSIGNMENTS (truth; consumers filter by clock)
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE TURNAROUND_EVENTS AS
SELECT FLIGHT_ID, EVENT_TYPE, EVENT_TS, SEQ_NO FROM (
  SELECT FLIGHT_ID, 'ON_BLOCK' EVENT_TYPE, DATEADD(minute, -70, PLAN_BLOCK_TS) EVENT_TS, 1 SEQ_NO FROM FLIGHTS WHERE DIRECTION='DEP' AND NOT IS_CANCELLED
  UNION ALL SELECT FLIGHT_ID, 'BOARDING_START', DATEADD(minute, -40, PLAN_BLOCK_TS), 2 FROM FLIGHTS WHERE DIRECTION='DEP' AND NOT IS_CANCELLED
  UNION ALL SELECT FLIGHT_ID, 'DOOR_CLOSE', DATEADD(minute, -5, PLAN_BLOCK_TS), 3 FROM FLIGHTS WHERE DIRECTION='DEP' AND NOT IS_CANCELLED
  UNION ALL SELECT FLIGHT_ID, 'PUSHBACK', PLAN_BLOCK_TS, 4 FROM FLIGHTS WHERE DIRECTION='DEP' AND NOT IS_CANCELLED
  UNION ALL SELECT FLIGHT_ID, 'TAKEOFF', PLAN_RUNWAY_TS, 5 FROM FLIGHTS WHERE DIRECTION='DEP' AND NOT IS_CANCELLED
  UNION ALL SELECT FLIGHT_ID, 'TOUCHDOWN', PLAN_RUNWAY_TS, 1 FROM FLIGHTS WHERE DIRECTION='ARR' AND NOT IS_CANCELLED
  UNION ALL SELECT FLIGHT_ID, 'ON_BLOCK', PLAN_BLOCK_TS, 2 FROM FLIGHTS WHERE DIRECTION='ARR' AND NOT IS_CANCELLED
  UNION ALL SELECT FLIGHT_ID, 'DEBOARDING_DONE', DATEADD(minute, 18, PLAN_BLOCK_TS), 3 FROM FLIGHTS WHERE DIRECTION='ARR' AND NOT IS_CANCELLED
  UNION ALL SELECT FLIGHT_ID, 'LAST_BAG_DELIVERED', DATEADD(minute, 32, PLAN_BLOCK_TS), 4 FROM FLIGHTS WHERE DIRECTION='ARR' AND NOT IS_CANCELLED
);

CREATE OR REPLACE TABLE GATE_ASSIGNMENTS AS
SELECT UUID_STRING() AS ASSIGNMENT_ID, FLIGHT_ID, GATE_ID,
  IFF(DIRECTION='DEP', DATEADD(minute, -45, COALESCE(EST_TS, SCHED_TS)), COALESCE(EST_TS, SCHED_TS)) AS FROM_TS,
  IFF(DIRECTION='DEP', COALESCE(EST_TS, SCHED_TS), DATEADD(minute, 30, COALESCE(EST_TS, SCHED_TS))) AS TO_TS,
  'SYSTEM'::STRING AS ASSIGNED_BY, DATEADD(day, -1, FLIGHT_DATE)::TIMESTAMP_NTZ AS ASSIGNED_AT, TRUE AS IS_CURRENT
FROM FLIGHTS;

-- ---------------------------------------------------------------------
-- BAGS (~60k/day) + scan events + exceptions
-- ---------------------------------------------------------------------
CREATE OR REPLACE TEMPORARY TABLE _BAG_BASE AS
SELECT f.FLIGHT_ID, f.FLIGHT_DATE, f.DIRECTION, f.GATE_ID, f.TERMINAL, f.PIER, f.SCHED_TS, f.PLAN_BLOCK_TS, g.N,
  UNIFORM(0::float,1::float,RANDOM()) R1, UNIFORM(0::float,1::float,RANDOM()) R2,
  UNIFORM(0::float,1::float,RANDOM()) R3, UNIFORM(0::float,1::float,RANDOM()) R4,
  UNIFORM(0::float,1::float,RANDOM()) R5, UNIFORM(0::float,1::float,RANDOM()) R6,
  UNIFORM(0::float,1::float,RANDOM()) R7, UNIFORM(0::float,1::float,RANDOM()) R8
FROM FLIGHTS f
JOIN (SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1 AS N FROM TABLE(GENERATOR(ROWCOUNT => 320))) g
  ON g.N < ROUND(f.PAX_COUNT * IFF(f.DIRECTION = 'DEP', 0.70, 0.40))
WHERE NOT f.IS_CANCELLED;

CREATE OR REPLACE TEMPORARY TABLE _ARRS AS
SELECT FLIGHT_ID AS IN_FLIGHT_ID, PLAN_BLOCK_TS AS IN_BLOCK_TS, GATE_ID AS IN_GATE_ID
FROM FLIGHTS WHERE DIRECTION = 'ARR' AND NOT IS_CANCELLED;

CREATE OR REPLACE TEMPORARY TABLE _BAG_T AS
WITH b AS (
  SELECT bb.*,
    CASE WHEN DIRECTION = 'ARR' THEN 'ARRIVAL' WHEN R1 < 0.30 THEN 'TRANSFER' ELSE 'LOCAL' END AS BAG_TYPE,
    DATEADD(second, -ROUND((28 + R2 * 140) * 60), PLAN_BLOCK_TS) AS TARGET_TS
  FROM _BAG_BASE bb
), t AS (
  SELECT b.*, a.IN_FLIGHT_ID, a.IN_BLOCK_TS, a.IN_GATE_ID
  FROM b ASOF JOIN _ARRS a MATCH_CONDITION (b.TARGET_TS >= a.IN_BLOCK_TS)
)
SELECT t.*,
  IFF(BAG_TYPE = 'TRANSFER' AND IN_FLIGHT_ID IS NULL, 'LOCAL', BAG_TYPE) AS BTYPE,
  (FLIGHT_DATE = DATEADD(day, -3, CURRENT_DATE()) AND DIRECTION = 'DEP' AND HOUR(PLAN_BLOCK_TS) BETWEEN 14 AND 16) AS SORTER_WINDOW
FROM t;

CREATE OR REPLACE TEMPORARY TABLE _BAG_TS AS
WITH x AS (
  SELECT b.*,
    -- local departing
    DATEADD(second, -ROUND((45 + R3 * 120) * 60), PLAN_BLOCK_TS) AS CHK_TS,
    (R7 < 0.004) AS SCREEN_HOLD,
    -- transfer
    DATEADD(second, ROUND((6 + R3 * 8) * 60), IN_BLOCK_TS) AS T_UNL_TS
  FROM _BAG_T b
), y AS (
  SELECT x.*,
    DATEADD(second, ROUND((2 + R4 * 4) * 60), CHK_TS) AS SCR_TS,
    CASE WHEN BTYPE = 'TRANSFER' THEN DATEADD(second, ROUND((6 + R4 * 10) * 60), T_UNL_TS)
         ELSE DATEADD(second, ROUND((4 + R4 * 4 + R5 * 3 + IFF(SCREEN_HOLD, 25 + R8 * 40, 0)) * 60), CHK_TS) END AS SRT_TS
  FROM x
), z AS (
  SELECT y.*,
    DATEADD(second, ROUND((3 + R6 * 6 + IFF(SORTER_WINDOW AND R8 < 0.12, 30 + R6 * 60, 0)) * 60), SRT_TS) AS MU_TS
  FROM y
)
SELECT z.*,
  GREATEST(DATEADD(minute, 3, MU_TS), DATEADD(second, -ROUND((8 + R5 * 12) * 60), PLAN_BLOCK_TS)) AS LOAD_TS,
  (GREATEST(DATEADD(minute, 3, MU_TS), DATEADD(second, -ROUND((8 + R5 * 12) * 60), PLAN_BLOCK_TS)) > DATEADD(minute, -3, PLAN_BLOCK_TS)
     OR (R7 BETWEEN 0.004 AND IFF(BTYPE = 'TRANSFER', 0.007, 0.0055))) AS MISSED,
  DATEADD(second, ROUND((4 + R3 * 8) * 60), PLAN_BLOCK_TS) AS A_UNL_TS,
  DATEADD(second, ROUND((12 + R3 * 8 + R4 * 14 + IFF(R8 < 0.012, 30 + R6 * 60, 0)) * 60), PLAN_BLOCK_TS) AS RECLAIM_TS,
  (R8 < 0.012) AS ARR_DELAYED,
  'RC' || (IFF(TERMINAL = 'T1', 1, 5) + MOD(ABS(HASH(FLIGHT_ID)), 4)) AS BELT
FROM z;

CREATE OR REPLACE TABLE BAGS AS
SELECT
  '0' || LPAD(ABS(HASH(FLIGHT_ID, N)) % 10000000000, 10, '0') AS BAG_TAG,
  FLIGHT_ID,
  BTYPE AS BAG_TYPE,
  BTYPE = 'TRANSFER' AS IS_TRANSFER,
  IFF(BTYPE = 'TRANSFER', IN_FLIGHT_ID, IFF(DIRECTION = 'ARR', FLIGHT_ID, NULL)) AS INBOUND_FLIGHT_ID,
  IFF(DIRECTION = 'DEP', FLIGHT_ID, NULL) AS OUTBOUND_FLIGHT_ID,
  IFF(BTYPE = 'TRANSFER', DATEDIFF(minute, IN_BLOCK_TS, PLAN_BLOCK_TS), NULL) AS CONNECT_MIN,
  CASE WHEN R6 < 0.08 THEN 'PRIORITY' WHEN R6 < 0.10 THEN 'CREW' ELSE 'STANDARD' END AS PRIORITY,
  ROUND(8 + R6 * 22, 1) AS WEIGHT_KG,
  FLIGHT_DATE
FROM _BAG_TS;

CREATE OR REPLACE TEMPORARY TABLE _SCANS AS
WITH b AS (
  SELECT t.*, '0' || LPAD(ABS(HASH(FLIGHT_ID, N)) % 10000000000, 10, '0') AS BAG_TAG FROM _BAG_TS t
)
SELECT BAG_TAG, 'CHECKIN' EVENT_TYPE, 'CHK_' || TERMINAL ZONE_ID, CHK_TS EVENT_TS FROM b WHERE BTYPE = 'LOCAL'
UNION ALL SELECT BAG_TAG, 'SCREENING', 'SCR_' || TERMINAL, SCR_TS FROM b WHERE BTYPE = 'LOCAL'
UNION ALL SELECT BAG_TAG, 'UNLOAD', IN_GATE_ID, T_UNL_TS FROM b WHERE BTYPE = 'TRANSFER'
UNION ALL SELECT BAG_TAG, 'SORTER', 'SORTER', SRT_TS FROM b WHERE BTYPE <> 'ARRIVAL'
UNION ALL SELECT BAG_TAG, 'MAKEUP', 'MU_' || CASE WHEN PIER <> 'REMOTE' THEN PIER WHEN TERMINAL = 'T1' THEN 'B' ELSE 'C' END, MU_TS FROM b WHERE BTYPE <> 'ARRIVAL'
UNION ALL SELECT BAG_TAG, 'LOADED', GATE_ID, LOAD_TS FROM b WHERE BTYPE <> 'ARRIVAL' AND NOT MISSED
UNION ALL SELECT BAG_TAG, 'UNLOAD', GATE_ID, A_UNL_TS FROM b WHERE BTYPE = 'ARRIVAL'
UNION ALL SELECT BAG_TAG, 'RECLAIM', BELT, RECLAIM_TS FROM b WHERE BTYPE = 'ARRIVAL';

CREATE OR REPLACE TEMPORARY TABLE _EXC AS
WITH b AS (
  SELECT t.*, '0' || LPAD(ABS(HASH(FLIGHT_ID, N)) % 10000000000, 10, '0') AS BAG_TAG FROM _BAG_TS t
)
SELECT BAG_TAG, FLIGHT_ID,
  CASE WHEN BTYPE = 'TRANSFER' AND DATEDIFF(minute, IN_BLOCK_TS, PLAN_BLOCK_TS) < 45 THEN 'SHORT_CONNECT' ELSE 'MISHANDLED' END AS EXCEPTION_TYPE,
  PLAN_BLOCK_TS AS EXCEPTION_TS,
  'MU_' || CASE WHEN PIER <> 'REMOTE' THEN PIER WHEN TERMINAL = 'T1' THEN 'B' ELSE 'C' END AS ZONE_ID,
  IFF(SORTER_WINDOW, 'Missed flight during sorter jam', 'Bag not loaded before departure') AS NOTES
FROM b WHERE BTYPE <> 'ARRIVAL' AND MISSED
UNION ALL
SELECT BAG_TAG, FLIGHT_ID, 'SCREENING_HOLD', SCR_TS, 'SCR_' || TERMINAL, 'Level 3 hold screening - manual inspection'
FROM b WHERE BTYPE = 'LOCAL' AND SCREEN_HOLD
UNION ALL
SELECT BAG_TAG, FLIGHT_ID, 'DELAYED', RECLAIM_TS, BELT, 'Late delivery to reclaim belt (> 40 min after on-block)'
FROM b WHERE BTYPE = 'ARRIVAL' AND ARR_DELAYED;

-- Split history vs today-plan
CREATE OR REPLACE TABLE BAG_SCAN_EVENTS (EVENT_ID STRING, BAG_TAG STRING, EVENT_TYPE STRING, ZONE_ID STRING, EVENT_TS TIMESTAMP_NTZ);
CREATE OR REPLACE TABLE BAG_SCAN_PLAN LIKE BAG_SCAN_EVENTS;
INSERT INTO BAG_SCAN_EVENTS SELECT UUID_STRING(), BAG_TAG, EVENT_TYPE, ZONE_ID, EVENT_TS FROM _SCANS WHERE EVENT_TS < CURRENT_DATE();
INSERT INTO BAG_SCAN_PLAN   SELECT UUID_STRING(), BAG_TAG, EVENT_TYPE, ZONE_ID, EVENT_TS FROM _SCANS WHERE EVENT_TS >= CURRENT_DATE();

-- Story: reclaim belt RC6 fails at 09:10 today -> later RC6 deliveries are redirected to RC7
UPDATE BAG_SCAN_PLAN SET ZONE_ID = 'RC7'
WHERE ZONE_ID = 'RC6' AND EVENT_TS >= DATEADD(minute, 550, CURRENT_DATE()::TIMESTAMP_NTZ);

CREATE OR REPLACE TABLE BAG_EXCEPTIONS (
  EXCEPTION_ID STRING, BAG_TAG STRING, FLIGHT_ID STRING, EXCEPTION_TYPE STRING, EXCEPTION_TS TIMESTAMP_NTZ,
  ZONE_ID STRING, STATUS STRING, REBOOKED_FLIGHT_ID STRING, NOTES STRING);
CREATE OR REPLACE TABLE BAG_EXCEPTIONS_PLAN LIKE BAG_EXCEPTIONS;
INSERT INTO BAG_EXCEPTIONS SELECT UUID_STRING(), BAG_TAG, FLIGHT_ID, EXCEPTION_TYPE, EXCEPTION_TS, ZONE_ID,
  IFF(EXCEPTION_TYPE IN ('SCREENING_HOLD','DELAYED'), 'RESOLVED', 'REBOOKED'), NULL, NOTES FROM _EXC WHERE EXCEPTION_TS < CURRENT_DATE();
INSERT INTO BAG_EXCEPTIONS_PLAN SELECT UUID_STRING(), BAG_TAG, FLIGHT_ID, EXCEPTION_TYPE, EXCEPTION_TS, ZONE_ID,
  'OPEN', NULL, NOTES FROM _EXC WHERE EXCEPTION_TS >= CURRENT_DATE();

-- ---------------------------------------------------------------------
-- PAX_FLOW: check-in + security queues every 5 minutes per terminal
-- ---------------------------------------------------------------------
CREATE OR REPLACE TEMPORARY TABLE _PAX AS
WITH buckets AS (
  SELECT DATEADD(minute, 5 * (ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1), DATEADD(day, -7, CURRENT_DATE())::TIMESTAMP_NTZ) AS TS
  FROM TABLE(GENERATOR(ROWCOUNT => 2304))
), cp AS (
  SELECT * FROM VALUES ('CHK_T1','CHECKIN','T1',420,580),('CHK_T2','CHECKIN','T2',1100,580),
                       ('SEC_T1','SECURITY','T1',560,600),('SEC_T2','SECURITY','T2',960,600)
    AS v(CHECKPOINT_ID, CHECKPOINT_TYPE, TERMINAL, X, Y)
), demand AS (
  -- pax showing up 60-150 min before departure, spread over 18 five-minute buckets
  SELECT b.TS, f.TERMINAL, SUM(f.PAX_COUNT) / 18.0 AS PAX_PER_5MIN
  FROM buckets b JOIN FLIGHTS f
    ON f.DIRECTION = 'DEP' AND NOT f.IS_CANCELLED AND f.SCHED_TS > DATEADD(minute, 60, b.TS) AND f.SCHED_TS <= DATEADD(minute, 150, b.TS)
  GROUP BY 1, 2
)
SELECT b.TS AS BUCKET_TS, cp.CHECKPOINT_ID, cp.CHECKPOINT_TYPE, cp.TERMINAL, cp.X, cp.Y,
  ROUND(COALESCE(d.PAX_PER_5MIN, 0) * IFF(cp.CHECKPOINT_TYPE = 'CHECKIN', 0.45, 1.0)) AS ARRIVALS_5MIN,
  IFF(cp.CHECKPOINT_TYPE = 'CHECKIN', 14, 8) AS OPEN_LANES,
  ROUND(GREATEST(0, COALESCE(d.PAX_PER_5MIN, 0) * IFF(cp.CHECKPOINT_TYPE = 'CHECKIN', 0.45, 1.0) * (0.9 + UNIFORM(0::float, 0.5::float, RANDOM()))
        * IFF(cp.CHECKPOINT_ID = 'SEC_T2' AND b.TS >= DATEADD(minute, 420, CURRENT_DATE()::TIMESTAMP_NTZ) AND b.TS < DATEADD(minute, 510, CURRENT_DATE()::TIMESTAMP_NTZ), 3.2, 1.0))) AS QUEUE_LENGTH
FROM buckets b CROSS JOIN cp
LEFT JOIN demand d ON d.TS = b.TS AND d.TERMINAL = cp.TERMINAL;

CREATE OR REPLACE TABLE PAX_FLOW AS
SELECT BUCKET_TS, CHECKPOINT_ID, CHECKPOINT_TYPE, TERMINAL, X, Y, ARRIVALS_5MIN,
  IFF(CHECKPOINT_ID = 'SEC_T2' AND BUCKET_TS >= DATEADD(minute, 420, CURRENT_DATE()::TIMESTAMP_NTZ) AND BUCKET_TS < DATEADD(minute, 510, CURRENT_DATE()::TIMESTAMP_NTZ), 5, OPEN_LANES) AS OPEN_LANES,
  QUEUE_LENGTH,
  ROUND(QUEUE_LENGTH / (IFF(CHECKPOINT_ID = 'SEC_T2' AND BUCKET_TS >= DATEADD(minute, 420, CURRENT_DATE()::TIMESTAMP_NTZ) AND BUCKET_TS < DATEADD(minute, 510, CURRENT_DATE()::TIMESTAMP_NTZ), 5, OPEN_LANES)
        * IFF(CHECKPOINT_TYPE = 'CHECKIN', 0.9, 2.2)), 1) AS WAIT_MIN
FROM _PAX WHERE BUCKET_TS < CURRENT_DATE();
CREATE OR REPLACE TABLE PAX_FLOW_PLAN AS
SELECT BUCKET_TS, CHECKPOINT_ID, CHECKPOINT_TYPE, TERMINAL, X, Y, ARRIVALS_5MIN,
  IFF(CHECKPOINT_ID = 'SEC_T2' AND BUCKET_TS >= DATEADD(minute, 420, CURRENT_DATE()::TIMESTAMP_NTZ) AND BUCKET_TS < DATEADD(minute, 510, CURRENT_DATE()::TIMESTAMP_NTZ), 5, OPEN_LANES) AS OPEN_LANES,
  QUEUE_LENGTH,
  ROUND(QUEUE_LENGTH / (IFF(CHECKPOINT_ID = 'SEC_T2' AND BUCKET_TS >= DATEADD(minute, 420, CURRENT_DATE()::TIMESTAMP_NTZ) AND BUCKET_TS < DATEADD(minute, 510, CURRENT_DATE()::TIMESTAMP_NTZ), 5, OPEN_LANES)
        * IFF(CHECKPOINT_TYPE = 'CHECKIN', 0.9, 2.2)), 1) AS WAIT_MIN
FROM _PAX WHERE BUCKET_TS >= CURRENT_DATE();

-- ---------------------------------------------------------------------
-- INCIDENTS: free-text ops log (~300) incl. story beats
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE INCIDENTS (INCIDENT_ID STRING, INCIDENT_TS TIMESTAMP_NTZ, LOCATION STRING, REPORTED_BY STRING, DESCRIPTION STRING);

INSERT INTO INCIDENTS
WITH tpl AS (
  SELECT ROW_NUMBER() OVER (ORDER BY 1) - 1 AS TIDX, LOC_KIND, WHO, TXT FROM VALUES
  ('GATE','Ramp Control','Pushback tug unserviceable at {G}, replacement tug dispatched from GSE pool. {F} off-block delayed approx {M} minutes.'),
  ('GATE','Gate Agent','Late transfer passengers for {F} at {G}; held door {M} minutes awaiting 6 connecting pax from short inbound.'),
  ('GATE','Ramp Control','Fuel bowser arrived late at {G} for {F}; fuelling completed {M} minutes behind plan.'),
  ('GATE','AOCC Duty Manager','Jet bridge at {G} failed to auto-level, technician on site. {F} boarded via rear stairs, {M} minutes lost.'),
  ('GATE','Engineering','Technical defect reported by crew on {F} at {G} (APU fault). MEL deferral being assessed, ETD revised +{M} min.'),
  ('GATE','Gate Agent','Two no-show passengers on {F} at {G}, hold baggage offload required. Door close slipped {M} minutes.'),
  ('GATE','Ramp Control','FOD found on stand {G} during walk-around, stand closed for sweep for {M} minutes.'),
  ('GATE','AOCC Duty Manager','Gate conflict at {G}: inbound {F} arrived early while previous departure still on stand. Held on taxiway {M} minutes.'),
  ('GATE','Catering','Catering truck delayed for {F} at {G} due to airside traffic, galley loading late by {M} minutes.'),
  ('GATE','Security','Unattended bag reported at {G} holdroom, area cordoned and cleared by police after {M} minutes.'),
  ('ZONE','Baggage Control','Jam on transfer induction line feeding {Z}; bags rerouted to manual coding station. Backlog cleared in {M} minutes.'),
  ('ZONE','Baggage Control','Barcode read-rate on {Z} scanner array dropped to 91%; maintenance cleaned optics, normal after {M} minutes.'),
  ('ZONE','Baggage Control','Make-up carousel {Z} stopped due to overloaded tub; restarted after {M} minutes. Two flights loaded from manual lane.'),
  ('ZONE','Screening Supervisor','Level 3 alarm rate elevated at {Z}; additional CT operator deployed. Screening holds peaked at 14 bags for {M} minutes.'),
  ('ZONE','Baggage Control','Out-of-gauge bag (bicycle) blocked {Z}; removed manually, belt down {M} minutes.'),
  ('ZONE','Terminal Ops','Reclaim belt {Z} running slow; bags for {F} delivered {M} minutes late, passengers complained at service desk.'),
  ('ZONE','Baggage Control','Short-connect transfer bags for {F} could not reach {Z} in time; 4 bags flagged for rebooking on next rotation.'),
  ('RWY','ATC Liaison','Runway inspection after bird strike report on approach, {R} closed for {M} minutes. Arrivals sequenced on single runway.'),
  ('RWY','ATC Liaison','ATC flow restriction (CTOT) imposed for departures to central Europe; {F} CTOT +{M} minutes.'),
  ('RWY','AOCC Duty Manager','Crosswind above limits on {R}, runway configuration change. Departure queue grew to 9 aircraft for {M} minutes.'),
  ('TERM','Terminal Ops','Security lane scanner fault in {T}, one lane closed for {M} minutes. Queue time rose above 20 minutes.'),
  ('TERM','Terminal Ops','Check-in kiosk outage at {T} self-service zone; passengers redirected to staffed desks for {M} minutes.'),
  ('TERM','Terminal Ops','Medical emergency in {T} departure lounge, paramedics attended. No operational impact after {M} minutes.'),
  ('TERM','IT Service Desk','Flight information display (FIDS) outage in {T}, manual announcements for {M} minutes.')
  AS v(LOC_KIND, WHO, TXT)
), pick AS (
  SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) AS K,
    UNIFORM(0, 23, RANDOM()) AS TIDX,
    DATEADD(minute, UNIFORM(300, 1410, RANDOM()), DATEADD(day, -UNIFORM(1, 7, RANDOM()), CURRENT_DATE())::TIMESTAMP_NTZ) AS TS,
    UNIFORM(5, 45, RANDOM()) AS M, UNIFORM(0, 39, RANDOM()) AS GI, UNIFORM(0, 16, RANDOM()) AS ZI, UNIFORM(0, 1, RANDOM()) AS TI
  FROM TABLE(GENERATOR(ROWCOUNT => 290))
), g AS (SELECT GATE_ID, ROW_NUMBER() OVER (ORDER BY GATE_ID) - 1 AS I FROM GATES),
   z AS (SELECT ZONE_ID, ROW_NUMBER() OVER (ORDER BY ZONE_ID) - 1 AS I FROM BAGGAGE_ZONES)
SELECT 'INC-' || LPAD(p.K, 5, '0'), p.TS,
  CASE t.LOC_KIND WHEN 'GATE' THEN g.GATE_ID WHEN 'ZONE' THEN z.ZONE_ID WHEN 'RWY' THEN IFF(p.TI = 0, 'RWY1', 'RWY2') ELSE IFF(p.TI = 0, 'T1', 'T2') END,
  t.WHO,
  REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(t.TXT,
    '{G}', 'gate ' || g.GATE_ID), '{Z}', z.ZONE_ID), '{M}', p.M::STRING),
    '{R}', IFF(p.TI = 0, 'runway 09L/27R', 'runway 09R/27L')), '{T}', IFF(p.TI = 0, 'Terminal 1', 'Terminal 2')),
    '{F}', COALESCE(fl.FLIGHT_NO, 'SN' || (100 + p.K)))
FROM pick p JOIN tpl t ON t.TIDX = p.TIDX
JOIN g ON g.I = p.GI JOIN z ON z.I = p.ZI
LEFT JOIN (SELECT FLIGHT_NO, GATE_ID, SCHED_TS FROM FLIGHTS) fl
  ON fl.GATE_ID = g.GATE_ID AND fl.SCHED_TS BETWEEN DATEADD(minute, -40, p.TS) AND DATEADD(minute, 40, p.TS)
QUALIFY ROW_NUMBER() OVER (PARTITION BY p.K ORDER BY ABS(DATEDIFF(minute, fl.SCHED_TS, p.TS))) = 1;

-- story beats
INSERT INTO INCIDENTS VALUES
 ('INC-S0001', DATEADD(minute, 385, CURRENT_DATE()::TIMESTAMP_NTZ), 'RWY1', 'ATC Liaison', 'Fog: RVR dropped below 550m on 09L. Low Visibility Procedures (LVP) in force from 06:25. Arrival rate reduced from 38 to 24 per hour, increased spacing on approach. Expect widespread WX delays until visibility improves.'),
 ('INC-S0002', DATEADD(minute, 430, CURRENT_DATE()::TIMESTAMP_NTZ), 'T2', 'Terminal Ops', 'Security T2: three X-ray lanes out of service after a power fault on distribution board DB-4. Only 5 of 8 lanes open. Queue length tripled, wait times above 25 minutes. Electrician on site.'),
 ('INC-S0003', DATEADD(minute, 515, CURRENT_DATE()::TIMESTAMP_NTZ), 'T2', 'Terminal Ops', 'Security T2 lanes restored after DB-4 breaker reset. All 8 lanes open, queue clearing.'),
 ('INC-S0004', DATEADD(minute, 565, CURRENT_DATE()::TIMESTAMP_NTZ), 'RWY1', 'ATC Liaison', 'Fog lifting, RVR above 1500m. LVP cancelled 09:25. Arrival rate restored to 38 per hour. Reactionary delays expected through midday.'),
 ('INC-S0005', DATEADD(minute, 550, CURRENT_DATE()::TIMESTAMP_NTZ), 'RC6', 'Baggage Control', 'Reclaim belt RC6 drive motor tripped on thermal overload. Belt stopped. Arrivals allocated to RC6 being redirected to RC7 manually; expect late first-bag times for T2 arrivals.'),
 ('INC-S0006', DATEADD(minute, 845, DATEADD(day, -3, CURRENT_DATE())::TIMESTAMP_NTZ), 'SORTER', 'Baggage Control', 'Central sorter tilt-tray jam at merge point M2. Sorter running at 40% capacity, transfer bags backing up to make-up. Manual sortation activated for priority bags.'),
 ('INC-S0007', DATEADD(minute, 965, DATEADD(day, -3, CURRENT_DATE())::TIMESTAMP_NTZ), 'SORTER', 'Baggage Control', 'Sorter fully restored after replacing failed tray drive. Approx 300 bags missed their departures during the jam window 14:00-16:00; rebooking via WorldTracer in progress.');

-- ---------------------------------------------------------------------
-- SOPS: procedure documents for Cortex Search
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE SOPS (SOP_ID STRING, TITLE STRING, CATEGORY STRING, OWNER STRING, LAST_REVIEWED DATE, BODY STRING);
INSERT INTO SOPS VALUES
('SOP-OPS-001','Gate Conflict Resolution','Gates','AOCC','2026-09-01','When two aircraft are planned on the same gate with overlapping occupancy, the AOCC duty manager must resolve the conflict at least 20 minutes before the inbound on-block time. Priority order: 1) move the inbound to a free contact gate in the same pier and same body class, 2) move to a free gate in the same terminal, 3) use a remote stand with bus boarding. Widebody aircraft may only use gates A1, A2, B1, B2, C1, C2, D1, D2 or remote stands. Every reassignment must be logged with a reason and communicated to ramp, gate agents and the airline station via the AODB. Use the REASSIGN_GATE action in the ops system.'),
('SOP-OPS-002','Low Visibility Procedures (LVP)','Weather','ATC Liaison','2026-08-15','LVP are declared when RVR falls below 550 m or cloud ceiling below 200 ft. Arrival capacity reduces from 38 to 24 movements per hour on 09L. Ground movement uses follow-me vehicles on taxiways without centerline lighting. AOCC must: notify airlines of expected flow restrictions, pre-position de-icing and tugs, extend gate holds for departures with CTOT, and review gate plan for knock-on conflicts every 30 minutes. Delays are coded WX (weather). Reactionary delays (RA) typically persist 2-3 hours after LVP cancellation.'),
('SOP-OPS-003','Pushback and Taxi Delay Handling','Ramp','Ramp Control','2026-07-20','If a pushback tug is unserviceable, ramp control dispatches a spare from the GSE pool within 5 minutes. If pushback is delayed more than 10 minutes, the gate must be protected from the next inbound and AOCC informed. Delay code GH applies. Taxi-out above 20 minutes triggers a departure queue review with ATC.'),
('SOP-OPS-004','On-Time Performance Definition','KPI','Performance Office','2026-06-01','On-time performance (OTP) at SNW is the share of operated flights whose actual block time (off-block for departures, on-block for arrivals) is within 15 minutes of schedule. Cancelled flights are excluded from OTP but reported separately. Target OTP is 80%. Delay codes follow IATA groupings: RA reactionary, WX weather, AT ATC, GH ground handling, BG baggage, PX passenger, TE technical, SE security.'),
('SOP-BAG-001','Short-Connect Transfer Bags','Baggage','Baggage Control','2026-09-10','The minimum connecting time (MCT) for transfer bags at SNW is 45 minutes. Bags with less than 45 minutes between inbound on-block and outbound off-block are flagged as short-connect and routed via the hot-transfer team directly from the inbound aircraft to the outbound make-up or aircraft by tug. If a short-connect bag cannot reach the outbound flight 10 minutes before departure, baggage control must rebook it on the next available flight to the same destination and create a WorldTracer record. Use the REBOOK_BAG action in the ops system.'),
('SOP-BAG-002','Mishandled Bag Process','Baggage','Baggage Control','2026-09-10','A bag is mishandled when it does not travel on the passenger''s flight or is delivered late. KPI: mishandled bags per 1,000 departing passengers (target below 5.0). On detection: 1) create a WorldTracer AHL/OHD record, 2) rebook on next flight, 3) notify the passenger via the airline. Root causes are tracked as transfer, sorter failure, screening hold, loading error or late check-in.'),
('SOP-BAG-003','Hold Baggage Screening Alarms','Security','Screening Supervisor','2026-05-30','Bags failing Level 1 automatic screening go to Level 2 operator review. Unresolved bags go to Level 3 (CT re-scan) and then Level 4 manual search with the passenger if required. A screening hold adds 25 to 60 minutes. If more than 10 bags are on hold, the supervisor deploys an additional CT operator. Bags still on hold 20 minutes before departure must be reported to the airline for a load/offload decision.'),
('SOP-BAG-004','Sorter Failure Contingency','Baggage','Baggage Control','2026-08-01','On a central sorter failure: 1) switch to manual coding stations MC1-MC4, 2) prioritise transfer and priority bags, 3) request airlines to delay bag close-out by 10 minutes, 4) open fallback make-up lanes. If capacity is below 50% for more than 30 minutes, AOCC declares a baggage disruption and informs airlines that departures may leave without bags (BG delay code applies if held).'),
('SOP-BAG-005','Reclaim Belt Allocation and Failure','Baggage','Terminal Ops','2026-07-12','Arrivals are allocated to reclaim belts by terminal: T1 uses RC1-RC4, T2 uses RC5-RC8. Target first-bag delivery is 15 minutes and last bag 30 minutes after on-block. When a belt fails, Terminal Ops redirects flights to the adjacent belt in the same terminal, updates FIDS and sends staff to the failed belt to inform passengers. Engineering must respond within 20 minutes.'),
('SOP-BAG-006','Priority and Crew Bags','Baggage','Baggage Control','2026-04-22','Priority-tagged bags (first/business, frequent flyer) are loaded last and delivered first at reclaim. Crew bags travel in the forward hold. At-risk priority bags must be escalated to the hot-transfer team before standard bags.'),
('SOP-PAX-001','Security Queue Management','Passengers','Terminal Ops','2026-09-05','Target security wait time is below 15 minutes for 95% of passengers. When queue wait exceeds 15 minutes, open additional lanes; above 25 minutes, request fast-track redirection and notify airlines of possible late boarders. A lane outage must be logged and engineering called. Queue data is measured every 5 minutes.'),
('SOP-PAX-002','Check-in Congestion','Passengers','Terminal Ops','2026-06-18','If check-in queue exceeds 40 passengers per airline, ground handlers open additional desks and promote self bag-drop. Late check-in after bag close-out (40 min before departure) is refused for hold baggage.'),
('SOP-PAX-003','Boarding and Door Close','Passengers','Gate Services','2026-07-01','Boarding starts 40 minutes before scheduled off-block, gate closes 15 minutes before, and aircraft door closes 5 minutes before off-block. Missing passengers with checked bags require bag offload, typically 10-15 minutes (PX delay code).'),
('SOP-SAF-001','FOD on Stand','Safety','Airside Safety','2026-03-11','Foreign object debris found on a stand requires the stand to be closed and swept before any aircraft movement. Report via the safety system. AOCC reassigns the inbound if the closure exceeds 10 minutes.'),
('SOP-SAF-002','Unattended Item in Terminal','Safety','Security','2026-02-20','Report unattended items to the security control room. Cordon 50 m, evacuate holdrooms if required, and await police clearance. AOCC evaluates gate changes for affected departures.'),
('SOP-SAF-003','Bird Strike and Runway Inspection','Safety','Airside Ops','2026-05-05','After a reported bird strike, the affected runway is inspected. Single-runway operations reduce capacity to 30 movements per hour. AOCC informs airlines and adjusts gate plan.'),
('SOP-TEC-001','Jet Bridge Failure','Technical','Engineering','2026-06-09','If a jet bridge cannot dock, use rear stairs or remote boarding with buses. Engineering response time 15 minutes. Repeat faults on the same bridge are escalated to the asset manager.'),
('SOP-TEC-002','FIDS Outage','Technical','IT Service Desk','2026-01-30','During FIDS outage, gate agents make manual announcements every 10 minutes, and the airport app pushes gate info. IT restores within 30 minutes target.'),
('SOP-OPS-005','Remote Stand Operations','Gates','Ramp Control','2026-08-28','Remote stands R1-R8 are served by apron buses. Allow 10 extra minutes for boarding. Remote stands are the fallback for gate conflicts and widebody overflow. R1-R4 serve T1, R5-R8 serve T2.'),
('SOP-OPS-006','AOCC Shift Handover','Operations','AOCC','2026-09-20','At handover the duty manager reviews: current OTP versus 80% target, open gate conflicts, baggage backlog per zone, open mishandled bags, queue wait times, and active incidents. Actions taken by the ops copilot (gate reassignments, bag rebookings) are reviewed in the actions log.');


-- >>>>>>>>>>>>>>>>>>>> 03_replay_analytics.sql <<<<<<<<<<<<<<<<<<<<
-- =====================================================================
-- SnowPort International (SNW) - 03 Live replay, dynamic tables, AI SQL
-- =====================================================================
USE ROLE SYSADMIN;
USE WAREHOUSE ADAPTIVE_WH;
USE SCHEMA DEMO.AIRPORT;

-- ---------------------------------------------------------------------
-- Reveal everything up to :T for today (flights, scans, exceptions, queues)
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE SNW_REVEAL(FROM_TS TIMESTAMP_NTZ, TO_TS TIMESTAMP_NTZ)
RETURNS STRING LANGUAGE SQL AS
$$
BEGIN
  INSERT INTO BAG_SCAN_EVENTS SELECT * FROM BAG_SCAN_PLAN WHERE EVENT_TS > :FROM_TS AND EVENT_TS <= :TO_TS;
  INSERT INTO BAG_EXCEPTIONS SELECT * FROM BAG_EXCEPTIONS_PLAN WHERE EXCEPTION_TS > :FROM_TS AND EXCEPTION_TS <= :TO_TS
    AND BAG_TAG NOT IN (SELECT BAG_TAG FROM BAG_EXCEPTIONS WHERE EXCEPTION_TS >= CURRENT_DATE());
  INSERT INTO PAX_FLOW SELECT * FROM PAX_FLOW_PLAN WHERE BUCKET_TS > :FROM_TS AND BUCKET_TS <= :TO_TS;
  UPDATE FLIGHTS SET
    ACTUAL_BLOCK_TS  = IFF(PLAN_BLOCK_TS  <= :TO_TS, PLAN_BLOCK_TS, NULL),
    ACTUAL_RUNWAY_TS = IFF(PLAN_RUNWAY_TS <= :TO_TS, PLAN_RUNWAY_TS, NULL),
    DELAY_MIN        = IFF(PLAN_BLOCK_TS  <= :TO_TS, PLAN_DELAY_MIN, NULL),
    STATUS = STATUS_AT(DIRECTION, IS_CANCELLED, SCHED_TS, EST_TS, PLAN_BLOCK_TS, PLAN_RUNWAY_TS, :TO_TS)
  WHERE FLIGHT_DATE = CURRENT_DATE();
  RETURN 'revealed to ' || :TO_TS::STRING;
END;
$$;

-- Reset today's replay to a start minute-of-day (default 09:30)
CREATE OR REPLACE PROCEDURE SNW_RESET_REPLAY(START_MINUTE INT DEFAULT 570, SPEED_X INT DEFAULT 10)
RETURNS STRING LANGUAGE SQL AS
$$
DECLARE
  start_ts TIMESTAMP_NTZ DEFAULT DATEADD(minute, :START_MINUTE, CURRENT_DATE()::TIMESTAMP_NTZ);
  day_start TIMESTAMP_NTZ DEFAULT CURRENT_DATE()::TIMESTAMP_NTZ;
BEGIN
  DELETE FROM BAG_SCAN_EVENTS WHERE EVENT_TS >= :day_start;
  DELETE FROM BAG_EXCEPTIONS WHERE EXCEPTION_TS >= :day_start;
  DELETE FROM PAX_FLOW WHERE BUCKET_TS >= :day_start;
  CALL SNW_REVEAL(DATEADD(second, -1, :day_start), :start_ts);
  DELETE FROM REPLAY_CLOCK;
  INSERT INTO REPLAY_CLOCK VALUES (:start_ts, :SPEED_X, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ);
  RETURN 'Replay reset to ' || :start_ts::STRING || ' at ' || :SPEED_X || 'x';
END;
$$;

-- Re-anchor the synthetic week to the current date (called automatically when the date rolls over)
CREATE OR REPLACE PROCEDURE SNW_REBASE(DAYS INT)
RETURNS STRING LANGUAGE SQL AS
$$
BEGIN
  IF (DAYS = 0) THEN RETURN 'no shift'; END IF;
  UPDATE FLIGHTS SET FLIGHT_DATE = DATEADD(day, :DAYS, FLIGHT_DATE), SCHED_TS = DATEADD(day, :DAYS, SCHED_TS),
    EST_TS = DATEADD(day, :DAYS, EST_TS), PLAN_BLOCK_TS = DATEADD(day, :DAYS, PLAN_BLOCK_TS),
    PLAN_RUNWAY_TS = DATEADD(day, :DAYS, PLAN_RUNWAY_TS), ACTUAL_BLOCK_TS = DATEADD(day, :DAYS, ACTUAL_BLOCK_TS),
    ACTUAL_RUNWAY_TS = DATEADD(day, :DAYS, ACTUAL_RUNWAY_TS);
  UPDATE TURNAROUND_EVENTS SET EVENT_TS = DATEADD(day, :DAYS, EVENT_TS);
  UPDATE GATE_ASSIGNMENTS SET FROM_TS = DATEADD(day, :DAYS, FROM_TS), TO_TS = DATEADD(day, :DAYS, TO_TS), ASSIGNED_AT = DATEADD(day, :DAYS, ASSIGNED_AT);
  UPDATE BAGS SET FLIGHT_DATE = DATEADD(day, :DAYS, FLIGHT_DATE);
  UPDATE BAG_SCAN_EVENTS SET EVENT_TS = DATEADD(day, :DAYS, EVENT_TS);
  UPDATE BAG_SCAN_PLAN SET EVENT_TS = DATEADD(day, :DAYS, EVENT_TS);
  UPDATE BAG_EXCEPTIONS SET EXCEPTION_TS = DATEADD(day, :DAYS, EXCEPTION_TS);
  UPDATE BAG_EXCEPTIONS_PLAN SET EXCEPTION_TS = DATEADD(day, :DAYS, EXCEPTION_TS);
  UPDATE PAX_FLOW SET BUCKET_TS = DATEADD(day, :DAYS, BUCKET_TS);
  UPDATE PAX_FLOW_PLAN SET BUCKET_TS = DATEADD(day, :DAYS, BUCKET_TS);
  UPDATE INCIDENTS SET INCIDENT_TS = DATEADD(day, :DAYS, INCIDENT_TS);
  UPDATE INCIDENTS_ENRICHED SET INCIDENT_TS = DATEADD(day, :DAYS, INCIDENT_TS);
  RETURN 'shifted ' || :DAYS || ' day(s)';
END;
$$;

-- One tick: advance clock by SPEED_X minutes, wrap to 09:30 after 23:30
CREATE OR REPLACE PROCEDURE SNW_REPLAY_TICK()
RETURNS STRING LANGUAGE SQL AS
$$
DECLARE
  cur TIMESTAMP_NTZ;
  spd INT;
  nxt TIMESTAMP_NTZ;
  shift INT;
BEGIN
  SELECT MAX(SIM_TS), MAX(SPEED_X) INTO :cur, :spd FROM REPLAY_CLOCK;
  IF (cur IS NULL OR DATE(cur) <> CURRENT_DATE()) THEN
    SELECT DATEDIFF(day, MAX(FLIGHT_DATE), CURRENT_DATE()) INTO :shift FROM FLIGHTS;
    CALL SNW_REBASE(:shift);
    CALL SNW_RESET_REPLAY(570, COALESCE(:spd, 10));
    RETURN 'rebased ' || :shift || ' day(s) and initialised';
  END IF;
  nxt := DATEADD(minute, :spd, :cur);
  IF (nxt > DATEADD(minute, 1410, CURRENT_DATE()::TIMESTAMP_NTZ)) THEN
    CALL SNW_RESET_REPLAY(570, :spd);
    RETURN 'wrapped';
  END IF;
  CALL SNW_REVEAL(:cur, :nxt);
  UPDATE REPLAY_CLOCK SET SIM_TS = :nxt, LAST_TICK = CURRENT_TIMESTAMP()::TIMESTAMP_NTZ;
  RETURN 'tick ' || :nxt::STRING;
END;
$$;

CALL SNW_RESET_REPLAY(570, 10);

CREATE OR REPLACE TASK SNW_REPLAY
  WAREHOUSE = ADAPTIVE_WH
  SCHEDULE = '1 MINUTE'
  COMMENT = 'SnowPort live replay: advances REPLAY_CLOCK and reveals today''s flights / bag scans'
AS CALL SNW_REPLAY_TICK();
-- Left suspended: the SnowPort app calls SNW_REPLAY_TICK() while it is open.
-- Resume it only for a replay that runs without the app:
-- ALTER TASK SNW_REPLAY RESUME;

-- ---------------------------------------------------------------------
-- Live helper views
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW V_CLOCK AS SELECT SIM_TS, SPEED_X, LAST_TICK FROM REPLAY_CLOCK;

-- Current bag state: last revealed scan per bag
CREATE OR REPLACE VIEW V_BAG_STATE AS
SELECT b.*, s.EVENT_TYPE AS LAST_EVENT, s.ZONE_ID AS LAST_ZONE, s.EVENT_TS AS LAST_EVENT_TS
FROM BAGS b
JOIN (SELECT * FROM BAG_SCAN_EVENTS WHERE EVENT_TS >= DATEADD(day, -1, CURRENT_DATE())
      QUALIFY ROW_NUMBER() OVER (PARTITION BY BAG_TAG ORDER BY EVENT_TS DESC) = 1) s
  ON s.BAG_TAG = b.BAG_TAG;

-- ---------------------------------------------------------------------
-- Dynamic tables (1 day default lag; the SnowPort app calls REFRESH every ~45s while open)
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE HOURS AS SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1 AS HR FROM TABLE(GENERATOR(ROWCOUNT => 24));

CREATE OR REPLACE DYNAMIC TABLE DT_OTP
  TARGET_LAG = '1 day' WAREHOUSE = ADAPTIVE_WH REFRESH_MODE = AUTO
AS
SELECT f.FLIGHT_DATE, HOUR(f.SCHED_TS) AS SCHED_HOUR, f.DIRECTION, f.AIRLINE_CODE, a.AIRLINE_NAME, f.TERMINAL,
  COUNT(*) AS FLIGHTS_SCHEDULED,
  COUNT_IF(f.ACTUAL_BLOCK_TS IS NOT NULL) AS FLIGHTS_OPERATED,
  COUNT_IF(f.IS_CANCELLED) AS FLIGHTS_CANCELLED,
  COUNT_IF(f.ACTUAL_BLOCK_TS IS NOT NULL AND f.DELAY_MIN < 15) AS FLIGHTS_ON_TIME,
  SUM(IFF(f.ACTUAL_BLOCK_TS IS NOT NULL, GREATEST(f.DELAY_MIN, 0), 0)) AS TOTAL_DELAY_MIN,
  COUNT_IF(f.DELAY_MIN >= 15 AND f.DELAY_CODE = 'WX') AS DELAYED_WX,
  COUNT_IF(f.DELAY_MIN >= 15 AND f.DELAY_CODE = 'RA') AS DELAYED_RA,
  COUNT_IF(f.DELAY_MIN >= 15 AND f.DELAY_CODE = 'BG') AS DELAYED_BG,
  SUM(IFF(f.ACTUAL_BLOCK_TS IS NOT NULL, f.PAX_COUNT, 0)) AS PAX_OPERATED
FROM FLIGHTS f JOIN AIRLINES a ON a.AIRLINE_CODE = f.AIRLINE_CODE
GROUP BY ALL;

CREATE OR REPLACE DYNAMIC TABLE DT_GATE_UTILIZATION
  TARGET_LAG = '1 day' WAREHOUSE = ADAPTIVE_WH REFRESH_MODE = AUTO
AS
WITH occ AS (
  SELECT f.FLIGHT_DATE, f.GATE_ID, f.FLIGHT_ID,
    IFF(f.DIRECTION = 'DEP', DATEADD(minute, -45, f.ACTUAL_BLOCK_TS), f.ACTUAL_BLOCK_TS) AS OCC_FROM,
    IFF(f.DIRECTION = 'DEP', f.ACTUAL_BLOCK_TS, DATEADD(minute, 30, f.ACTUAL_BLOCK_TS)) AS OCC_TO
  FROM FLIGHTS f WHERE f.ACTUAL_BLOCK_TS IS NOT NULL
)
SELECT o.FLIGHT_DATE, h.HR AS HOUR_OF_DAY, g.GATE_ID, g.TERMINAL, g.PIER, g.GATE_TYPE,
  COUNT(DISTINCT o.FLIGHT_ID) AS FLIGHTS_HANDLED,
  SUM(GREATEST(0, DATEDIFF(minute,
        GREATEST(o.OCC_FROM, DATEADD(hour, h.HR, o.FLIGHT_DATE::TIMESTAMP_NTZ)),
        LEAST(o.OCC_TO, DATEADD(hour, h.HR + 1, o.FLIGHT_DATE::TIMESTAMP_NTZ))))) AS OCCUPIED_MIN
FROM occ o
JOIN HOURS h ON o.OCC_FROM < DATEADD(hour, h.HR + 1, o.FLIGHT_DATE::TIMESTAMP_NTZ) AND o.OCC_TO > DATEADD(hour, h.HR, o.FLIGHT_DATE::TIMESTAMP_NTZ)
JOIN GATES g ON g.GATE_ID = o.GATE_ID
GROUP BY ALL;

CREATE OR REPLACE DYNAMIC TABLE DT_BAG_KPIS
  TARGET_LAG = '1 day' WAREHOUSE = ADAPTIVE_WH REFRESH_MODE = AUTO
AS
WITH dep AS (
  SELECT FLIGHT_DATE, HOUR(ACTUAL_BLOCK_TS) AS HR, TERMINAL, SUM(PAX_COUNT) AS DEP_PAX, COUNT(*) AS DEP_FLIGHTS
  FROM FLIGHTS WHERE DIRECTION = 'DEP' AND ACTUAL_BLOCK_TS IS NOT NULL GROUP BY ALL
), ex AS (
  SELECT DATE(e.EXCEPTION_TS) AS FLIGHT_DATE, HOUR(e.EXCEPTION_TS) AS HR, f.TERMINAL,
    COUNT_IF(e.EXCEPTION_TYPE IN ('MISHANDLED', 'SHORT_CONNECT')) AS MISHANDLED_BAGS,
    COUNT_IF(e.EXCEPTION_TYPE = 'SHORT_CONNECT') AS SHORT_CONNECT_BAGS,
    COUNT_IF(e.EXCEPTION_TYPE = 'SCREENING_HOLD') AS SCREENING_HOLDS,
    COUNT_IF(e.EXCEPTION_TYPE = 'DELAYED') AS DELAYED_BAGS
  FROM BAG_EXCEPTIONS e JOIN FLIGHTS f ON f.FLIGHT_ID = e.FLIGHT_ID GROUP BY ALL
), ld AS (
  SELECT DATE(s.EVENT_TS) AS FLIGHT_DATE, HOUR(s.EVENT_TS) AS HR, f.TERMINAL,
    COUNT(*) AS BAGS_LOADED, COUNT_IF(b.IS_TRANSFER) AS TRANSFER_BAGS_LOADED,
    AVG(IFF(b.IS_TRANSFER, b.CONNECT_MIN, NULL)) AS AVG_CONNECT_MIN
  FROM BAG_SCAN_EVENTS s JOIN BAGS b ON b.BAG_TAG = s.BAG_TAG JOIN FLIGHTS f ON f.FLIGHT_ID = b.OUTBOUND_FLIGHT_ID
  WHERE s.EVENT_TYPE = 'LOADED' GROUP BY ALL
)
SELECT COALESCE(dep.FLIGHT_DATE, ex.FLIGHT_DATE, ld.FLIGHT_DATE) AS KPI_DATE,
  COALESCE(dep.HR, ex.HR, ld.HR) AS HOUR_OF_DAY,
  COALESCE(dep.TERMINAL, ex.TERMINAL, ld.TERMINAL) AS TERMINAL,
  COALESCE(dep.DEP_PAX, 0) AS DEP_PAX, COALESCE(dep.DEP_FLIGHTS, 0) AS DEP_FLIGHTS,
  COALESCE(ld.BAGS_LOADED, 0) AS BAGS_LOADED, COALESCE(ld.TRANSFER_BAGS_LOADED, 0) AS TRANSFER_BAGS_LOADED, ld.AVG_CONNECT_MIN,
  COALESCE(ex.MISHANDLED_BAGS, 0) AS MISHANDLED_BAGS, COALESCE(ex.SHORT_CONNECT_BAGS, 0) AS SHORT_CONNECT_BAGS,
  COALESCE(ex.SCREENING_HOLDS, 0) AS SCREENING_HOLDS, COALESCE(ex.DELAYED_BAGS, 0) AS DELAYED_BAGS
FROM dep
FULL OUTER JOIN ex ON ex.FLIGHT_DATE = dep.FLIGHT_DATE AND ex.HR = dep.HR AND ex.TERMINAL = dep.TERMINAL
FULL OUTER JOIN ld ON ld.FLIGHT_DATE = COALESCE(dep.FLIGHT_DATE, ex.FLIGHT_DATE) AND ld.HR = COALESCE(dep.HR, ex.HR) AND ld.TERMINAL = COALESCE(dep.TERMINAL, ex.TERMINAL);

-- Belt / zone throughput (scans per zone per hour)
CREATE OR REPLACE DYNAMIC TABLE DT_ZONE_THROUGHPUT
  TARGET_LAG = '1 day' WAREHOUSE = ADAPTIVE_WH REFRESH_MODE = AUTO
AS
SELECT DATE(s.EVENT_TS) AS KPI_DATE, HOUR(s.EVENT_TS) AS HOUR_OF_DAY,
  COALESCE(z.ZONE_ID, 'GATE') AS ZONE_ID, COALESCE(z.ZONE_NAME, 'Aircraft / Gate') AS ZONE_NAME,
  COALESCE(z.ZONE_TYPE, 'AIRCRAFT') AS ZONE_TYPE, z.CAPACITY_PER_HR,
  s.EVENT_TYPE, COUNT(*) AS BAGS_SCANNED
FROM BAG_SCAN_EVENTS s LEFT JOIN BAGGAGE_ZONES z ON z.ZONE_ID = s.ZONE_ID
GROUP BY ALL;

-- ---------------------------------------------------------------------
-- AI SQL: root cause + severity for the free-text incident log
-- ---------------------------------------------------------------------
CREATE OR REPLACE TABLE INCIDENTS_ENRICHED AS
WITH c AS (
  SELECT i.*,
    AI_CLASSIFY(i.DESCRIPTION, ['Weather', 'ATC / Airspace', 'Ground Handling', 'Baggage System', 'Security',
                                'Aircraft Technical', 'Passenger', 'Terminal Infrastructure', 'IT Systems', 'Safety']):labels[0]::STRING AS ROOT_CAUSE,
    AI_COMPLETE(
      model => 'claude-sonnet-4-5',
      prompt => 'You are an airport operations control centre analyst. Rate the operational severity of this incident '
             || '(Low = no flight impact, Medium = single flight / under 15 min, High = multiple flights or a key system degraded, '
             || 'Critical = airport-wide capacity loss) and write a one-sentence impact summary. Incident: ' || i.DESCRIPTION,
      response_format => {'type': 'json', 'schema': {'type': 'object', 'properties': {
          'severity': {'type': 'string', 'enum': ['Low', 'Medium', 'High', 'Critical']},
          'impact_summary': {'type': 'string'}}, 'required': ['severity', 'impact_summary']}}) AS J
  FROM INCIDENTS i
)
SELECT INCIDENT_ID, INCIDENT_TS, LOCATION, REPORTED_BY, DESCRIPTION, ROOT_CAUSE,
  PARSE_JSON(J::STRING):severity::STRING AS SEVERITY, PARSE_JSON(J::STRING):impact_summary::STRING AS IMPACT_SUMMARY
FROM c;


-- >>>>>>>>>>>>>>>>>>>> 04_semantic_views.sql <<<<<<<<<<<<<<<<<<<<
-- =====================================================================
-- SnowPort International (SNW) - 04 Semantic views for Cortex Analyst
-- =====================================================================
USE ROLE SYSADMIN;
USE WAREHOUSE ADAPTIVE_WH;
USE SCHEMA DEMO.AIRPORT;

CREATE OR REPLACE SEMANTIC VIEW SV_FLIGHT_OPS
  TABLES (
    flights AS DEMO.AIRPORT.FLIGHTS PRIMARY KEY (FLIGHT_ID)
      WITH SYNONYMS = ('flight', 'movements', 'departures', 'arrivals')
      COMMENT = 'One row per scheduled flight at SNW (departures and arrivals). Actual times are filled only once the flight has operated.',
    airlines AS DEMO.AIRPORT.AIRLINES PRIMARY KEY (AIRLINE_CODE) COMMENT = 'Airline master data',
    gates AS DEMO.AIRPORT.GATES PRIMARY KEY (GATE_ID) WITH SYNONYMS = ('stands') COMMENT = 'Contact gates (piers A-D) and remote stands R1-R8',
    runways AS DEMO.AIRPORT.RUNWAYS PRIMARY KEY (RUNWAY_ID) COMMENT = 'Two parallel runways',
    delay_codes AS DEMO.AIRPORT.DELAY_CODES PRIMARY KEY (DELAY_CODE) COMMENT = 'IATA-style delay code groups',
    gate_util AS DEMO.AIRPORT.DT_GATE_UTILIZATION PRIMARY KEY (FLIGHT_DATE, HOUR_OF_DAY, GATE_ID)
      COMMENT = 'Minutes each gate was occupied per hour (operated flights only)'
  )
  RELATIONSHIPS (
    flights_airline AS flights (AIRLINE_CODE) REFERENCES airlines,
    flights_gate AS flights (GATE_ID) REFERENCES gates,
    flights_runway AS flights (RUNWAY_ID) REFERENCES runways,
    flights_delay AS flights (DELAY_CODE) REFERENCES delay_codes,
    util_gate AS gate_util (GATE_ID) REFERENCES gates
  )
  FACTS (
    flights.delay_minutes AS DELAY_MIN COMMENT = 'Actual block delay vs schedule in minutes (negative = early). NULL until operated.',
    flights.pax AS PAX_COUNT COMMENT = 'Passengers on board',
    flights.operated_flag AS IFF(ACTUAL_BLOCK_TS IS NOT NULL, 1, 0),
    flights.on_time_flag AS IFF(ACTUAL_BLOCK_TS IS NOT NULL AND DELAY_MIN < 15, 1, 0),
    flights.delayed_flag AS IFF(ACTUAL_BLOCK_TS IS NOT NULL AND DELAY_MIN >= 15, 1, 0),
    flights.cancelled_flag AS IFF(IS_CANCELLED, 1, 0),
    flights.taxi_minutes AS ABS(DATEDIFF(minute, ACTUAL_BLOCK_TS, ACTUAL_RUNWAY_TS)) COMMENT = 'Taxi-out (departures) or taxi-in (arrivals) minutes',
    gate_util.occupied_minutes AS OCCUPIED_MIN
  )
  DIMENSIONS (
    flights.flight_date AS FLIGHT_DATE WITH SYNONYMS = ('date', 'day') COMMENT = 'Operating date. Today is CURRENT_DATE().',
    flights.flight_number AS FLIGHT_NO WITH SYNONYMS = ('flight no', 'flight code'),
    flights.flight_id AS FLIGHT_ID,
    flights.direction AS DIRECTION COMMENT = 'DEP = departure, ARR = arrival',
    flights.flight_status AS STATUS COMMENT = 'SCHEDULED, DELAYED, BOARDING, GATE_CLOSED, TAXI_OUT, TAKEOFF, DEPARTED, APPROACH, TAXI_IN, ON_BLOCK, ARRIVED, CANCELLED',
    flights.aircraft_type AS AIRCRAFT_TYPE,
    flights.body_type AS BODY COMMENT = 'NARROW or WIDE body',
    flights.terminal AS TERMINAL WITH SYNONYMS = ('terminal building'),
    flights.pier AS PIER COMMENT = 'Pier A, B (T1), C, D (T2) or REMOTE',
    flights.flight_gate AS GATE_ID WITH SYNONYMS = ('gate'),
    flights.flight_runway AS RUNWAY_ID,
    flights.other_airport AS OTHER_AIRPORT WITH SYNONYMS = ('destination', 'origin', 'route') COMMENT = 'Destination for departures, origin for arrivals (IATA code)',
    flights.scheduled_time AS SCHED_TS,
    flights.scheduled_hour AS HOUR(SCHED_TS) COMMENT = 'Hour of day of scheduled time (0-23)',
    flights.estimated_time AS EST_TS,
    flights.actual_block_time AS ACTUAL_BLOCK_TS COMMENT = 'Off-block (DEP) or on-block (ARR) time',
    flights.delay_code AS DELAY_CODE COMMENT = 'Primary delay code when delay >= 15 min',
    flights.is_cancelled AS IS_CANCELLED,
    airlines.airline_code AS AIRLINE_CODE,
    airlines.airline_name AS AIRLINE_NAME WITH SYNONYMS = ('carrier', 'airline'),
    airlines.alliance AS ALLIANCE,
    gates.gate_type AS GATE_TYPE COMMENT = 'CONTACT or REMOTE',
    gates.gate_max_body AS MAX_BODY,
    runways.runway_designator AS DESIGNATOR,
    runways.runway_primary_use AS PRIMARY_USE,
    delay_codes.delay_category AS CATEGORY WITH SYNONYMS = ('delay reason', 'delay cause'),
    delay_codes.delay_description AS DESCRIPTION,
    gate_util.util_date AS FLIGHT_DATE,
    gate_util.util_hour AS HOUR_OF_DAY,
    gate_util.util_gate AS GATE_ID,
    gate_util.util_pier AS PIER,
    gate_util.util_terminal AS TERMINAL
  )
  METRICS (
    flights.total_flights AS COUNT(flights.flight_id) COMMENT = 'Scheduled flights incl. cancelled and not yet operated',
    flights.operated_flights AS SUM(flights.operated_flag),
    flights.on_time_flights AS SUM(flights.on_time_flag),
    flights.delayed_flights AS SUM(flights.delayed_flag) COMMENT = 'Operated flights delayed 15+ minutes',
    flights.cancelled_flights AS SUM(flights.cancelled_flag),
    flights.otp_pct AS ROUND(100 * SUM(flights.on_time_flag) / NULLIF(SUM(flights.operated_flag), 0), 1)
      WITH SYNONYMS = ('OTP', 'on-time performance', 'punctuality')
      COMMENT = 'On-time performance % = operated flights within 15 min of schedule / operated flights',
    flights.avg_delay_minutes AS ROUND(AVG(GREATEST(flights.delay_minutes, 0)), 1) COMMENT = 'Average delay (early counts as 0) over operated flights',
    flights.total_delay_minutes AS SUM(GREATEST(flights.delay_minutes, 0)),
    flights.total_pax AS SUM(flights.pax) WITH SYNONYMS = ('passengers'),
    flights.avg_taxi_minutes AS ROUND(AVG(flights.taxi_minutes), 1),
    gate_util.gate_occupied_hours AS ROUND(SUM(gate_util.occupied_minutes) / 60, 1),
    gate_util.gate_utilization_pct AS ROUND(100 * SUM(gate_util.occupied_minutes) / NULLIF(COUNT(DISTINCT gate_util.util_gate || TO_CHAR(gate_util.util_date)) * 1140, 0), 1)
      COMMENT = 'Share of the 19h operating day (05:00-24:00) that gates were occupied'
  )
  COMMENT = 'SnowPort International (SNW) flight operations: OTP, delays, cancellations, gate and runway usage'
  AI_SQL_GENERATION 'Today is CURRENT_DATE(); "this morning" means scheduled hour 5-11 today. OTP must only consider operated flights (actual block time not null) and excludes cancellations. When asked about delay causes, group delayed flights by delay category. Round percentages to 1 decimal.'
  AI_VERIFIED_QUERIES (
    otp_by_day AS (
      QUESTION 'What is the OTP by day for the last 7 days?'
      ONBOARDING_QUESTION TRUE
      SQL 'SELECT * FROM SEMANTIC_VIEW(DEMO.AIRPORT.SV_FLIGHT_OPS METRICS flights.otp_pct, flights.operated_flights DIMENSIONS flights.flight_date WHERE flights.flight_date >= DATEADD(day, -7, CURRENT_DATE())) ORDER BY flight_date'
    ),
    delay_causes_today AS (
      QUESTION 'What were the main delay causes today?'
      ONBOARDING_QUESTION TRUE
      SQL 'SELECT * FROM SEMANTIC_VIEW(DEMO.AIRPORT.SV_FLIGHT_OPS METRICS flights.delayed_flights, flights.avg_delay_minutes DIMENSIONS delay_codes.delay_category WHERE flights.flight_date = CURRENT_DATE() AND delay_codes.delay_category IS NOT NULL) ORDER BY delayed_flights DESC'
    )
  );

CREATE OR REPLACE SEMANTIC VIEW SV_BAGGAGE
  TABLES (
    bag_kpis AS DEMO.AIRPORT.DT_BAG_KPIS PRIMARY KEY (KPI_DATE, HOUR_OF_DAY, TERMINAL)
      COMMENT = 'Hourly baggage KPIs per terminal: departing pax, bags loaded, transfers, mishandled bags, screening holds',
    zone_tp AS DEMO.AIRPORT.DT_ZONE_THROUGHPUT PRIMARY KEY (KPI_DATE, HOUR_OF_DAY, ZONE_ID, EVENT_TYPE)
      WITH SYNONYMS = ('belt throughput', 'zone throughput', 'scans')
      COMMENT = 'Bag scans per baggage zone (check-in, screening, sorter, make-up, reclaim belts) per hour',
    bags AS DEMO.AIRPORT.BAGS PRIMARY KEY (BAG_TAG) WITH SYNONYMS = ('baggage', 'luggage') COMMENT = 'One row per bag tag',
    exceptions AS DEMO.AIRPORT.BAG_EXCEPTIONS PRIMARY KEY (EXCEPTION_ID)
      COMMENT = 'Bag exceptions: MISHANDLED, SHORT_CONNECT, SCREENING_HOLD, DELAYED'
  )
  RELATIONSHIPS (
    exception_bag AS exceptions (BAG_TAG) REFERENCES bags
  )
  FACTS (
    bag_kpis.dep_pax_f AS DEP_PAX,
    bag_kpis.mishandled_f AS MISHANDLED_BAGS,
    bag_kpis.short_connect_f AS SHORT_CONNECT_BAGS,
    bag_kpis.screening_holds_f AS SCREENING_HOLDS,
    bag_kpis.delayed_f AS DELAYED_BAGS,
    bag_kpis.loaded_f AS BAGS_LOADED,
    bag_kpis.transfer_loaded_f AS TRANSFER_BAGS_LOADED,
    bag_kpis.avg_connect_f AS AVG_CONNECT_MIN,
    zone_tp.scans_f AS BAGS_SCANNED,
    zone_tp.capacity_f AS CAPACITY_PER_HR,
    bags.connect_minutes AS CONNECT_MIN COMMENT = 'Minutes between inbound on-block and outbound off-block (transfer bags)',
    bags.weight_kg AS WEIGHT_KG,
    bags.transfer_flag AS IFF(IS_TRANSFER, 1, 0)
  )
  DIMENSIONS (
    bag_kpis.kpi_date AS KPI_DATE WITH SYNONYMS = ('date', 'day'),
    bag_kpis.kpi_hour AS HOUR_OF_DAY,
    bag_kpis.kpi_terminal AS TERMINAL,
    zone_tp.zone_date AS KPI_DATE,
    zone_tp.zone_hour AS HOUR_OF_DAY,
    zone_tp.zone_id AS ZONE_ID COMMENT = 'CHK_T1/T2, SCR_T1/T2, SORTER, MU_A-D, RC1-RC8 reclaim belts, GATE',
    zone_tp.zone_name AS ZONE_NAME WITH SYNONYMS = ('belt', 'carousel'),
    zone_tp.zone_type AS ZONE_TYPE COMMENT = 'CHECKIN, SCREENING, SORTER, MAKEUP, RECLAIM, AIRCRAFT',
    zone_tp.scan_event_type AS EVENT_TYPE,
    bags.bag_tag AS BAG_TAG,
    bags.bag_type AS BAG_TYPE COMMENT = 'LOCAL (originating), TRANSFER, ARRIVAL (terminating)',
    bags.is_transfer AS IS_TRANSFER,
    bags.bag_priority AS PRIORITY,
    bags.bag_date AS FLIGHT_DATE,
    bags.outbound_flight_id AS OUTBOUND_FLIGHT_ID,
    bags.inbound_flight_id AS INBOUND_FLIGHT_ID,
    exceptions.exception_type AS EXCEPTION_TYPE,
    exceptions.exception_status AS STATUS,
    exceptions.exception_date AS DATE(EXCEPTION_TS),
    exceptions.exception_zone AS ZONE_ID
  )
  METRICS (
    bag_kpis.departing_pax AS SUM(bag_kpis.dep_pax_f),
    bag_kpis.total_mishandled_bags AS SUM(bag_kpis.mishandled_f),
    bag_kpis.mishandled_per_1000_pax AS ROUND(1000 * SUM(bag_kpis.mishandled_f) / NULLIF(SUM(bag_kpis.dep_pax_f), 0), 2)
      WITH SYNONYMS = ('mishandling rate', 'MBR', 'mishandled bag rate')
      COMMENT = 'Mishandled bags (MISHANDLED + SHORT_CONNECT) per 1,000 departing passengers. Target < 5.0',
    bag_kpis.total_short_connect_bags AS SUM(bag_kpis.short_connect_f),
    bag_kpis.total_screening_holds AS SUM(bag_kpis.screening_holds_f),
    bag_kpis.total_delayed_bags AS SUM(bag_kpis.delayed_f),
    bag_kpis.total_bags_loaded AS SUM(bag_kpis.loaded_f),
    bag_kpis.total_transfer_bags_loaded AS SUM(bag_kpis.transfer_loaded_f),
    bag_kpis.transfer_share_pct AS ROUND(100 * SUM(bag_kpis.transfer_loaded_f) / NULLIF(SUM(bag_kpis.loaded_f), 0), 1),
    bag_kpis.avg_connection_minutes AS ROUND(AVG(bag_kpis.avg_connect_f), 1),
    zone_tp.total_bags_scanned AS SUM(zone_tp.scans_f) WITH SYNONYMS = ('throughput'),
    zone_tp.avg_bags_per_hour AS ROUND(SUM(zone_tp.scans_f) / NULLIF(COUNT(DISTINCT TO_CHAR(zone_tp.zone_date) || '-' || zone_tp.zone_hour), 0), 0)
      COMMENT = 'Average hourly throughput of a zone / belt',
    bags.bag_count AS COUNT(bags.bag_tag),
    bags.transfer_bag_count AS SUM(bags.transfer_flag),
    bags.avg_bag_connect_minutes AS ROUND(AVG(bags.connect_minutes), 1),
    exceptions.exception_count AS COUNT(exceptions.exception_type)
  )
  COMMENT = 'SnowPort International (SNW) baggage performance: mishandling rate, transfer connections, belt and zone throughput'
  AI_SQL_GENERATION 'Today is CURRENT_DATE(). Mishandling rate is always per 1,000 departing passengers using mishandled_per_1000_pax. For reclaim belt questions filter zone_type = RECLAIM; for sorter use zone_id = SORTER. Short-connect means transfer connection under 45 minutes.'
  AI_VERIFIED_QUERIES (
    mbr_by_day AS (
      QUESTION 'What is the mishandled bag rate per 1000 passengers by day?'
      ONBOARDING_QUESTION TRUE
      SQL 'SELECT * FROM SEMANTIC_VIEW(DEMO.AIRPORT.SV_BAGGAGE METRICS bag_kpis.mishandled_per_1000_pax, bag_kpis.total_mishandled_bags DIMENSIONS bag_kpis.kpi_date) ORDER BY kpi_date'
    ),
    reclaim_throughput AS (
      QUESTION 'What is the average hourly throughput of each reclaim belt?'
      SQL 'SELECT * FROM SEMANTIC_VIEW(DEMO.AIRPORT.SV_BAGGAGE METRICS zone_tp.avg_bags_per_hour DIMENSIONS zone_tp.zone_id, zone_tp.zone_name WHERE zone_tp.zone_type = ''RECLAIM'') ORDER BY zone_id'
    )
  );


-- >>>>>>>>>>>>>>>>>>>> 05_search.sql <<<<<<<<<<<<<<<<<<<<
-- =====================================================================
-- SnowPort International (SNW) - 05 Cortex Search over SOPs + incident log
-- =====================================================================
USE ROLE SYSADMIN;
USE WAREHOUSE ADAPTIVE_WH;
USE SCHEMA DEMO.AIRPORT;

CREATE OR REPLACE VIEW V_OPS_KNOWLEDGE AS
SELECT SOP_ID AS DOC_ID, 'SOP' AS DOC_TYPE, TITLE, CATEGORY, NULL::TIMESTAMP_NTZ AS DOC_TS, NULL AS LOCATION,
       NULL AS SEVERITY, NULL AS ROOT_CAUSE,
       TITLE || '. ' || BODY AS CONTENT
FROM SOPS
UNION ALL
SELECT INCIDENT_ID, 'INCIDENT', LEFT(IMPACT_SUMMARY, 120), ROOT_CAUSE, INCIDENT_TS, LOCATION, SEVERITY, ROOT_CAUSE,
       'Incident ' || INCIDENT_ID || ' at ' || LOCATION || ' on ' || TO_CHAR(INCIDENT_TS, 'YYYY-MM-DD HH24:MI')
       || ' (severity ' || SEVERITY || ', root cause ' || ROOT_CAUSE || ', reported by ' || REPORTED_BY || '): ' || DESCRIPTION
FROM INCIDENTS_ENRICHED;  -- today's log only contains entries up to the 09:30 replay start

CREATE OR REPLACE CORTEX SEARCH SERVICE CSS_OPS_KNOWLEDGE
  ON CONTENT
  ATTRIBUTES DOC_TYPE, CATEGORY, LOCATION, SEVERITY, ROOT_CAUSE
  WAREHOUSE = ADAPTIVE_WH
  TARGET_LAG = '1 hour'
  COMMENT = 'SNW standard operating procedures and free-text ops incident log'
AS SELECT DOC_ID, DOC_TYPE, TITLE, CATEGORY, DOC_TS, LOCATION, SEVERITY, ROOT_CAUSE, CONTENT FROM V_OPS_KNOWLEDGE;


-- >>>>>>>>>>>>>>>>>>>> 06_agent.sql <<<<<<<<<<<<<<<<<<<<
-- =====================================================================
-- SnowPort International (SNW) - 06 Write-back tools + AIRPORT_OPS_AGENT
-- =====================================================================
USE ROLE SYSADMIN;
USE WAREHOUSE ADAPTIVE_WH;
USE SCHEMA DEMO.AIRPORT;

-- ---------------------------------------------------------------------
-- Live occupancy + at-risk transfer bags (relative to the replay clock)
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW V_GATE_OCCUPANCY AS
SELECT f.FLIGHT_ID, f.FLIGHT_NO, f.DIRECTION, f.GATE_ID, f.BODY, f.SCHED_TS, f.EST_TS, f.STATUS,
  IFF(f.DIRECTION = 'DEP', DATEADD(minute, -45, f.EST_TS), f.EST_TS) AS OCC_FROM,
  IFF(f.DIRECTION = 'DEP', f.EST_TS, DATEADD(minute, 30, f.EST_TS)) AS OCC_TO
FROM FLIGHTS f WHERE f.FLIGHT_DATE = CURRENT_DATE() AND NOT f.IS_CANCELLED;

CREATE OR REPLACE VIEW V_AT_RISK_BAGS AS
WITH clk AS (SELECT MAX(SIM_TS) AS T FROM REPLAY_CLOCK),
last_scan AS (
  SELECT s.BAG_TAG, s.EVENT_TYPE, s.ZONE_ID, s.EVENT_TS
  FROM BAG_SCAN_EVENTS s WHERE s.EVENT_TS >= CURRENT_DATE()
  QUALIFY ROW_NUMBER() OVER (PARTITION BY s.BAG_TAG ORDER BY s.EVENT_TS DESC) = 1
)
SELECT b.BAG_TAG, b.PRIORITY, b.CONNECT_MIN,
  fi.FLIGHT_NO AS INBOUND_FLIGHT, fi.EST_TS AS INBOUND_EST, fi.STATUS AS INBOUND_STATUS, fi.GATE_ID AS INBOUND_GATE,
  fo.FLIGHT_NO AS OUTBOUND_FLIGHT, fo.FLIGHT_ID AS OUTBOUND_FLIGHT_ID, fo.DESTINATION, fo.EST_TS AS OUTBOUND_EST, fo.GATE_ID AS OUTBOUND_GATE,
  COALESCE(ls.EVENT_TYPE, 'NOT_YET_UNLOADED') AS LAST_EVENT, ls.ZONE_ID AS LAST_ZONE, ls.EVENT_TS AS LAST_EVENT_TS,
  DATEDIFF(minute, clk.T, fo.EST_TS) AS MINUTES_TO_DEPARTURE,
  CASE COALESCE(ls.EVENT_TYPE, 'NOT_YET_UNLOADED')
    WHEN 'NOT_YET_UNLOADED' THEN GREATEST(DATEDIFF(minute, clk.T, fi.EST_TS), 0) + 30
    WHEN 'UNLOAD' THEN 22 WHEN 'SORTER' THEN 10 WHEN 'MAKEUP' THEN 4 ELSE 0 END AS MINUTES_NEEDED,
  DATEDIFF(minute, clk.T, fo.EST_TS) - MINUTES_NEEDED AS SLACK_MIN,
  CASE WHEN SLACK_MIN < 5 THEN 'HIGH' WHEN SLACK_MIN < 15 THEN 'MEDIUM' ELSE 'LOW' END AS RISK_LEVEL,
  ex.STATUS AS EXCEPTION_STATUS
FROM BAGS b
CROSS JOIN clk
JOIN FLIGHTS fo ON fo.FLIGHT_ID = b.OUTBOUND_FLIGHT_ID
JOIN FLIGHTS fi ON fi.FLIGHT_ID = b.INBOUND_FLIGHT_ID
LEFT JOIN last_scan ls ON ls.BAG_TAG = b.BAG_TAG
LEFT JOIN (SELECT BAG_TAG, MAX(STATUS) AS STATUS FROM BAG_EXCEPTIONS GROUP BY 1) ex ON ex.BAG_TAG = b.BAG_TAG
WHERE b.IS_TRANSFER AND b.FLIGHT_DATE = CURRENT_DATE() AND NOT fo.IS_CANCELLED
  AND fo.EST_TS BETWEEN clk.T AND DATEADD(minute, 120, clk.T)
  AND COALESCE(ls.EVENT_TYPE, 'NOT_YET_UNLOADED') <> 'LOADED'
  AND COALESCE(ex.STATUS, '') <> 'REBOOKED';

-- ---------------------------------------------------------------------
-- REASSIGN_GATE: move a flight (today) to another gate after validation
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE REASSIGN_GATE(FLIGHT_NO STRING, NEW_GATE STRING, REASON STRING DEFAULT 'Ops copilot reassignment')
RETURNS STRING LANGUAGE SQL EXECUTE AS OWNER AS
$$
DECLARE
  fid STRING; old_gate STRING; body STRING; occ_from TIMESTAMP_NTZ; occ_to TIMESTAMP_NTZ;
  max_body STRING; n_gate INT; n_conf INT; conf_list STRING; free_list STRING;
BEGIN
  SELECT MAX(FLIGHT_ID), MAX(GATE_ID), MAX(BODY), MAX(OCC_FROM), MAX(OCC_TO)
    INTO :fid, :old_gate, :body, :occ_from, :occ_to
    FROM V_GATE_OCCUPANCY WHERE FLIGHT_NO = UPPER(TRIM(:FLIGHT_NO));
  IF (fid IS NULL) THEN
    RETURN OBJECT_CONSTRUCT('status', 'ERROR', 'message', 'Flight ' || :FLIGHT_NO || ' not found for today (or cancelled).')::STRING;
  END IF;
  SELECT COUNT(*), MAX(MAX_BODY) INTO :n_gate, :max_body FROM GATES WHERE GATE_ID = UPPER(TRIM(:NEW_GATE));
  IF (n_gate = 0) THEN
    RETURN OBJECT_CONSTRUCT('status', 'ERROR', 'message', 'Gate ' || :NEW_GATE || ' does not exist.')::STRING;
  END IF;
  IF (old_gate = UPPER(TRIM(:NEW_GATE))) THEN
    RETURN OBJECT_CONSTRUCT('status', 'NO_CHANGE', 'message', :FLIGHT_NO || ' is already on gate ' || :old_gate)::STRING;
  END IF;
  IF (body = 'WIDE' AND max_body = 'NARROW') THEN
    RETURN OBJECT_CONSTRUCT('status', 'REJECTED', 'message', 'Gate ' || :NEW_GATE || ' cannot take widebody aircraft (SOP-OPS-001).')::STRING;
  END IF;
  SELECT COUNT(*), LISTAGG(FLIGHT_NO || ' ' || TO_CHAR(OCC_FROM, 'HH24:MI') || '-' || TO_CHAR(OCC_TO, 'HH24:MI'), ', ')
    INTO :n_conf, :conf_list
    FROM V_GATE_OCCUPANCY
    WHERE GATE_ID = UPPER(TRIM(:NEW_GATE)) AND FLIGHT_ID <> :fid AND OCC_FROM < :occ_to AND OCC_TO > :occ_from;
  IF (n_conf > 0) THEN
    SELECT LISTAGG(GATE_ID, ', ') WITHIN GROUP (ORDER BY GATE_ID) INTO :free_list FROM (
      SELECT g.GATE_ID FROM GATES g
      WHERE (:body = 'NARROW' OR g.MAX_BODY = 'WIDE') AND g.GATE_ID <> :old_gate
        AND NOT EXISTS (SELECT 1 FROM V_GATE_OCCUPANCY o WHERE o.GATE_ID = g.GATE_ID AND o.OCC_FROM < :occ_to AND o.OCC_TO > :occ_from)
      LIMIT 6);
    RETURN OBJECT_CONSTRUCT('status', 'CONFLICT', 'message', 'Gate ' || :NEW_GATE || ' is occupied by ' || :conf_list,
                            'free_gates_in_window', :free_list)::STRING;
  END IF;

  BEGIN TRANSACTION;
  UPDATE FLIGHTS f SET GATE_ID = g.GATE_ID, TERMINAL = g.TERMINAL, PIER = g.PIER
    FROM GATES g WHERE g.GATE_ID = UPPER(TRIM(:NEW_GATE)) AND f.FLIGHT_ID = :fid;
  UPDATE GATE_ASSIGNMENTS SET IS_CURRENT = FALSE WHERE FLIGHT_ID = :fid AND IS_CURRENT;
  INSERT INTO GATE_ASSIGNMENTS (ASSIGNMENT_ID, FLIGHT_ID, GATE_ID, FROM_TS, TO_TS, ASSIGNED_BY, ASSIGNED_AT, IS_CURRENT)
    SELECT UUID_STRING(), :fid, UPPER(TRIM(:NEW_GATE)), :occ_from, :occ_to, 'OPS_COPILOT', MAX(SIM_TS), TRUE FROM REPLAY_CLOCK;
  INSERT INTO ACTIONS_LOG (ACTION_TYPE, TARGET, OLD_VALUE, NEW_VALUE, REASON, ACTOR)
    VALUES ('REASSIGN_GATE', :FLIGHT_NO, :old_gate, UPPER(TRIM(:NEW_GATE)), :REASON, CURRENT_USER());
  COMMIT;
  RETURN OBJECT_CONSTRUCT('status', 'OK', 'message', :FLIGHT_NO || ' moved from ' || :old_gate || ' to ' || UPPER(TRIM(:NEW_GATE)),
                          'occupancy_window', TO_CHAR(:occ_from, 'HH24:MI') || '-' || TO_CHAR(:occ_to, 'HH24:MI'))::STRING;
END;
$$;

-- ---------------------------------------------------------------------
-- REBOOK_BAG: rebook a bag onto a later flight (default: next flight to
-- the same destination departing >= 45 min after the replay clock)
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE REBOOK_BAG(BAG_TAG STRING, NEW_FLIGHT_NO STRING DEFAULT NULL, REASON STRING DEFAULT 'Ops copilot rebooking')
RETURNS STRING LANGUAGE SQL EXECUTE AS OWNER AS
$$
DECLARE
  tag STRING; old_fid STRING; old_fno STRING; dest STRING; new_fid STRING; new_fno STRING; new_est TIMESTAMP_NTZ;
  t TIMESTAMP_NTZ; n_exc INT;
BEGIN
  SELECT MAX(SIM_TS) INTO :t FROM REPLAY_CLOCK;
  SELECT MAX(b.BAG_TAG), MAX(b.OUTBOUND_FLIGHT_ID), MAX(f.FLIGHT_NO), MAX(f.DESTINATION)
    INTO :tag, :old_fid, :old_fno, :dest
    FROM BAGS b JOIN FLIGHTS f ON f.FLIGHT_ID = b.OUTBOUND_FLIGHT_ID
    WHERE b.BAG_TAG = TRIM(:BAG_TAG);
  IF (tag IS NULL) THEN
    RETURN OBJECT_CONSTRUCT('status', 'ERROR', 'message', 'Bag ' || :BAG_TAG || ' not found or has no outbound flight.')::STRING;
  END IF;
  IF (NEW_FLIGHT_NO IS NULL OR TRIM(NEW_FLIGHT_NO) = '') THEN
    SELECT FLIGHT_ID, FLIGHT_NO, EST_TS INTO :new_fid, :new_fno, :new_est FROM FLIGHTS
      WHERE DIRECTION = 'DEP' AND DESTINATION = :dest AND NOT IS_CANCELLED AND FLIGHT_ID <> :old_fid
        AND FLIGHT_DATE = CURRENT_DATE() AND EST_TS >= DATEADD(minute, 45, :t)
      ORDER BY EST_TS LIMIT 1;
  ELSE
    SELECT MAX(FLIGHT_ID), MAX(FLIGHT_NO), MAX(EST_TS) INTO :new_fid, :new_fno, :new_est FROM FLIGHTS
      WHERE FLIGHT_NO = UPPER(TRIM(:NEW_FLIGHT_NO)) AND DIRECTION = 'DEP' AND FLIGHT_DATE = CURRENT_DATE() AND NOT IS_CANCELLED;
  END IF;
  IF (new_fid IS NULL) THEN
    RETURN OBJECT_CONSTRUCT('status', 'ERROR', 'message', 'No suitable later departure found to ' || :dest || ' today.')::STRING;
  END IF;

  BEGIN TRANSACTION;
  UPDATE BAGS SET OUTBOUND_FLIGHT_ID = :new_fid WHERE BAG_TAG = :tag;
  SELECT COUNT(*) INTO :n_exc FROM BAG_EXCEPTIONS WHERE BAG_TAG = :tag;
  IF (n_exc > 0) THEN
    UPDATE BAG_EXCEPTIONS SET STATUS = 'REBOOKED', REBOOKED_FLIGHT_ID = :new_fid WHERE BAG_TAG = :tag;
  ELSE
    INSERT INTO BAG_EXCEPTIONS VALUES (UUID_STRING(), :tag, :old_fid, 'SHORT_CONNECT', :t, NULL, 'REBOOKED', :new_fid, :REASON);
  END IF;
  -- prevent the original plan from later re-raising an OPEN exception for this bag
  DELETE FROM BAG_EXCEPTIONS_PLAN WHERE BAG_TAG = :tag;
  INSERT INTO ACTIONS_LOG (ACTION_TYPE, TARGET, OLD_VALUE, NEW_VALUE, REASON, ACTOR)
    VALUES ('REBOOK_BAG', :tag, :old_fno, :new_fno, :REASON, CURRENT_USER());
  COMMIT;
  RETURN OBJECT_CONSTRUCT('status', 'OK', 'message', 'Bag ' || :tag || ' rebooked from ' || :old_fno || ' to ' || :new_fno || ' (' || :dest || ', ETD ' || TO_CHAR(:new_est, 'HH24:MI') || ')')::STRING;
END;
$$;

-- Read-only live tool: at-risk transfer bags right now
CREATE OR REPLACE PROCEDURE GET_AT_RISK_BAGS(MIN_RISK STRING DEFAULT 'MEDIUM')
RETURNS STRING LANGUAGE SQL EXECUTE AS OWNER AS
$$
DECLARE res STRING;
BEGIN
  SELECT ARRAY_AGG(OBJECT_CONSTRUCT('bag_tag', BAG_TAG, 'priority', PRIORITY, 'inbound', INBOUND_FLIGHT, 'outbound', OUTBOUND_FLIGHT,
           'destination', DESTINATION, 'outbound_etd', TO_CHAR(OUTBOUND_EST, 'HH24:MI'), 'last_event', LAST_EVENT,
           'minutes_to_departure', MINUTES_TO_DEPARTURE, 'slack_min', SLACK_MIN, 'risk', RISK_LEVEL))
           WITHIN GROUP (ORDER BY SLACK_MIN)::STRING INTO :res
  FROM (SELECT * FROM V_AT_RISK_BAGS
        WHERE RISK_LEVEL IN ('HIGH') OR (UPPER(:MIN_RISK) IN ('MEDIUM', 'LOW') AND RISK_LEVEL = 'MEDIUM')
        ORDER BY SLACK_MIN LIMIT 25);
  RETURN OBJECT_CONSTRUCT('as_of', (SELECT TO_CHAR(MAX(SIM_TS), 'YYYY-MM-DD HH24:MI') FROM REPLAY_CLOCK), 'bags', PARSE_JSON(COALESCE(:res, '[]')))::STRING;
END;
$$;

-- ---------------------------------------------------------------------
-- Cortex Agent
-- ---------------------------------------------------------------------
CREATE OR REPLACE AGENT AIRPORT_OPS_AGENT
  COMMENT = 'SnowPort International (SNW) airport operations copilot'
  PROFILE = '{"display_name": "SNW Ops Copilot", "color": "blue"}'
  FROM SPECIFICATION
$$
models:
  orchestration: auto
orchestration:
  budget:
    seconds: 120
    tokens: 32000
instructions:
  system: >
    You are the Ops Copilot for SnowPort International Airport (IATA SNW), supporting the Airport Operations
    Control Centre (AOCC). The airport has terminals T1 (piers A, B) and T2 (piers C, D), remote stands R1-R8,
    runways 09L/27R (RWY1, arrivals) and 09R/27L (RWY2, departures), a central baggage sorter, make-up carousels
    MU_A-MU_D and reclaim belts RC1-RC8. "Today" is the current date; the operation is replayed live, so the
    current operational time is the replay clock returned by get_at_risk_bags (as_of), not wall-clock time.
  orchestration: >
    Use flight_ops_analyst for OTP, delays, delay causes, cancellations, gate and runway usage.
    Use baggage_analyst for mishandling rate (per 1,000 departing passengers), transfer connections, screening holds and belt / zone throughput.
    Use ops_knowledge_search for procedures (SOPs) and for what happened (incident log, root causes, severities) - cite the SOP or incident ID.
    For "why" questions, combine numbers from Analyst with incident context from search.
    Use get_at_risk_bags for live at-risk transfer bags.
    Only call reassign_gate or rebook_bag when the user explicitly asks to perform the action (e.g. "move", "reassign", "rebook").
    If reassign_gate returns CONFLICT, report the conflicting flight and propose the free gates it returned; do not retry automatically.
  response: >
    Be concise and operational, like an AOCC duty manager briefing. Lead with the answer and key numbers,
    then 2-4 bullet points. Use local times (HH:MM). When an action was executed, confirm exactly what changed.
  sample_questions:
    - question: "Why was OTP so low this morning?"
    - question: "What is the mishandled bag rate per 1,000 passengers by day this week?"
    - question: "Which transfer bags are at risk right now?"
    - question: "What is the SOP for a short-connect transfer bag?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: flight_ops_analyst
      description: "Flight operations at SNW: on-time performance (OTP), delay minutes and delay causes, cancellations, flights by airline/terminal/pier/gate/hour, gate utilization, runway usage and taxi times."
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: baggage_analyst
      description: "Baggage performance at SNW: mishandled bags per 1,000 departing passengers, short-connect transfer bags, transfer connection times, screening holds, delayed bags, bags loaded, and throughput per baggage zone and reclaim belt."
  - tool_spec:
      type: cortex_search
      name: ops_knowledge_search
      description: "Standard operating procedures (gate conflicts, LVP, short-connect bags, sorter failure, reclaim belt failure, security queues, etc.) and the free-text AOCC incident log enriched with AI root cause and severity."
  - tool_spec:
      type: generic
      name: get_at_risk_bags
      description: "Returns live transfer bags at risk of missing their outbound flight at the current replay time, with slack minutes and risk level (HIGH / MEDIUM)."
      input_schema:
        type: object
        properties:
          min_risk:
            type: string
            description: "HIGH for only high-risk bags, MEDIUM (default) for high and medium."
        required: []
  - tool_spec:
      type: generic
      name: reassign_gate
      description: "WRITE ACTION. Reassigns today's flight to a different gate after checking that the gate exists, fits the aircraft body type and is free during the flight's gate occupancy window. Logs to ACTIONS_LOG. Returns OK, CONFLICT (with free alternatives), REJECTED or ERROR."
      input_schema:
        type: object
        properties:
          flight_no:
            type: string
            description: "Flight number, e.g. SN137"
          new_gate:
            type: string
            description: "Target gate ID, e.g. B4 or R2"
          reason:
            type: string
            description: "Short reason for the reassignment"
        required: [flight_no, new_gate]
  - tool_spec:
      type: generic
      name: rebook_bag
      description: "WRITE ACTION. Rebooks a bag (11-digit bag tag starting with 0) onto a later departure. If new_flight_no is omitted, picks the next departure to the same destination at least 45 minutes after the current replay time. Updates the bag, marks the exception REBOOKED and logs to ACTIONS_LOG."
      input_schema:
        type: object
        properties:
          bag_tag:
            type: string
            description: "Bag tag number, e.g. 03963395628"
          new_flight_no:
            type: string
            description: "Optional target flight number"
          reason:
            type: string
            description: "Short reason for the rebooking"
        required: [bag_tag]
tool_resources:
  flight_ops_analyst:
    semantic_view: DEMO.AIRPORT.SV_FLIGHT_OPS
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
      query_timeout: 120
  baggage_analyst:
    semantic_view: DEMO.AIRPORT.SV_BAGGAGE
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
      query_timeout: 120
  ops_knowledge_search:
    search_service: DEMO.AIRPORT.CSS_OPS_KNOWLEDGE
    max_results: 6
    title_column: TITLE
    id_column: DOC_ID
  get_at_risk_bags:
    type: procedure
    identifier: DEMO.AIRPORT.GET_AT_RISK_BAGS
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
      query_timeout: 60
  reassign_gate:
    type: procedure
    identifier: DEMO.AIRPORT.REASSIGN_GATE
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
      query_timeout: 60
  rebook_bag:
    type: procedure
    identifier: DEMO.AIRPORT.REBOOK_BAG
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
      query_timeout: 60
$$;
