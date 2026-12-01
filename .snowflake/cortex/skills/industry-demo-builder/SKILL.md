---
name: industry-demo-builder
description: "Build a complete, visual Snowflake customer demo for ANY industry: synthetic data, an app-driven live data stream, an ML forecasting notebook, a semantic view + Cortex Agent (shown as \"CoWork\"), and a bilingual (EN/TR) Next.js Snowflake App with a command center, analytics, operations, a what-if forecast simulation lab, a digital twin and a floating CoWork chat. Use when: build a demo for <industry>, industry demo, customer demo, retail/banking/telco/manufacturing/energy/airline/logistics/healthcare/insurance/hospitality demo, demo with agent and app, digital twin demo, forecasting simulation demo, demo guide, demo script, demo architecture html."
---

# Industry Demo Builder

Builds an end-to-end Snowflake demo modelled on the proven **Snow Mart retail control tower** build
(DEMO.RETAIL, account GQA54040). Every piece is adapted to the requested industry through an industry
profile, but the architecture, file layout and quality bar stay the same.

## What gets built

| # | Component | Output |
|---|---|---|
| 1 | Schema + dimensions | `<folder>/sql/01_schema_and_dimensions.sql` |
| 2 | Daily fact with seasonality, events, promos/campaigns, trend, noise | `<folder>/sql/02_daily_fact.sql` |
| 3 | State table (inventory/capacity/cash), history, hourly traffic, digital-twin zones, live tables, action table | `<folder>/sql/03_state_traffic_twin.sql` |
| 4 | Analytic views | `<folder>/sql/04_analytic_views.sql` |
| 5 | Live stream procedure `SP_STREAM_<X>_EVENTS` | `<folder>/sql/05_streaming_procedure.sql` |
| 6 | Forecast + action plan (same SQL as notebook) | `<folder>/sql/06_forecasting_and_actions.sql`, `<folder>/Machine Learning/<x>_forecasting.ipynb` |
| 7 | Semantic view + Cortex Agent | `<folder>/sql/07_semantic_view_and_agent.sql` |
| 8 | Next.js app (SAR) | `<folder>/<x>-demo-app/` deployed to `<DB>.<SCHEMA>.<X>_DEMO_APP` |
| 9 | Demo guide (HTML, 2 tabs: Flow & Architecture, Demo Script) | `<folder>/docs/<x>_demo_guide.html` |

## Hard rules (user preferences — never violate)

- **Everything lives under one workspace folder** `<folder>/` (default: industry name, lower case, e.g. `banking/`). Never create top-level folders.
- **All setup SQL** (data, procedures, semantic view, agent, forecasting) is saved as numbered files in `<folder>/sql/`, updated in the same turn whenever SQL changes.
- **Notebook** goes in `<folder>/Machine Learning/`.
- **App** goes in `<folder>/<x>-demo-app/`.
- **Demo guide** goes in `<folder>/docs/<x>_demo_guide.html` and is always produced at the end.
- **Agent display name is "CoWork"** everywhere in the app (nav tab, popup, page titles). The agent object may be `<X>_AGENT`.
- **Bilingual**: app ships an `EN | TR` switch (Turkish by request; add other languages the same way). Demo content in Turkish, SQL identifiers in English.
- **No command palette / commands bar** in the header.
- **Floating "Ask CoWork" popup** on every page (bottom-right), plus a full `/assistant` page.
- Use the `DEMO` database by default (`DEMO.<INDUSTRY>`); use real Snowflake data in the app, never mocks.

## Workflow

### Step 1 — Gather inputs (one `ask_user_question` call, skip anything already given)
1. Industry (+ sub-segment, e.g. "retail banking", "airport ops", "discrete manufacturing").
2. Fictional company name (default: `Snow <Thing>` e.g. Snow Bank, Snow Air).
3. Target `DB.SCHEMA` (default `DEMO.<INDUSTRY>`), warehouse (default `CURRENT_WAREHOUSE()`).
4. Workspace folder (default `<industry>/`), languages (default EN + TR).

Verify DB exists, role can create objects (`SELECT CURRENT_ROLE()`), warehouse is set.

### Step 2 — Map the industry
Load `references/industry-profiles.md`, pick the profile (or derive one using its mapping table) and
fill the **concept map**: site, item, state metric, event drivers, forecast target, action, digital-twin
layout, simulation levers, live events, alerts. Present it in the plan.

### Step 3 — Plan mode
Enter plan mode, present the mapped design + task list (SQL 01–05 → notebook → SQL 06 → SV + agent → app → deploy),
ask "Proceed, modify, or cancel?". Build only after confirmation.

### Step 4 — Data + stream (SQL 01–05)
Load `references/data-model.md` and `references/streaming.md`. Start from `templates/sql/*.sql`
(retail reference implementation), rename entities per the concept map, keep the generation patterns.
Run each file via `snowflake_sql_execute`, check row counts, then save the final SQL to `<folder>/sql/`.

### Step 5 — Forecasting notebook (+ SQL 06)
Load `references/forecasting.md`. Load the `notebooks-in-workspaces` skill, create the empty notebook,
add cells from the blueprint, run all, fix until green. Save the same SQL as `06_*.sql`.

### Step 6 — Semantic view + agent (SQL 07)
Load `references/agent.md`. Create the SV with DDL, test with `SEMANTIC_VIEW(...)`, create the agent,
test with `SNOWFLAKE.CORTEX.DATA_AGENT_RUN`. Save as `07_*.sql`.

### Step 7 — App
Load `references/app.md` and the `snowflake-apps` skill (Next.js template). Scaffold, then overlay the
files in `templates/app/` (i18n, CoWork popup/chat, live provider, kit, simulation, routes) and write
the industry pages. Write the design brief into the app README.

### Step 8 — Deploy + verify
Load `references/deploy.md`. Deploy to `<DB>.<SCHEMA>`, check service logs, and give the URL.

### Step 9 — Demo guide
Load `references/demo-guide.md` and the `html-authoring` skill. Write the content JSON (architecture layers, flow cards,
live explanation, object inventory, timed script, EN/TR CoWork questions, FAQ, close) using the real object names and the app URL.
Render it with `scripts/build_guide.py` into `<folder>/docs/<x>_demo_guide.html`, validate it, and offer to publish it as a report.

## References
- `references/industry-profiles.md` — concept maps for 12 industries + how to derive new ones
- `references/data-model.md` — generic tables, generation formulas, scale guidance
- `references/streaming.md` — live stream pattern (app-driven, throttled, bounded cost)
- `references/forecasting.md` — notebook blueprint (ML.FORECAST multi-series, backtest, action plan)
- `references/agent.md` — semantic view DDL rules, agent spec, DATA_AGENT_RUN parsing
- `references/app.md` — page set, components, i18n, CoWork popup, design direction
- `references/deploy.md` — app.yml v2, deploying from a nested folder
- `references/gotchas.md` — every bug hit in the reference build and its fix
- `references/talk-track.md` — demo script outline
- `references/demo-guide.md` — two-tab HTML guide: content schema and rules

## Templates
- `templates/sql/01..07` — the retail implementation, ready to adapt
- `templates/app/` — reusable app files; copy into the scaffolded project at the same relative paths
- `templates/docs/demo_guide_template.html` + `retail_guide.json` — guide shell and worked example
- `scripts/build_guide.py` — renders the guide from a content JSON
