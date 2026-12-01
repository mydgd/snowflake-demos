-- Snow Logistics demo — 03: hub capacity state, fleet, history, hourly throughput, digital-twin zones, live tables, linehaul bookings

-- Current capacity position per hub (forecast-ish next-day demand vs sort capacity / fleet)
CREATE OR REPLACE TABLE DEMO.LOGISTICS.HUB_CAPACITY AS
WITH vol AS (
 SELECT l.origin_hub_id hub_id, SUM(d.parcels)/28 avg_daily_out, STDDEV(d.parcels) sd
 FROM DEMO.LOGISTICS.DAILY_SHIPMENTS d JOIN DEMO.LOGISTICS.LANES l USING(lane_id)
 WHERE d.date_day >= DATEADD(day,-28,CURRENT_DATE()) GROUP BY 1)
SELECT h.hub_id, ROUND(v.avg_daily_out) avg_daily_parcels, h.sort_capacity_daily,
 ROUND(v.avg_daily_out * (1.0 + 0.06*MOD(h.hub_id,3))) parcels_expected_tomorrow,
 h.dock_doors, LEAST(h.dock_doors, ROUND(h.dock_doors*(0.55+MOD(h.hub_id*5,7)/14))) docks_occupied,
 ROUND(v.avg_daily_out/900) + 6 trucks_assigned,
 ROUND((ROUND(v.avg_daily_out/900)+6) * (0.78 + MOD(h.hub_id*3,6)/20)) trucks_available,
 ROUND((ROUND(v.avg_daily_out/900)+6) * 1.1 * (0.8 + MOD(h.hub_id*11,7)/20)) drivers_available,
 ROUND(v.avg_daily_out * IFF(MOD(h.hub_id,4)=3, 0.08, 0.02)) backlog_parcels,
 CURRENT_TIMESTAMP()::TIMESTAMP_NTZ last_updated
FROM DEMO.LOGISTICS.HUBS h JOIN vol v USING(hub_id);

-- Fleet: 260 trucks, each assigned to a lane with progress 0..1 (moved by the live stream)
CREATE OR REPLACE TABLE DEMO.LOGISTICS.FLEET AS
SELECT SEQ4()+1 truck_id, 'SL-'||LPAD(SEQ4()+1,4,'0') plate,
 ARRAY_CONSTRUCT('Tractor + Curtainsider','Tractor + Curtainsider','Mega Trailer','Reefer','Swap Body')[MOD(SEQ4(),5)]::STRING truck_type,
 IFF(MOD(SEQ4(),5)=3,'Diesel',ARRAY_CONSTRUCT('Diesel','Diesel','Diesel','LNG','Electric','HVO')[UNIFORM(0,5,RANDOM())]::STRING) fuel_type,
 MOD(SEQ4(),40)+1 lane_id, UNIFORM(0,100,RANDOM())/100 progress,
 ARRAY_CONSTRUCT('En route','En route','En route','En route','Loading','Unloading','Delayed')[UNIFORM(0,6,RANDOM())]::STRING status,
 UNIFORM(0,30,RANDOM()) delay_min
FROM TABLE(GENERATOR(ROWCOUNT=>260));

-- Next lane for a truck arriving at its destination (used by the live stream)
CREATE OR REPLACE TABLE DEMO.LOGISTICS.NEXT_LANE AS
SELECT c.lane_id, MIN(n.lane_id) next_lane_id FROM DEMO.LOGISTICS.LANES c
JOIN DEMO.LOGISTICS.LANES n ON n.origin_hub_id=c.dest_hub_id AND n.dest_hub_id<>c.origin_hub_id GROUP BY 1;

-- 180-day hub utilisation history
CREATE OR REPLACE TABLE DEMO.LOGISTICS.HUB_CAPACITY_HISTORY AS
SELECT d.date_day, l.origin_hub_id hub_id, SUM(d.parcels) parcels_out,
 ROUND(SUM(d.parcels)/MAX(h.sort_capacity_daily),3) sort_utilisation,
 ROUND(SUM(d.parcels)*IFF(SUM(d.parcels)>MAX(h.sort_capacity_daily)*0.95,0.08,0.01)) backlog_parcels,
 SUM(IFF(d.on_time_parcels < d.parcels*0.85 AND d.service_level='Express',1,0)) late_linehauls
FROM DEMO.LOGISTICS.DAILY_SHIPMENTS d JOIN DEMO.LOGISTICS.LANES l USING(lane_id) JOIN DEMO.LOGISTICS.HUBS h ON h.hub_id=l.origin_hub_id
WHERE d.date_day >= DATEADD(day,-180,CURRENT_DATE()) GROUP BY 1,2;

-- Hourly sorter throughput per hub (night sort peak 22:00-04:00, day peak 14:00), 365 days
CREATE OR REPLACE TABLE DEMO.LOGISTICS.HUB_HOURLY_THROUGHPUT AS
SELECT c.date_day, h.hub_id, hr.hr,
 ROUND(h.sort_capacity_daily/24 * (0.35 + 1.1*EXP(-POWER(MOD(hr.hr+24-1,24)-0,2)/8) + 1.1*EXP(-POWER(hr.hr-23,2)/6) + 0.5*EXP(-POWER(hr.hr-14,2)/8))
  * CASE WHEN c.dow=7 THEN 0.3 WHEN c.dow=6 THEN 0.6 ELSE 1 END * IFF(c.holiday IN ('Black Friday','Cyber Monday','Christmas Peak'),1.5,1)
  * (0.85+UNIFORM(0,30,RANDOM())/100)) parcels_sorted,
 ROUND(0.985+UNIFORM(-25,10,RANDOM())/1000,3) scan_rate
FROM DEMO.LOGISTICS.CALENDAR c CROSS JOIN DEMO.LOGISTICS.HUBS h CROSS JOIN (SELECT SEQ4() hr FROM TABLE(GENERATOR(ROWCOUNT=>24))) hr
WHERE c.date_day BETWEEN DATEADD(day,-365,CURRENT_DATE()) AND DATEADD(day,-1,CURRENT_DATE());

-- Digital-twin hub floor: 12 zones per hub (SVG 810 x 560)
CREATE OR REPLACE TABLE DEMO.LOGISTICS.HUB_ZONES AS
SELECT h.hub_id, z.* FROM DEMO.LOGISTICS.HUBS h CROSS JOIN (SELECT * FROM VALUES
 ('Z01','Yard & Gate','yard',40,30,730,60),
 ('Z02','Inbound Docks','dock',40,110,140,330),('Z03','Unloading','process',200,110,130,150),('Z04','Customs & Security','process',200,280,130,160),
 ('Z05','Sorter Loop A','sorter',350,110,190,150),('Z06','Sorter Loop B','sorter',350,280,190,160),
 ('Z07','Pallet Storage','storage',560,110,90,150),('Z08','Cold Room (Pharma)','cold',560,280,90,160),
 ('Z09','Cross-Dock Lane','process',670,110,100,150),('Z10','Returns','process',670,280,100,160),
 ('Z11','Outbound Docks','dock',40,460,580,70),('Z12','Dispatch Office','office',640,460,130,70)
 AS t(zone_id,zone_name,zone_type,x,y,w,h)) z;

-- Live tables fed by SP_STREAM_LOGISTICS_EVENTS while the app is open
CREATE OR REPLACE TABLE DEMO.LOGISTICS.LIVE_SCANS (scan_id STRING, event_ts TIMESTAMP_NTZ, hub_id INT, lane_id INT, service_level STRING, segment STRING, customer_id INT, parcels INT, revenue_eur NUMBER(12,2), scan_type STRING);
CREATE OR REPLACE TABLE DEMO.LOGISTICS.LIVE_ZONE_SENSORS (event_ts TIMESTAMP_NTZ, hub_id INT, zone_id STRING, utilisation_pct FLOAT, throughput_ph INT, queue_trucks INT, temperature_c FLOAT, alert STRING);

-- Action table: extra linehaul trucks booked / lanes rerouted from the app
CREATE TABLE IF NOT EXISTS DEMO.LOGISTICS.LINEHAUL_BOOKINGS (
  booking_id STRING DEFAULT UUID_STRING(),
  created_at TIMESTAMP_NTZ DEFAULT CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,
  lane_id INT, action_type STRING, trucks INT, via_hub_id INT, est_cost_eur NUMBER(12,2),
  status STRING DEFAULT 'BOOKED', source STRING DEFAULT 'Control Tower');
