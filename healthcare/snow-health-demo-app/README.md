# Snow Health Care Control Tower

Live hospital-network operations for **Snow Health**, a fictional network of **8 hospitals** in Turkey
(Istanbul Avrupa, Istanbul Anadolu, Ankara, Izmir, Bursa, Antalya, Adana, Trabzon) with 12 departments each.
Bilingual (EN | TR), dark by default, same palette as the Snow Shop Product Analytics demo. **Synthetic data only — no PHI.**

| Page | What it shows | Snowflake objects |
|---|---|---|
| Command Center `/` | Live "patients in a bed" counter, patient-flow ticker, arrivals/admissions/discharges per minute, 30-day KPIs vs prior, admissions + occupancy with flu season and holidays, live alerts, hospital map (click → twin), service lines | `LIVE_PATIENT_EVENTS`, `BED_STATE`, `LIVE_ZONE_SENSORS`, `DAILY_ACTIVITY` |
| Patient Flow `/analytics` | Region / department / period filters in the URL; YoY monthly admissions, flu season vs respiratory demand, department mix, ED weekday × hour heat map, campaign lift, hospital leaderboard | `V_ACTIVITY_ENRICHED`, `ED_HOURLY`, `CALENDAR` |
| Operations `/operations` | Bed board (hospital × department), forecast-driven action queue (open overflow beds, call in nurses, supply orders) with write-back, supply status, 180-day supply trend, action log | `V_BED_STATUS`, `CAPACITY_PLAN`, `V_SUPPLY_STATUS`, `SUPPLY_HISTORY`, `HC_ACTIONS` |
| Forecast Lab `/forecast` | 90-day ML admissions forecast with interval; levers for flu severity, elective backlog, staffed beds, length of stay, overflow beds, heatwave; peak occupancy, diverted patients, revenue and margin vs baseline; bed runway; feature importance | `FORECAST_RESULTS`, `FORECAST_BACKTEST`, `FORECAST_FEATURE_IMPORTANCE`, `V_BED_STATUS` |
| Digital Twin `/twin?hospital=` | SVG hospital floor (ED triage, ED bays, ICU, wards, OR, pharmacy, discharge lounge, ambulance bay), occupancy colour, patient dots, alert pulses, nurse gaps, 30-minute replay, zone detail, supplies to watch, event feed | `HOSPITAL_ZONES`, `LIVE_ZONE_SENSORS`, `V_BED_STATUS`, `CAPACITY_PLAN` |
| CoWork `/assistant` + floating popup | Cortex Agent `HC_AGENT` over semantic view `HC_SV` | `DEMO.HEALTHCARE.HC_AGENT` |

All objects live in `DEMO.HEALTHCARE`; setup SQL is in `healthcare/sql/01..07`, the notebook in
`healthcare/Machine Learning/healthcare_forecasting.ipynb`.

## Live stream
While the app is open and LIVE is on, the browser POSTs `/api/live` every 5 s. The server (throttled to one batch per 4 s)
calls `SP_STREAM_HC_EVENTS(n)` fire-and-forget: 15–40 patient events, bed movements, supply consumption and one sensor snapshot
per hospital zone with rule-based alerts (ICU near capacity, ED wait > 4 h, supply shortage, ward full). Closed tab or LIVE off =
no warehouse work.

## Design brief
- **Who / when:** a hospital COO or bed manager on a big screen at the morning huddle, or a seller in a customer demo.
- **One question:** "Where is the pressure right now, and what should we do?"
- **Focal element:** the live "patients in a bed" counter and patient-flow ticker on the Command Center.
- **Signature:** the hospital Digital Twin.
- **Next step:** map → twin → act in Operations → test the winter plan in the Forecast Lab → ask CoWork.
- **Palette:** Snowflake blue brand (`#29b5e8`), mint signal for discharges / good news, dark graphite panels, amber for ED, rose for risk.

## Deploy
`app.yml` (version 2) targets `DEMO.HEALTHCARE.SNOW_HEALTH_DEMO_APP` on `ADAPTIVE_WH`, serverless. Because the app is nested
under `healthcare/`, deploy with the CLI from a copy:

```bash
rm -rf ~/snow-health-demo-app && cp -r "/workspace/healthcare/snow-health-demo-app" ~/snow-health-demo-app
cd ~/snow-health-demo-app && snow app deploy
```
