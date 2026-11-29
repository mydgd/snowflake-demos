-- Snow Factory manufacturing demo — 02: SAP PP production confirmations (AFRU) and production orders (AFKO)
-- Line x material x day, 2024-01-01 .. yesterday (Sundays off).
-- planned qty (MRP demand) = base x trend x season x day factor (Saturday, holidays, Bayram, shutdown) x noise
-- OEE drivers per line-day: unplanned downtime, performance (speed loss), scrap rate.
-- Planted stories: line 2 (Bursa Stamping) rising downtime last 60 days; line 7 (Izmir Machining) scrap spike last 30 days;
--                  line 11 (Ankara Stamping) extra downtime last 30 days. IoT telemetry (03) shows the matching machine degradation.

CREATE OR REPLACE TABLE DEMO.MANUFACTURING.SAP_AFRU COMMENT='SAP production order confirmations (AFRU), daily per line and material' AS
WITH lm AS (
 SELECT c.LINE_ID, c.WERKS, c.ARBPL, m.MATERIAL_ID, m.MATNR, m.CYCLE_TIME_SEC, m.STD_COST, m.STPRS_SALES,
  1150*60/(m.CYCLE_TIME_SEC*8) * p.PLANT_FACTOR * (0.7 + MOD(m.MATERIAL_ID*7 + c.LINE_ID*3, 7)/10) AS base_qty
 FROM DEMO.MANUFACTURING.SAP_CRHD c JOIN DEMO.MANUFACTURING.SAP_T001W p USING(WERKS)
 JOIN DEMO.MANUFACTURING.SAP_MARA m ON m.LINE_TYPE = c.LINE_TYPE),
ld AS (
 SELECT c.LINE_ID, k.DATE_DAY,
  CASE WHEN k.IS_SHUTDOWN THEN 0.1 WHEN k.HOLIDAY LIKE '%Bayram' THEN 0.05 WHEN k.HOLIDAY IS NOT NULL THEN 0.3
       WHEN k.DOW=7 THEN 0 WHEN k.DOW=6 THEN 0.4 ELSE 1 END AS day_factor,
  (1 + 0.08*DATEDIFF(day,'2024-01-01',k.DATE_DAY)/365) * (1 + 0.10*COS((DAYOFYEAR(k.DATE_DAY)-45)/365*2*PI()) + IFF(k.MON IN (10,11),0.08,0)) AS season_trend,
  LEAST(0.6, 0.04 + UNIFORM(0,60,RANDOM())/1000 + IFF(UNIFORM(1,100,RANDOM())<=3, UNIFORM(15,40,RANDOM())/100, 0)
   + IFF(c.LINE_ID=2 AND k.DATE_DAY >= DATEADD(day,-60,CURRENT_DATE()), 0.06 + 0.12*DATEDIFF(day,DATEADD(day,-60,CURRENT_DATE()),k.DATE_DAY)/60, 0)
   + IFF(c.LINE_ID=11 AND k.DATE_DAY >= DATEADD(day,-30,CURRENT_DATE()), 0.06, 0)) AS downtime_frac,
  0.86 + UNIFORM(0,10,RANDOM())/100 - IFF(c.LINE_ID=2 AND k.DATE_DAY >= DATEADD(day,-60,CURRENT_DATE()), 0.05, 0) AS perf,
  0.008 + UNIFORM(0,12,RANDOM())/1000 + IFF(UNIFORM(1,100,RANDOM())<=2, 0.03, 0)
   + IFF(c.LINE_ID=7 AND k.DATE_DAY >= DATEADD(day,-30,CURRENT_DATE()), 0.03 + UNIFORM(0,15,RANDOM())/1000, 0) AS scrap_rate
 FROM DEMO.MANUFACTURING.SAP_CRHD c
 JOIN DEMO.MANUFACTURING.CALENDAR k ON k.DATE_DAY BETWEEN '2024-01-01' AND DATEADD(day,-1,CURRENT_DATE())),
q AS (
 SELECT ld.DATE_DAY, lm.*, ld.downtime_frac, ld.perf, ld.scrap_rate,
  ROUND(lm.base_qty * ld.season_trend * ld.day_factor * (0.85 + UNIFORM(0,30,RANDOM())/100)) AS planned_qty
 FROM lm JOIN ld USING(LINE_ID) WHERE ld.day_factor > 0),
r AS (
 SELECT q.*, q.planned_qty*q.CYCLE_TIME_SEC/60/0.88 AS planned_min FROM q WHERE planned_qty > 0),
s AS (
 SELECT r.*, r.planned_min*r.downtime_frac AS downtime_min, r.planned_min*(1-r.downtime_frac) AS run_min,
  FLOOR(r.planned_min*(1-r.downtime_frac)*60/r.CYCLE_TIME_SEC*r.perf) AS produced FROM r)
SELECT ROW_NUMBER() OVER (ORDER BY DATE_DAY, LINE_ID, MATERIAL_ID) AS RUECK,
 '1'||LPAD(LINE_ID,2,'0')||LPAD(MATERIAL_ID,2,'0')||TO_CHAR(DATE_DAY,'YY')||LPAD(WEEKISO(DATE_DAY),2,'0') AS AUFNR,
 DATE_DAY AS BUDAT, WERKS, ARBPL, LINE_ID, MATNR, MATERIAL_ID,
 planned_qty AS GAMNG, produced - ROUND(produced*scrap_rate) AS LMNGA, ROUND(produced*scrap_rate) AS XMNGA,
 ROUND(planned_min,1) AS PLANNED_MIN, ROUND(run_min,1) AS ISM01_RUN_MIN, ROUND(downtime_min,1) AS ZZ_DOWNTIME_MIN,
 CYCLE_TIME_SEC, STD_COST, STPRS_SALES
FROM s;

-- AFKO: weekly production orders per line x material (header), REL = current week, TECO = completed
CREATE OR REPLACE TABLE DEMO.MANUFACTURING.SAP_AFKO COMMENT='SAP production order headers (AFKO/AFPO)' AS
SELECT AUFNR, 'PP01' AS AUART, WERKS, ARBPL, LINE_ID, MATNR, MIN(BUDAT) AS GSTRP, MAX(BUDAT) AS GLTRP,
 SUM(GAMNG) AS GAMNG, SUM(LMNGA) AS IGMNG, SUM(XMNGA) AS IASMG,
 IFF(MAX(BUDAT) >= DATE_TRUNC('week', DATEADD(day,-1,CURRENT_DATE())), 'REL', 'TECO') AS STATUS
FROM DEMO.MANUFACTURING.SAP_AFRU GROUP BY 1,2,3,4,5,6;

SELECT COUNT(*), SUM(LMNGA), SUM(XMNGA)/SUM(LMNGA+XMNGA) scrap_rate, SUM(ISM01_RUN_MIN)/SUM(PLANNED_MIN) availability, MIN(BUDAT), MAX(BUDAT)
FROM DEMO.MANUFACTURING.SAP_AFRU;
