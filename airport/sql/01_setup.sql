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
