# Falcon Airways Ops Center (Snowflake App)

Bilingual (EN | TR) Next.js app on Snowflake App Runtime for **Falcon Airways**, a fictional airline hubbed at
**Dubai International (DXB)**. All data lives in `DEMO.AIRLINE` (see `airline/sql/01–07`).

## Design brief
- **Who / when:** a seller or hub-control manager showing the app on a big screen.
- **One question:** "What is happening at DXB and across the network right now, and what should we do?"
- **Focal element:** the live booking-revenue counter and passenger-journey stream (Command Center).
- **Signature:** the digital twin — DXB at its real 12/30 runway heading with Terminals 1 & 3 and Concourses A–D,
  aircraft parked on the gates Snowflake assigned, plus a real world-map route network (Natural Earth basemap,
  great-circle routes, airborne flights positioned from schedule and delay).
- **Next step:** map → twin → act (reassign gate, call standby crew, approve capacity change) → Forecast Lab → ask CoWork.
- **Palette:** "desert night" — midnight ink, dune-gold signal, falcon-red risk, gulf-teal flow.

## Pages
| Route | Purpose |
|---|---|
| `/` | Command Center: live stream, 30-day KPIs, live route map, hub status, alerts, revenue vs last year |
| `/network` | Network & revenue: YoY, region/cabin mix, Dubai calendar effect, terminal rhythm, routes, fleet |
| `/ops` | Operations: flight board with gate-conflict reassignment, crew coverage + standby call-in, ML capacity plan approvals |
| `/forecast` | Forecast Lab: ML.FORECAST baseline + what-if levers (fare, event shock, capacity, crew, sandstorm, fuel) |
| `/twin` | Digital twin: DXB airport view and route-network view, 30-minute replay |
| `/assistant` | CoWork (Cortex Agent `DEMO.AIRLINE.FALCON_AGENT`), also available as a floating popup on every page |

## Live data
While LIVE is on, the browser POSTs `/api/live` every 5 s; the server (throttled, fire-and-forget) calls
`DEMO.AIRLINE.SP_STREAM_FALCON_EVENTS`. Nothing runs when nobody is watching.

## Deploy
The project is nested in the workspace, so deploy with the CLI from a copy:
`cp -r airline/falcon-demo-app ~/falcon-demo-app && cd ~/falcon-demo-app && snow app deploy`
