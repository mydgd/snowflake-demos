# Forecasting notebook blueprint

Path: `<folder>/Machine Learning/<x>_forecasting.ipynb`. Load the `notebooks-in-workspaces` skill first.
Create an empty .ipynb with `write`, `open_file` it, then `add_cells`. SQL cells need `result_variable_name`.
Charts: **matplotlib** (altair is not installed). SQL results may be Snowpark or pandas:
`df = x.copy() if isinstance(x, pd.DataFrame) else x.to_pandas()`; then lower-case the column names.

| # | Cell | Type |
|---|---|---|
| 1 | Title + story (markdown) | md |
| 2 | `USE SCHEMA <DB>.<SCHEMA>;` | sql |
| 3 | Weekly value by category | sql |
| 4 | Stacked area chart (seasonality, event peaks) | py |
| 5 | Promo lift + main-event lift by category | sql |
| 6 | Explain series and features | md |
| 7 | `FCST_TRAIN` view: series = region ‖ ' \| ' ‖ category, ts, target, exogenous features | sql |
| 8 | `FCST_TRAIN_BT` = train until 60 days ago | sql |
| 9 | `CREATE SNOWFLAKE.ML.FORECAST <X>_DEMAND_BT(...)` | sql |
| 10 | Backtest → `FORECAST_BACKTEST` + MAPE/WAPE by category | sql |
| 11 | Production model (md) | md |
| 12 | `<X>_DEMAND_MODEL` on full history, `CONFIG_OBJECT => {'on_error':'skip'}` | sql |
| 13 | `FCST_FUTURE` view: next 90 days of known features from CALENDAR + PROMOTIONS | sql |
| 14 | `FORECAST_RESULTS` (forecast, lower, upper; clamp at 0) | sql |
| 15 | History + forecast union for charting | sql |
| 16 | Forecast chart with 95% band | py |
| 17 | `FORECAST_FEATURE_IMPORTANCE` via `!EXPLAIN_FEATURE_IMPORTANCE()` | sql |
| 18 | Action plan (md) | md |
| 19 | Action table (e.g. `REPLENISHMENT_PLAN`): allocate the forecast to site × item by recent mix (`RATIO_TO_REPORT`); days until stock-out; recommended order = demand × (lead + 14) + safety − on hand − on order; priority URGENT/SOON/OK | sql |
| 20 | Output table map (md) | md |

Reference SQL: `templates/sql/06_forecasting_and_replenishment.sql`. Expect a WAPE of 2–10% on the synthetic data.
Run all, `get_cell_results`, fix until green, and save the same SQL to `<folder>/sql/06_*.sql`.

Forecasting takes roughly 3–5 minutes for ~32 series × ~1,000 days.
