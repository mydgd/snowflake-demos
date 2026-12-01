# Snow Studios Live Ops

Customer-demo mobile gaming app on Snowflake App Runtime (Next.js + React). A fictional mobile game studio,
**Snow Studios** (4 titles: Snow Crush Saga, Frost Legends, Glacier Rush, Idle Iceberg Tycoon; 6 markets; iOS + Android),
runs live ops, product analytics, A/B tests, user acquisition and LTV on one copy of the data in Snowflake.

| Page | What it shows | Snowflake objects |
|---|---|---|
| Command Center `/` | Live device-event stream (revenue counter, events/min, crashes), 30-day KPIs, DAU + revenue with live-ops events, server clusters, markets, portfolio | `LIVE_GAME_EVENTS`, `LIVE_SERVER_METRICS`, `DAILY_KPIS`, `LIVEOPS_DAILY` |
| Product Analytics `/analytics` | Amplitude / Mixpanel-style event segmentation, ordered funnel, weekly retention cohorts, retention curve + cumulative ARPU, DAU/WAU/MAU, session depth | `GAME_EVENTS`, `V_FUNNEL`, `V_RETENTION_COHORTS`, `RETENTION_CURVE`, `V_ENGAGEMENT` |
| A/B Tests `/experiments` | Per-variant results, lift, z-score, p-value, verdict, enrollment; "Ship winner" writes an action | `V_AB_RESULTS`, `AB_EXPERIMENTS`, `PLAYERS` |
| UA & LTV `/growth` | Network scorecard (CPI, ROAS D7/D30, predicted D180 LTV), LTV curves, LTV vs CPI scatter, daily UA, LTV-driven budget plan with "Apply" | `V_UA_PERFORMANCE`, `UA_DAILY`, `LTV_PREDICTIONS`, `UA_BUDGET_PLAN` |
| Devices `/devices` | Crash rate, FPS and latency by device / OS (7 days) plus the last 30 minutes of live telemetry | `V_DEVICE_HEALTH`, `LIVE_GAME_EVENTS` |
| Forecast Lab `/forecast` | 90-day `SNOWFLAKE.ML.FORECAST` of DAU and revenue + what-if levers (UA spend, CPI, discount, ad frequency, outage, live event) | `FORECAST_RESULTS`, `FORECAST_BACKTEST`, `FORECAST_FEATURE_IMPORTANCE` |
| Live Ops `/liveops` | Launch targeted offers, scale server clusters, action log, live-ops calendar | `LIVEOPS_ACTIONS`, `LIVEOPS_EVENTS`, `OFFERS`, `SERVER_CLUSTERS` |
| CoWork `/assistant` + floating popup | Cortex Agent `GAMING_AGENT` over semantic view `GAMING_SV` | `DEMO.MOBILE_GAMING.GAMING_AGENT` |

All objects live in `DEMO.MOBILE_GAMING`; setup SQL is in `gaming/sql/01..07`, the notebook in `gaming/Machine Learning/gaming_forecasting.ipynb`.

## Live stream
While the app is open and LIVE is on, the browser POSTs `/api/live` every 5 s. The server (throttled to one batch per 4 s, fire-and-forget)
calls `SP_STREAM_GAME_EVENTS(n)`: 40–120 device events (session_start, level_complete/fail, ad_impression, purchase, app_crash, session_end with
device, OS, FPS, latency, revenue) plus one health snapshot per server cluster with rule-based alerts (saturation ≥ 90%, crash spike, payment errors,
latency). Rows older than 24 h (events) / 30 min (snapshots) are trimmed, so cost stays bounded and nothing runs when nobody watches.

## Write-back
Every action button posts ids only to `/api/liveops/actions`; the server re-reads amounts from Snowflake, skips duplicates within 24 h and inserts
into `LIVEOPS_ACTIONS` (`LAUNCH_OFFER`, `SCALE_CLUSTER`, `SHIP_AB_WINNER`, `UA_BUDGET_SHIFT`).

## Deploy
`app.yml` (version 2) targets `DEMO.MOBILE_GAMING.GAMING_DEMO_APP` on `ADAPTIVE_WH`. Because the app is nested under `gaming/`, deploy with the CLI from a copy:
```bash
rm -rf ~/gaming-demo-app && cp -r "/workspace/gaming/gaming-demo-app" ~/gaming-demo-app
cd ~/gaming-demo-app && snow app deploy
```

## Design brief
- **Who / when:** a seller on a big screen with a live-ops, product or UA lead from a game studio. One question: *"What is happening in our games right now, and where do we put the next dollar?"*
- **Focal element:** the live IAP revenue counter fed by device events. **Signature:** product analytics (funnels, cohorts) on raw events with no export, joined with UA spend and predicted LTV.
- **Flow:** Command Center → Product Analytics → A/B Tests (ship a winner) → UA & LTV (apply budget plan) → Forecast Lab → Live Ops log → ask CoWork.
- **Palette:** "arcade at midnight" — deep indigo-black surfaces, electric violet primary, neon cyan for flow, hot magenta signal, coral for risk; dark hero panels. Fonts: Space Grotesk + Manrope.
- **Languages:** EN | TR switch; data values stay English in Snowflake and are translated for display.
