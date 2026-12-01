# SnowPort International (SNW) — Step-by-step setup guide

Set up the airport ops demo in a new Snowflake account: data, live replay, semantic views, Cortex Search, the Cortex Agent, and the **SnowPort Ops Control** app.

---

## 0. Prerequisites

| Need | Why |
|---|---|
| Enterprise Edition (or higher) in a region with **Adaptive Warehouses** | `ADAPTIVE_WH` is created as an Adaptive Warehouse |
| Cortex AI available (Cortex Search, Cortex Agents, AI SQL functions) | Search service, agent, incident triage |
| `ACCOUNTADMIN` (only for the optional step 1) | Account-level cross-region setting |
| `SYSADMIN` that can create warehouses, databases, tasks | Everything else runs as `SYSADMIN` |
| A Snowsight Workspace | To open the SQL files and deploy the app |

Upload or clone the `airport/` folder into a Snowsight Workspace.

```
airport/
├── sql/
│   ├── 00_optional_enable_cross_region_llm.sql
│   ├── 00_full_setup.sql        ← 01..06 combined
│   ├── 01_setup.sql … 06_agent.sql
├── app/                         ← Next.js Snowflake App (app.yml)
├── airport_dashboard.dash
├── airport_report.html
└── docs/airport_demo_guide.html
```

---

## 1. (Optional) Enable cross-region LLM inference

The setup uses an **Anthropic model** (`claude-sonnet-4-5`) in `AI_COMPLETE`. That call is in `03_replay_analytics.sql`, where it rates incident severity and writes impact summaries. Many regions don't host Anthropic models natively. If yours doesn't, step 2 fails at that statement. You have two options:

**Option 1: enable cross-region inference.** Open `sql/00_optional_enable_cross_region_llm.sql` and **Run All**:

```sql
USE ROLE ACCOUNTADMIN;
ALTER ACCOUNT SET CORTEX_ENABLED_CROSS_REGION = 'ANY_REGION';
```

> With this setting, AI requests may be processed outside the account's region. Check the customer's data-residency rules before turning it on.

**Option 2: use a model that is already available in your account.** No `ACCOUNTADMIN` needed. In `03_replay_analytics.sql`, and in `00_full_setup.sql` if you use it, replace the model in the `AI_COMPLETE` call:

```sql
AI_COMPLETE(
  model => 'claude-sonnet-4-5',   -- change to a model available in your region, e.g. 'llama3.1-70b' or 'mistral-large2'
  ...
```

Check which models your region supports in the Snowflake docs (Cortex AI functions, "Availability"). The agent (`06_agent.sql`) uses `orchestration: auto`, so it picks an available model on its own and needs no change.

---

## 2. Run the setup

> **Either** run `sql/00_full_setup.sql` (one file, everything)
>
> **or, alternatively,** run the individual scripts `01` → `06` below, in order.
>
> Do one or the other, not both. The result is the same.

### Option A: run `00_full_setup.sql` (recommended)

Open `sql/00_full_setup.sql` and **Run All**. That's all you need for step 2. It runs as `SYSADMIN` and:

1. Creates `ADAPTIVE_WH` if it doesn't exist (Adaptive, `MAX_QUERY_PERFORMANCE_LEVEL = XSMALL`)
2. Creates database `DEMO` and schema `DEMO.AIRPORT`
3. Runs the contents of `01` through `06` (table below) in order

Do **not** also run the individual files afterwards.

### Option B (alternative): run the individual scripts in order

Run these **in this order**, each with **Run All**, and wait for each one to finish before starting the next.

First, run this once in a worksheet, because the individual files don't create the database:

```sql
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
CREATE DATABASE IF NOT EXISTS DEMO;
```

Then run the six files:

| Order | Part | What it builds |
|---|---|---|
| 1 | `01_setup.sql` | Schema `DEMO.AIRPORT` and reference data: gates, stands, runways, baggage zones, airlines, `ACTIONS_LOG` |
| 2 | `02_data.sql` | Synthetic data for 7 days of history plus today: flights, turnarounds, gate assignments, bag scans, pax flow, incidents, SOPs |
| 3 | `03_replay_analytics.sql` | Replay clock, `SNW_REPLAY_TICK`, **`SNW_REPLAY` task (every 1 min, resumed)**, dynamic tables, AI incident triage (`AI_COMPLETE`, see step 1) |
| 4 | `04_semantic_views.sql` | Two semantic views (flight ops and baggage) with verified queries |
| 5 | `05_search.sql` | `V_OPS_KNOWLEDGE` view and the `CSS_OPS_KNOWLEDGE` Cortex Search service |
| 6 | `06_agent.sql` | Write-back procedures (`REASSIGN_GATE`, `REBOOK_BAG`, `GET_AT_RISK_BAGS`) and the `AIRPORT_OPS_AGENT` agent |

### If something fails

- **Option A:** fix the error, then select from that part's `-- >>>> 0X_… <<<<` divider to the end of the file and run the selection.
- **Option B:** fix the error, re-run the failed file, then continue with the next one.

Statements use `CREATE OR REPLACE` / `IF NOT EXISTS`, so re-running a part is safe. Re-running `02_data.sql` regenerates the data, so re-run `03` to `06` after it.

---

## 3. Verify the backend

```sql
USE SCHEMA DEMO.AIRPORT;

SELECT COUNT(*) FROM FLIGHTS;                 -- > 0
SELECT * FROM REPLAY_CLOCK;                   -- SIM_TS advancing, SPEED_X = 10
SHOW TASKS LIKE 'SNW_REPLAY';                 -- state = started
SHOW SEMANTIC VIEWS IN SCHEMA DEMO.AIRPORT;
SHOW CORTEX SEARCH SERVICES IN SCHEMA DEMO.AIRPORT;
SHOW AGENTS IN SCHEMA DEMO.AIRPORT;           -- AIRPORT_OPS_AGENT
```

The Cortex Search service can take a few minutes to finish its first build.

---

## 4. Deploy the SnowPort Ops Control app

1. In the Workspace, open `airport/app/app.yml` (app `SNW_OPS` in `DEMO.AIRPORT`, warehouse `ADAPTIVE_WH`, serverless).
2. Click **Deploy**, or ask CoCo to "deploy the airport app".
3. Wait for the build to finish, then open the app URL.

Optional: click **Preview** in the Workspace to try it before deploying.

---

## 5. Optional assets

- **Dashboard:** open `airport_dashboard.dash` in the Workspace.
- **HTML report:** `airport_report.html` can be published as a Snowflake Intelligence report.
- **Snowflake Intelligence:** add `DEMO.AIRPORT.AIRPORT_OPS_AGENT` to Snowflake Intelligence to chat with it outside the app.
- **Demo script:** `docs/airport_demo_guide.html` has the talk track and story beats.

---

## 6. Running the demo

The replay starts at **09:30** sim time at **10×** speed. The story beats are:

- 06:30–09:30: fog / Low Visibility Procedures, causing weather delays
- 07:00–08:30: security lane closure in T2, causing a queue spike
- 09:10: reclaim belt RC6 motor fault, still ongoing
- D-3, 14:00–16:00: central sorter jam, causing mishandled bags

To restart the story before a demo:

```sql
CALL DEMO.AIRPORT.SNW_RESET_REPLAY(570, 10);   -- 570 = 09:30, speed 10x
```

---

## 7. Pause or tear down

```sql
-- Pause the live replay (stops credit use between demos)
ALTER TASK DEMO.AIRPORT.SNW_REPLAY SUSPEND;
-- Resume
ALTER TASK DEMO.AIRPORT.SNW_REPLAY RESUME;

-- Remove everything
DROP SCHEMA IF EXISTS DEMO.AIRPORT;
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Replay clock is empty` in the app | `CALL DEMO.AIRPORT.SNW_RESET_REPLAY(570, 10);` |
| Map or flight board frozen | Check that the `SNW_REPLAY` task is `started` and `ADAPTIVE_WH` exists |
| `Model claude-sonnet-4-5 is unavailable` (or similar) in `03_replay_analytics.sql` | Step 1: enable cross-region, or switch `AI_COMPLETE` to a model available in your region |
| `Insufficient privileges` creating the warehouse | Run as a role with `CREATE WAREHOUSE` on the account |
