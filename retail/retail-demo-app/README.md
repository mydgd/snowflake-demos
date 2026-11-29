# Snow Mart Control Tower

A customer-demo retail app on Snowflake App Runtime (Next.js + React). It shows a fictional 20-store chain, **Snow Mart**, end to end:

| Page | What it shows | Snowflake objects |
|---|---|---|
| **Command Center** `/` | Live POS revenue counter and transaction stream, 30-day KPIs, revenue vs last year, store map, live floor alerts, channel mix | `LIVE_TRANSACTIONS`, `LIVE_ZONE_SENSORS`, `DAILY_SALES`, `V_INVENTORY_STATUS` |
| **Sales** `/sales` | YoY monthly revenue, category mix & margin, promo lift, footfall heat strip, top SKUs, store leaderboard (filters in the URL) | `V_SALES_ENRICHED`, `STORE_FOOTFALL` |
| **Stock** `/inventory` | Stock health, revenue at risk, days of supply, inventory value trend, forecast-driven replenishment queue with **Approve PO** action | `V_INVENTORY_STATUS`, `REPLENISHMENT_PLAN`, `INVENTORY_HISTORY`, `PURCHASE_ORDERS` |
| **Forecast Lab** `/forecast` | ML forecast with 95% interval + what-if simulation (price, promo, marketing, demand shock, supplier delay) recomputing demand, revenue, margin, fill rate, lost sales and inventory runway | `FORECAST_RESULTS`, `FORECAST_BACKTEST`, `FORECAST_FEATURE_IMPORTANCE`, `FCST_TRAIN`, `PRODUCTS` |
| **Digital Twin** `/twin` | Interactive store floor plan: shelf fill, shoppers, cooler temperatures, checkout queues, alerts, 30-minute replay, restock list per zone | `STORE_ZONES`, `LIVE_ZONE_SENSORS`, `V_INVENTORY_STATUS` |
| **CoWork** `/assistant` | Chat with the Cortex Agent `RETAIL_AGENT` (semantic view `RETAIL_SV`), with result tables and SQL | `RETAIL_AGENT`, `RETAIL_SV` |

All objects live in `DEMO.RETAIL`. The forecasting notebook is `retail/retail_forecasting.ipynb`.

## Live streaming

While the app is open and **LIVE** is on (header switch), the browser POSTs `/api/live` every 5 seconds. The route calls
`DEMO.RETAIL.SP_STREAM_RETAIL_EVENTS(n)`, which inserts 15–35 POS transactions, decrements inventory, and writes a sensor snapshot for every store zone. Calls are throttled server-side (one batch per 4 s however many tabs are open) and stop when the tab is hidden or the switch is off, so nothing streams when no one is watching. Old live rows are trimmed (24 h of transactions, 30 min of sensor snapshots).

## Auth

All queries use owner's rights (the app's service role) — the demo data is shared reference data. The owning role needs `USAGE` on `DEMO`/`DEMO.RETAIL`, `SELECT` on its tables/views, `INSERT` on `PURCHASE_ORDERS`, `USAGE` on the procedure and the agent, and the `query_warehouse` in `app.yml`.

## Run & deploy

In a Snowsight workspace use **Preview** to run it and **Deploy** (or ask CoCo) to deploy. `app.yml` (version 2) holds the deployment config: `DEMO.RETAIL.RETAIL_DEMO_APP` on `ADAPTIVE_WH`. Because font packages were added to `package.json`, the manifest has an `install` phase (`npm install --include=dev`) so the build reconciles the lockfile.

Do not modify `lib/snowflake.ts` or `next.config.mjs` (workspace-root pin) unless required.

## Design brief

- **Who and when:** A Snowflake seller or retail exec in a live customer demo, on a big screen, telling the story "from POS to forecast to action in one platform".
- **The one question:** "What is happening in my stores right now, and what should I do about it?"
- **Focal element:** The giant rolling live-revenue number on a near-black, dot-grid panel, paired with a streaming transaction ticker.
- **Direction:** Night-shift store floor / control room — near-black ink surfaces, signal-lime accent, coral for risk, teal for flow; Space Grotesk display over Manrope text; dark by default (light mode = warm receipt paper with olive accent). Deliberately *not* the blue-on-white corporate dashboard or purple gradients.
- **Signature detail:** The digital-twin floor plan with drifting shopper dots, shelf fill bars and pulsing alert outlines, plus a 30-minute replay scrubber.
- **Next step:** Click a store on the map → its digital twin → see what to restock; approve purchase orders from the replenishment queue; run what-if scenarios in Forecast Lab; ask CoWork follow-ups.
- **Trust:** Every panel names its period; history comes from `DAILY_SALES` through the last complete day (shown in the footer); live numbers are a rolling 24 h from the stream; forecast accuracy (backtest WAPE) is printed on the forecast chart. Data is synthetic.
