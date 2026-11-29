# Snow Factory Control Tower

Customer-demo manufacturing app on Snowflake App Runtime (Next.js + React). A fictional discrete manufacturer, **Snow Factory**
(4 plants in Turkey, 12 lines, 48 machines), shows **SAP ERP data and non-SAP IoT telemetry combined in one platform**.

| Page | What it shows | Snowflake objects |
|---|---|---|
| Command Center `/` | Live parts counter from IoT, telemetry ticker, OEE/output/scrap/downtime KPIs, output vs last year, plant map, live alerts | `LIVE_MACHINE_TELEMETRY`, `V_PRODUCTION_ENRICHED`, `V_MACHINE_HEALTH` |
| Production `/production` | OEE by line (A×P×Q), trend, scrap by family, downtime, vibration vs defect rate, top scrap materials | `V_PRODUCTION_ENRICHED`, `V_QUALITY_VS_IOT` |
| Maintenance `/maintenance` | Machine health queue (IoT + SAP PM) with **Raise PM notification** → `PM_NOTIFICATIONS`, vibration trends, action plan, raw stock | `V_MACHINE_HEALTH`, `PRODUCTION_ACTION_PLAN`, `V_RAW_MATERIAL_STATUS` |
| Forecast Lab `/forecast` | ML forecast per line + what-if levers (demand, speed, maintenance delay, supplier delay, shifts, scrap) | `FORECAST_RESULTS`, `FORECAST_BACKTEST`, `lib/simulate.ts` |
| Digital Twin `/twin?plant=` | Plant floor with 12 zones, SAP equipment dots coloured by live IoT signal, raw JSON payload | `PLANT_ZONES`, `LIVE_ZONE_STATUS`, `LIVE_MACHINE_TELEMETRY` |
| CoWork `/assistant` + floating popup | Cortex Agent `MFG_AGENT` over semantic view `MFG_SV` | `DEMO.MANUFACTURING.MFG_AGENT` |

All objects live in `DEMO.MANUFACTURING`; setup SQL is in `manufacturing/sql/01..07`, the notebook in `manufacturing/Machine Learning/mfg_forecasting.ipynb`.

## Live stream
While the app is open and LIVE is on, the browser POSTs `/api/live` every 5 s. The server (throttled to one batch per 4 s) calls
`SP_STREAM_MFG_EVENTS(n)` fire-and-forget: one JSON telemetry reading per machine, n quality checks, raw-material consumption on `SAP_MARD`,
a zone status snapshot, and trimming of old live rows. Nothing streams when nobody is watching.

## Deploy
`app.yml` (version 2) targets `DEMO.MANUFACTURING.MFG_DEMO_APP` on `ADAPTIVE_WH`. Because the app is nested under `manufacturing/`, deploy with the CLI from a copy:
`cp -r manufacturing/mfg-demo-app ~/mfg-demo-app && cd ~/mfg-demo-app && snow app deploy`.

## Design brief
- **Who and when:** a Snowflake seller with a plant manager / COO on a big screen: "from shop-floor sensor and SAP transaction to forecast and action in one platform".
- **One question:** what is happening on my shop floor right now, and what should I fix first?
- **Focal element:** the live parts counter. **Signature:** the plant digital twin with SAP equipment lit by IoT signals.
- **Flow:** Command Center → plant map → twin → Maintenance (raise PM notification) → Forecast Lab → ask CoWork.
- **Palette:** graphite + industrial amber signal, teal for healthy flow, coral for risk; dark hero panels. EN | TR switch.
