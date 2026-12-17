# Borusan Satış Portalı · Sales Portal

A bilingual (Türkçe / English) Snowflake App Runtime app for the Borusan Otomotiv used-car demo. It sits on
`CUSTOM_DEMOS.BORUSAN_OTOMOTIV` (≈1.04B vehicle×day rows, synthetic, shaped on the real `MARKET_DATA_BRAND`
volumes) and the Snowflake ML objects built in `borusan_demo/borusan_ml_demo.ipynb`.

| View | What it shows | Snowflake objects |
|---|---|---|
| **Pazar Nabzı / Market Pulse** | 2026 7-day sale rate (focal number), Borusan vs market, monthly sales vs the real new-car market, bayram effect, brand league | `APP_MONTHLY`, `APP_BRAND`, `APP_CALENDAR_EFFECT`, `VEHICLE_MASTER` |
| **İlan Skorlama / Listing Scorer** | Live score of a described car, speed gauge, recommended price, price-vs-speed curve | `SCORE_LISTING` → registry models `SOLD_7D_CLASSIFIER`, `TIME_TO_SALE_SURVIVAL` |
| **Riskli Stok / At-risk Stock** | Still-listed Borusan cars (15 Dec 2026) overdue vs prediction and priced at/above market; per-row "Reprice" rescoring | `AT_RISK_INVENTORY`, `ACTIVE_INVENTORY`, `SCORE_LISTING` |
| **Model Sağlığı / Model Health** | Weekly ROC-AUC from the model monitor, predicted vs actual (Sept 2026 rate-cut regime shift), experiment runs | `SOLD_7D_MONITOR`, `MONITOR_BASE_ALL`, experiment `BORUSAN_SOLD_7D` |
| **Danışmana Sor / Ask the Advisor** | Chat with the Cortex Agent in the selected language; shows the SQL and result tables it used | Agent `BORUSAN_SALES_ADVISOR` (Cortex Analyst on `BORUSAN_USED_CAR_SV` + scoring tools) |

## Language

`TR | EN` toggle in the header (default Türkçe, saved in `localStorage`). All labels live in `lib/i18n.ts`;
`components/lang-provider.tsx` provides `useT()` with locale formatters (`₺2.950.000` / `TRY 2,950,000`,
`15 Ara 2026` / `Dec 15, 2026`) and display labels for data values (Benzin → Petrol, ...). The advisor route
prefixes each question with `[lang=tr]` / `[lang=en]`; the agent instructions answer in that language.

## Data access

Owner's rights only (shared demo data, no row-level security). Every query runs in an API route
(`app/api/*/route.ts`) through `@/lib/snowflake`; user input goes in as bind parameters. Warehouse: `XS_WH`.
The advisor route calls the Agent Run REST API (`snowflake.fetch`) and falls back to
`SNOWFLAKE.CORTEX.DATA_AGENT_RUN` through SQL.

The first score after the warehouse resumes takes 20–40 s (model warm-up); later scores take a few seconds.

## Run and deploy

- Preview: open `app.yml` in the workspace and press **Preview** (dev server, `npm run dev`).
- Deploy: `app.yml` (version 2) → `CUSTOM_DEMOS.BORUSAN_OTOMOTIV.BORUSAN_SALES_VELOCITY`, serverless, health check `/status`.
- Tests: `npm test` (vitest), type check `npx tsc --noEmit`. Do not run npm against the workspace mount; the
  preview and build containers install dependencies.

## Design brief

The look and feel is shared with the Borusan Oto **Servis Zekâsı** app (`Borusan_Oto_Demo/app`), so both demos read as one product: same tokens in `app/globals.css`, same icon, header, UI primitives and surfaces (`components/kit.tsx`: `Kpi`, `Panel`, `Hero`, `ChipGroup`, gauge).

- **Who and when:** Borusan used-car pricing / sales managers (and execs in the demo) deciding which cars to reprice this week.
- **The one question:** "How fast are cars selling right now, and which of ours need a price change?"
- **Focal element:** the dark hero banner with one big white number: the 2026 7-day sale rate (Pulse) or this car's 7-day probability with the semicircle gauge (Scorer).
- **Direction:** Borusan Oto house style: orange `#F26522` brand, near-black `#0E1116` dark default and warm `#F6F5F3` light mode, glass cards with a soft orange glow on the accent KPI, pill navigation with icons, system sans type with tabular numerals. Risk colours (`--risk-*`) reused for gauge and overdue badges.
- **Signature detail:** the semicircle gauge (same form as the service app's risk gauge) filling with the 7-day sale probability.
- **Next step:** hero CTAs go to the scorer or the advisor; score → recommended price; at-risk list → "Reprice" rescores at the suggested price. Tab and brand filter live in the URL.
- **Trust:** synthetic data as of 15 Dec 2026 (stated in footer); headline KPIs checked against direct `VEHICLE_MASTER` queries; model metrics come from the registry, experiment runs and model monitor.
