# Data model pattern

Synthetic, but realistic enough that charts tell a story. Reference: `templates/sql/01–04`.

## Tables (rename per concept map)
| Retail name | Generic role | Grain / size |
|---|---|---|
| STORES | SITES: id, name, city, region, format, lat/lon, size | 15–30 rows; real city coordinates for the map |
| PRODUCTS | ITEMS: id, code, name, category, subcategory, brand/supplier, price, cost, lead time, price_elasticity | 100–300 rows; 6–10 categories |
| CALENDAR | date, dow, weekend, holiday/event name, temperature proxy | 2024-01-01 → today+90 (future rows feed the forecast) |
| PROMOTIONS | campaigns: category, start/end, discount | ~1 every 12 days |
| CUSTOMERS | optional segment table | 10–50k rows |
| DAILY_SALES | DAILY FACT: site × item × day volume, value, cost, margin, on_promo | 2–6M rows (fine on an XS–S warehouse) |
| INVENTORY | STATE: current level, reorder point, safety stock, on order, avg daily | site × item |
| INVENTORY_HISTORY | STATE history by site × category, 180 days | |
| STORE_FOOTFALL | hourly traffic per site, 365 days, lunch/evening peaks | |
| STORE_ZONES | twin layout: zone_id, name, category, type, x, y, w, h (SVG 810×560) | 13 zones × sites |
| LIVE_TRANSACTIONS / LIVE_ZONE_SENSORS | live tables written by the stream SP | trimmed to 24 h / 30 min |
| PURCHASE_ORDERS | ACTION table written by the app | |

## Demand formula (keeps charts believable)
```
lam = base(category × site format × item mix)
    × (1 + 0.15 × years_since_start)                 -- trend
    × weekday factor (Sat/Sun 1.3, Fri 1.1, else 0.92)
    × Q4/seasonal ramp per category
    × event multiplier (Black Friday 1.6–3.5 by category …)
    × weather effect for sensitive categories
    × (1 + |elasticity| × discount)  when on promo
units = ROUND(lam × (0.65 + UNIFORM(0,70)/100))
```
Store `price_elasticity` per item: the Forecast Lab uses it, and promo-lift charts then agree with the simulation.

## State table
- `safety_stock = 1.65 × sd_daily × sqrt(lead_time)`; `reorder_point = avg_daily × lead_time + safety_stock`.
- Seed a deliberate mix: ~6% zero, ~15% critical, ~12% overstock, rest healthy, so every status shows in the UI.

## Views
- `V_<FACT>_ENRICHED`: fact joined to all dimensions (used by the notebook, app and SV).
- `V_<STATE>_STATUS`: days of supply, value, status bucket (Out/Critical/Reorder/Healthy/Overstock), suggested order, revenue at risk.

## Rules
- `RANDOM()` takes only constant seeds; use `UNIFORM(a,b,RANDOM())` per row.
- Use `CROSS JOIN m`, not `JOIN … USING(x), m`.
- Do not alias a column `over`, `value` or other keywords.
- Keep data ending yesterday; the live stream represents "today".
