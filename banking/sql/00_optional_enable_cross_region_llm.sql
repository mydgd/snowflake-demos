-- =====================================================================
-- Enable Cortex cross-region inference to ALL regions (account-level).
-- Run once per account BEFORE the demo setup. Requires ACCOUNTADMIN.
-- =====================================================================
USE ROLE ACCOUNTADMIN;
ALTER ACCOUNT SET CORTEX_ENABLED_CROSS_REGION = 'ANY_REGION';
