# Snow Shop — Product Analytics — Step-by-step setup guide

Set up this demo in a new Snowflake account: synthetic data, analytic views, forecasting, the semantic view, the Cortex Agent (shown as **CoWork** in the app), and the **SNOW_SHOP** app.

---

## 0. Prerequisites

| Need | Why |
|---|---|
| Enterprise Edition (or higher) in a region with **Adaptive Warehouses** | `ADAPTIVE_WH` is created as an Adaptive Warehouse |
| Cortex AI available (Cortex Agents, Cortex Analyst, `SNOWFLAKE.ML.FORECAST`) | Agent, semantic view, forecasting |
| `ACCOUNTADMIN` (only for the optional step 1) | Account-level cross-region setting |
| `SYSADMIN` that can create warehouses and databases | Everything else runs as `SYSADMIN` |
| A Snowsight Workspace | To open the SQL files and deploy the app |

Upload or clone the `Product Analytics/` folder into a Snowsight Workspace.

```
Product Analytics/
├── sql/
│   ├── 00_optional_enable_cross_region_llm.sql
│   ├── 00_full_setup.sql        ← 01..07 combined
│   └── 01_… … 07_semantic_view_and_agent.sql
├── snow-shop-demo-app/   ← Next.js Snowflake App (app.yml)
├── Machine Learning/snow_shop_forecasting.ipynb
├── snow_shop_dashboard.dash
├── snow_shop_report.html
└── docs/snow_shop_demo_guide.html
```

---

## 1. (Optional) Enable cross-region LLM inference

The only LLM in this demo is the **CoWork agent** (`SNOW_SHOP_AGENT`). It uses `orchestration: auto`, so Snowflake picks a model available in your account. If the agent reports that no model is available, or you want Anthropic models that your region doesn't host natively, choose one of these:

**Option 1: enable cross-region inference.** Open `sql/00_optional_enable_cross_region_llm.sql` and **Run All**:

```sql
USE ROLE ACCOUNTADMIN;
ALTER ACCOUNT SET CORTEX_ENABLED_CROSS_REGION = 'ANY_REGION';
```

> With this setting, AI requests may be processed outside the account's region. Check the customer's data-residency rules before turning it on.

**Option 2: set a model that is available in your account.** No `ACCOUNTADMIN` needed. In `07_semantic_view_and_agent.sql`, and in `00_full_setup.sql` if you use it, replace the agent's `models:` block:

```yaml
models:
  orchestration: auto          # change to a model available in your region, e.g. llama3.3-70b
```

Check which models your region supports in the Snowflake docs (Cortex Agents, "Supported models").

---

## 2. Run the setup

> **Either** run `sql/00_full_setup.sql` (one file, everything)
>
> **or, alternatively,** run the individual scripts `01` → `07` below, in order.
>
> Do one or the other, not both. The result is the same.

### Option A: run `00_full_setup.sql` (recommended)

Open `sql/00_full_setup.sql` and **Run All**. That's all you need for step 2. It runs as `SYSADMIN` and:

1. Creates `ADAPTIVE_WH` if it doesn't exist (Adaptive, `MAX_QUERY_PERFORMANCE_LEVEL = XSMALL`)
2. Creates database `DEMO` and schema `DEMO.PRODUCT_ANALYTICS`
3. Runs the contents of `01` through `07` (table below) in order

Do **not** also run the individual files afterwards.

### Option B (alternative): run the individual scripts in order

Run these **in this order**, each with **Run All**, and wait for each one to finish before starting the next.

First, run this once in a worksheet, because the individual files don't create the warehouse or database:

```sql
USE ROLE SYSADMIN;
CREATE ADAPTIVE WAREHOUSE IF NOT EXISTS ADAPTIVE_WH MAX_QUERY_PERFORMANCE_LEVEL = XSMALL;
USE WAREHOUSE ADAPTIVE_WH;
CREATE DATABASE IF NOT EXISTS DEMO;
```

Then run the 7 files:

| Order | Script | What it builds |
|---|---|---|
| 1 | `01_schema_and_dimensions.sql` | Schema, dimensions, users |
| 2 | `02_activity_and_daily_kpis.sql` | User activity, user summary, daily KPI fact, category + marketing facts |
| 3 | `03_events_services_live.sql` | Clickstream events, platform service capacity, live + action tables |
| 4 | `04_analytic_views.sql` | Analytic views (engagement, retention, funnels, A/B, marketing, categories) |
| 5 | `05_streaming_procedure.sql` | Live streaming procedure |
| 6 | `06_forecasting_ltv_plans.sql` | Forecasting, LTV prediction, marketing budget + checkout capacity plan |
| 7 | `07_semantic_view_and_agent.sql` | Semantic view and Cortex Agent (shown as "CoWork" in the app) |

### If something fails

- **Option A:** fix the error, then select from that part's `-- >>>> 0X_… <<<<` divider to the end of the file and run the selection.
- **Option B:** fix the error, re-run the failed file, then continue with the next one.

Statements use `CREATE OR REPLACE` / `IF NOT EXISTS`, so re-running a part is safe. Re-running `02` regenerates the data, so re-run the later scripts after it.

---

## 3. Verify the backend

```sql
USE SCHEMA DEMO.PRODUCT_ANALYTICS;

SHOW TABLES IN SCHEMA DEMO.PRODUCT_ANALYTICS;
SHOW SEMANTIC VIEWS IN SCHEMA DEMO.PRODUCT_ANALYTICS;        -- SNOW_SHOP_SV
SHOW AGENTS IN SCHEMA DEMO.PRODUCT_ANALYTICS;                -- SNOW_SHOP_AGENT
SHOW PROCEDURES LIKE 'SP_STREAM_SHOP_EVENTS' IN SCHEMA DEMO.PRODUCT_ANALYTICS;
```

---

## 4. Deploy the SNOW_SHOP app

1. In the Workspace, open `Product Analytics/snow-shop-demo-app/app.yml` (app `SNOW_SHOP` in `DEMO.PRODUCT_ANALYTICS`, warehouse `ADAPTIVE_WH`).
2. Click **Deploy**, or ask CoCo to "deploy the Product Analytics app".
3. Wait for the build to finish, then open the app URL.

Optional: click **Preview** in the Workspace to try it before deploying.

---

## 5. Optional assets

- **Forecasting notebook:** `Machine Learning/snow_shop_forecasting.ipynb`. It contains the same SQL as script `06`, so running it isn't needed for setup. Use it to show the ML story live.
- **Dashboard:** open `snow_shop_dashboard.dash` in the Workspace.
- **HTML report:** `snow_shop_report.html` can be published as a Snowflake Intelligence report.
- **Snowflake Intelligence:** add `DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_AGENT` to Snowflake Intelligence to chat with it outside the app.
- **Demo script:** `docs/snow_shop_demo_guide.html` has the talk track.

---

## 6. Running the demo

Live data is generated **only while the app is open with LIVE on**. The app calls `DEMO.PRODUCT_ANALYTICS.SP_STREAM_SHOP_EVENTS` about every 5 seconds. There is no scheduled task, so nothing runs (or costs credits) when nobody is watching.

---

## 7. Tear down

```sql
DROP SCHEMA IF EXISTS DEMO.PRODUCT_ANALYTICS;
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| CoWork / agent errors about model availability | Step 1: enable cross-region, or set an available model in the agent spec |
| `Insufficient privileges` creating the warehouse | Run as a role with `CREATE WAREHOUSE` on the account |
| App shows no live data | Turn LIVE on in the app header and check that `SP_STREAM_SHOP_EVENTS` exists (step 3) |
| Forecast or plan tables empty | Re-run script `06`, then the later scripts |
