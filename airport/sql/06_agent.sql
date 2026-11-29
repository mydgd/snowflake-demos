-- =====================================================================
-- SnowPort International (SNW) - 06 Write-back tools + AIRPORT_OPS_AGENT
-- =====================================================================
USE ROLE SYSADMIN;
USE WAREHOUSE ADAPTIVE_WH;
USE SCHEMA DEMO.AIRPORT;

-- (safety for older installs: widen CTAS-derived column)
ALTER TABLE GATE_ASSIGNMENTS ALTER COLUMN ASSIGNED_BY SET DATA TYPE VARCHAR(64);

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
