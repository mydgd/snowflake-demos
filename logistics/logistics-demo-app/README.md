# Snow Logistics Control Tower

Live European road-freight demo on Snowflake App Runtime (Next.js). Data lives in `DEMO.LOGISTICS`
(see `logistics/sql/01–07`); the forecast notebook is `logistics/Machine Learning/logistics_forecasting.ipynb`.

## Design brief
- **Who / when:** a seller on a big screen in front of a 3PL / parcel network operations team.
- **One question:** "What is moving across my European network right now, and where will it jam tomorrow?"
- **Focal element:** the live parcel counter and the road map of Europe with moving trucks.
- **Signature:** the hub digital twin (docks, sorter loops, cold room, yard) driven by live sensors.
- **Next steps:** map → hub twin → Operations (book extra linehaul trucks) → Forecast Lab (what-if) → ask CoWork.
- **Palette:** deep navy panels, teal for flow, slate neutrals, amber for watch, red only for risk. Dark by default.
- **Map:** Leaflet with a bundled SVG vector basemap of Europe (`lib/basemap-europe.json`, Natural Earth public-domain data): countries, regional borders, lakes, rivers, motorways, main roads and city labels, themed for light and dark. No tiles, no external hosts.

## Pages
| Route | Purpose |
|---|---|
| `/` | Control Tower: live scan stream, KPIs, Europe road map (hubs, lanes, trucks), alerts, hubs at risk |
| `/network` | Monthly YoY, on-time by corridor, segment mix, service levels, sorter heat strip, top lanes, hub leaderboard |
| `/operations` | Hub capacity status, pressure map, ML linehaul plan with **Book trucks** → `LINEHAUL_BOOKINGS` |
| `/forecast` | Forecast Lab: levers (surge, diesel, drivers, weather, Express upgrade, Alpine closure) over the ML forecast |
| `/twin?hub=` | Hub digital twin with 30-minute replay |
| `/assistant` | CoWork (Cortex Agent `DEMO.LOGISTICS.LOGISTICS_AGENT`) — also a floating popup on every page |

Live data streams only while the app is open and LIVE is on (`SP_STREAM_LOGISTICS_EVENTS`, throttled to one call per 4 s).
