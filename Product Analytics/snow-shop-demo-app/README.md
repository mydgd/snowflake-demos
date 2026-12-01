# Snow Shop Product Analytics

Live product analytics for **Snow Shop**, a fictional online store selling on **Web, iOS and Android** in 8 markets
(US, CA, GB, DE, TR, AE, JP, AU · 4 regions) across 8 product categories. Bilingual (EN | TR), dark by default.

| Page | What it shows | Snowflake objects |
|---|---|---|
| Command Center `/` | Live order revenue counter, clickstream ticker, events/min, 30-day KPIs vs prior, orders + revenue with shopping events, service health grid, live alerts, market map, categories, platform mix | `LIVE_SHOP_EVENTS`, `LIVE_SERVICE_METRICS`, `DAILY_KPIS`, `CATEGORY_DAILY` |
| Analytics `/analytics` | Event segmentation, lifecycle funnel by channel, session funnel by platform, weekly retention cohorts, retention curve, DAU/WAU/MAU, A/B results | `SHOP_EVENTS`, `V_FUNNEL`, `V_SESSION_FUNNEL`, `USER_ACTIVITY`, `RETENTION_CURVE`, `V_ENGAGEMENT`, `V_AB_RESULTS` |
| Metric Tree `/tree` | Revenue = Sessions × Conversion × AOV, 8 inputs, correlation-weighted links, A/B + budget strategy cards, side panel with Ask CoWork | `DAILY_KPIS`, `USER_SUMMARY`, `V_AB_RESULTS`, `MARKETING_BUDGET_PLAN` |
| User Flows `/flows` | Mixpanel-style Sankey from raw sessions: anchor event, before/after, 3–6 steps, breakdown by platform / region / channel / country | `SHOP_EVENTS` |
| Operations `/operations` | Campaign builder, live services to scale, forecast-driven checkout capacity plan, LTV-driven budget plan, action log, checkout health | `SHOP_ACTIONS` (write-back), `CAPACITY_PLAN`, `MARKETING_BUDGET_PLAN`, `V_PLATFORM_HEALTH` |
| Forecast Lab `/forecast` | ML forecast of orders + revenue with interval and a what-if scenario: discount, campaign spend, push, release uplift, latency, outage, competitor promo | `FORECAST_RESULTS`, `FORECAST_BACKTEST`, `FORECAST_FEATURE_IMPORTANCE` |
| CoWork `/assistant` + floating popup | Cortex Agent `SNOW_SHOP_AGENT` over semantic view `SNOW_SHOP_SV` | `DEMO.PRODUCT_ANALYTICS.SNOW_SHOP_AGENT` |

All objects live in `DEMO.PRODUCT_ANALYTICS`; setup SQL is in `Product Analytics/sql/01..07`, the notebook in
`Product Analytics/Machine Learning/snow_shop_forecasting.ipynb`.

## Live stream
While the app is open and LIVE is on, the browser POSTs `/api/live` every 5 s. The server (throttled to one batch per 4 s)
calls `SP_STREAM_SHOP_EVENTS(n)` fire-and-forget: 40–120 clickstream events plus one health snapshot per service × region,
with rule-based alerts (capacity saturation, checkout error spike, p95 latency above SLO, conversion drop). Closed tab or
LIVE off = no warehouse work.

## Design brief
- **Who / when:** a product or growth lead on a big screen in a weekly business review, or a seller in a customer demo.
- **One question:** "What are shoppers doing right now, which lever moves revenue, and what should we do next?"
- **Focal element:** the live order-revenue counter and clickstream on the Command Center.
- **Signature:** the Metric Tree (revenue decomposed into measured drivers) and User Flows (real session paths).
- **Next step:** tree → flows → Forecast Lab → act in Operations → ask CoWork.
- **Palette:** Snowflake blue brand (`#29b5e8`), mint signal for orders (`#2ee6b0`), dark graphite panels.

## Deploy
`app.yml` (version 2) targets `DEMO.PRODUCT_ANALYTICS.SNOW_SHOP` on `ADAPTIVE_WH`, serverless. Because the app is nested
under `Product Analytics/`, deploy with the CLI from a copy:

```bash
rm -rf ~/snow-shop-demo-app && cp -r "/workspace/Product Analytics/snow-shop-demo-app" ~/snow-shop-demo-app
cd ~/snow-shop-demo-app && snow app deploy
```
