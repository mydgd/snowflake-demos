# App blueprint (Next.js on Snowflake App Runtime)

Load the `snowflake-apps` skill and scaffold the **nextjs** template into `<folder>/<x>-demo-app`. If scaffold
can only write to the workspace root, scaffold there, copy into `<folder>/`, and delete the root copy.
Then copy `templates/app/**` over the project (same relative paths) and write the industry pages.

## Shell (from templates/app)
| File | Purpose |
|---|---|
| `app/layout.tsx` | Theme → Query → LiveProvider → LanguageProvider → AppHeader + page + AgentPopup; dark by default; fonts Space Grotesk + Manrope (`@fontsource-variable/*`) |
| `app/globals.css` | Palette tokens (dark: ink #07090e, signal lime #c6f432, coral risk, teal flow), `.bg-dotgrid`, `.rise`, `.pulse-dot`, `.flash-in` |
| `components/app-header.tsx` | Logo, nav (NAV_ITEMS, translated), LIVE switch, EN/TR switch, theme toggle. **No command palette.** |
| `components/language-provider.tsx` + `lib/i18n.ts` | `useT()`, a module-level `tr()`; English-keyed dictionary; children keyed by language so everything re-renders; formatters read `getLang()` |
| `components/live-provider.tsx` | Polls `/api/live` every 5 s while LIVE is on, exposes `feed` and `tick` |
| `components/agent-popup.tsx` + `components/chat-panel.tsx` | Floating "Ask CoWork" button with a 420×620 chat window (New chat, open full page, Esc to close); the same ChatPanel powers `/assistant` |
| `components/kit.tsx` | Page, Hero, Panel, Kpi, Delta, Segmented, Select, Loading, Failed, money/num/pct/dollars/shortDate (TR-aware: `$1,2 Mn`, `%41,2`), region/category options |
| `components/animated-number.tsx` | Rolling live counter |
| `lib/data.ts` | `rows(sql, binds)`: lower-cases keys, numeric strings → numbers |
| `lib/simulate.ts` | What-if engine (levers → demand multipliers, supply plan, stock-outs, lost sales) + presets |
| `lib/use-url-state.ts` | Filters in the query string (needs a `<Suspense>` wrapper in page.tsx) |
| `app/api/live/route.ts`, `app/api/agent/route.ts` | Stream + CoWork routes |

## Pages (rename to the industry vocabulary)
1. **Command Center `/`**: dark hero panel with a giant live value counter, txns/avg/units, per-minute sparkline, transaction ticker; 5-KPI strip (30 d vs prior); daily value vs last year with event markers; site constellation map (SVG lat/lon, size = value, colour = growth, click → twin); live alerts; channel mix bar.
2. **Analytics `/sales`**: filters in the URL (region, category, 30/90/365 d); YoY monthly lines; category mix & margin bars (click to filter); promo lift bars; weekday × hour heat strip; top-10 items; site leaderboard.
3. **Operations `/inventory`**: status share bar with counts; value at risk by category; days-of-supply histogram; 180-day state trend; forecast-driven action queue with checkboxes and an **Approve** button → `POST /api/inventory/po` (server re-reads quantities, 7-day dedupe).
4. **Forecast Lab `/forecast`**: lever sliders + presets; dark outcome panel (demand, revenue, margin, fill rate, lost sales vs baseline, stock-out day); actual + ML forecast + interval + scenario + lost-sales bars; inventory runway vs baseline with safety line; feature importance; backtest WAPE in the subtitle.
5. **Digital Twin `/twin?store=`**: SVG floor plan from the zones table, fill colour by state, drifting shopper dots, fill bars, pulsing alert outlines, cooler temperatures, queue; 30-minute replay scrubber; zone detail (shoppers/fill/temp, sparkline, "Restock first" list); open alerts; tills feed.
6. **CoWork `/assistant`**: full-height ChatPanel.

All API routes: `export const dynamic = 'force-dynamic'`, owner's rights, allow-list filter values and bind them, `Promise.all` the queries, `TO_CHAR` dates in SQL.

## i18n checklist
- Wrap every visible string with `t('English')` (or `tr` imported as `t` in client files). Add the Turkish to `lib/i18n.ts`.
- Translate data values for display only (categories, regions, formats, channels, statuses, zone names, alerts, holiday names); keep the English values in queries and URLs.
- Use `monthNames()` / `dayNames()` / `shortDate()` from kit; never hard-code month names.
- Dictionary keys must be unique (duplicate keys fail the TypeScript build).

## Design brief (write it in the app README)
Who/when: a seller on a big screen. One question: "What is happening right now and what should I do?"
Focal element: the live counter. Signature: the digital twin. Next step: map → twin → act; Forecast Lab; ask CoWork.
Vary the palette per industry (e.g. banking: deep navy + gold; energy: graphite + amber; healthcare: slate + mint) but keep the dark hero panels.
