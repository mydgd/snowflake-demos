# Live streaming pattern

Goal: numbers visibly move during the demo, and **cost is zero when nobody is watching**.

## Design
- A SQL stored procedure `SP_STREAM_<X>_EVENTS(N INT) RETURNS STRING` (reference: `templates/sql/05_streaming_procedure.sql`). Each call:
  1. inserts N live transactions (random site, item, channel, payment, units),
  2. MERGE-decrements the state table (with a 30% chance of auto-replenishment when it hits 0),
  3. inserts one sensor snapshot per twin zone per site (occupancy driven by hour of day, temperature with rare breaches, fill % derived from state, queue length) with the alert computed inline,
  4. trims live tables (24 h of transactions, 30 min of sensors).
- The app's `POST /api/live` calls the SP **fire-and-forget**, throttled server-side (`MIN_TICK_MS = 4000`, a `tickInFlight` guard on `globalThis`), then returns the feed (totals, per-minute series, last 14 transactions, channel mix, latest alerts).
- The browser polls every 5 s with React Query (`refetchInterval`, `refetchIntervalInBackground: false`) only while LIVE is on. Hidden tab or LIVE off = no calls.

## Gotchas
- `RETURNS VARIANT` + `OBJECT_CONSTRUCT` breaks the SAR SDK JSON results (`RESULT_CONVERSION_UNSUPPORTED`). Return a STRING.
- The SP takes ~3–4 s. Never `await` it inside the request, or polls pile up.
- Compute the alert in the INSERT (subquery) instead of a follow-up UPDATE: one statement fewer per tick.
- Vary the fill % per zone (`MOD(zone_no*7 + site_id, 5)` factor) so zones in the same category don't look identical.
