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
