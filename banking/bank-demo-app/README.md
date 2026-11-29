# Snow Bank Control Tower

A customer-demo retail-banking app on Snowflake App Runtime (Next.js + React). It shows a fictional Turkish bank, **Snow Bank** — 16 branches, 64 ATMs, 70 products — end to end:

| Page | What it shows | Snowflake objects |
|---|---|---|
| **Command Center** `/` | Live card/ATM/transfer volume counter and transaction stream with fraud flags, 30-day KPIs, revenue vs last year with Bayram markers, branch map of Türkiye, live branch & ATM alerts, channel mix | `LIVE_TRANSACTIONS`, `LIVE_ZONE_SENSORS`, `DAILY_BANKING`, `V_ATM_CASH_STATUS` |
| **Performance** `/performance` | YoY monthly revenue (fees + NII), product mix, policy rate vs originations, campaign lift, branch footfall heat strip, top products, branch leaderboard (filters in the URL) | `V_BANKING_ENRICHED`, `BRANCH_FOOTFALL` |
| **ATM Cash** `/cash` | ATM cash health, withdrawals at risk, days of cash, 180-day network cash, forecast-driven CIT replenishment queue with **Approve cash orders** action | `V_ATM_CASH_STATUS`, `CASH_REPLENISHMENT_PLAN`, `ATM_CASH_HISTORY`, `CASH_ORDERS` |
| **Forecast Lab** `/forecast` | Two ML models with 95% interval + what-if simulation. *ATM cash*: demand shock, digital shift, CIT delay/cycle, load level → service level, declined withdrawals, idle-cash cost, cash runway. *Product demand*: policy rate, pricing, campaign, competitor → transactions, new accounts, fees, NII | `FORECAST_ATM_RESULTS`, `FORECAST_PRODUCT_RESULTS`, `FORECAST_*_BACKTEST`, `FORECAST_FEATURE_IMPORTANCE`, `FCST_*_TRAIN` |
| **Digital Twin** `/twin` | Interactive branch floor plan: ATM lobby cash, vault temperature, teller and waiting queues, advisor desks, fraud alerts, 30-minute replay, ATM list per branch | `BRANCH_ZONES`, `LIVE_ZONE_SENSORS`, `V_ATM_CASH_STATUS` |
| **CoWork** `/assistant` + floating popup | Chat with the Cortex Agent `BANKING_AGENT` (semantic view `BANKING_SV`), with result tables and SQL; answers in Turkish in TR mode | `BANKING_AGENT`, `BANKING_SV` |

All objects live in `DEMO.BANKING`. Setup SQL is in `banking/sql/01–07`, the forecasting notebook in `banking/Machine Learning/banking_forecasting.ipynb`.

## Live streaming

While the app is open and **LIVE** is on, the browser POSTs `/api/live` every 5 seconds. The route calls `DEMO.BANKING.SP_STREAM_BANKING_EVENTS(n)` fire-and-forget: it inserts 15–35 card purchases, ATM withdrawals, transfers, bill payments and FX trades with a fraud score, draws down ATM cash (occasional CIT auto-refill), and writes a sensor snapshot for every branch zone (queue, vault temperature, ATM cash, fraud spike). Calls are throttled server-side (one batch per 4 s) and stop when the tab is hidden or the switch is off. Old live rows are trimmed (24 h / 30 min).

## Auth

All queries use owner's rights (the app's service role). The owning role needs `USAGE` on `DEMO`/`DEMO.BANKING`, `SELECT` on its tables/views, `INSERT` on `CASH_ORDERS`, `USAGE` on the procedure and the agent, and the `query_warehouse` in `app.yml`.

## Deploy

`app.yml` (version 2) deploys `DEMO.BANKING.BANKING_DEMO_APP` on `ADAPTIVE_WH`. The project is nested under `banking/`, so deploy with the CLI from a copy: `cp -r banking/bank-demo-app ~/bank-demo-app && cd ~/bank-demo-app && snow app deploy`.

## Design brief

- **Who and when:** A Snowflake seller or a bank executive in a live demo, on a big screen: "from every card swipe to forecast to action in one platform".
- **The one question:** "What is happening across my branches and ATMs right now, and what should I do about it?"
- **Focal element:** The giant rolling live-volume number on a deep-navy dot-grid panel, paired with a transaction ticker where fraud flags light up in coral.
- **Direction:** Private-bank trading floor at night — deep navy ink surfaces, gold-leaf accent, coral for risk, cyan for flow; Space Grotesk display over Manrope text; dark by default (light mode = ivory banknote paper with a navy-gold accent).
- **Signature detail:** The branch digital twin with drifting customer dots, ATM cash bars, vault temperature and pulsing alert outlines, plus a 30-minute replay scrubber.
- **Next step:** Click a branch on the map → its twin → see which ATM is running dry; approve CIT cash orders from the replenishment queue; shock the policy rate in Forecast Lab; ask CoWork follow-ups in English or Turkish.
- **Trust:** Every panel names its period; history comes from `DAILY_BANKING` through the last complete day; live numbers are a rolling 24 h; backtest WAPE is printed on every forecast chart. All data is synthetic.
