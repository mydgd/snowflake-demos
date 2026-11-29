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
