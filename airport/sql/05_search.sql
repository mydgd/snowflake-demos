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
