-- Snow Mart retail demo — 07: semantic view and Cortex Agent (shown as "CoWork" in the app)
-- Requires 06_forecasting_and_replenishment.sql (FORECAST_RESULTS, REPLENISHMENT_PLAN).

CREATE OR REPLACE SEMANTIC VIEW DEMO.RETAIL.RETAIL_SV
TABLES (
  sales AS DEMO.RETAIL.DAILY_SALES PRIMARY KEY (date_day, store_id, product_id) COMMENT='Daily sales by store and product',
  stores AS DEMO.RETAIL.STORES PRIMARY KEY (store_id) COMMENT='Store master: location, region, format',
  products AS DEMO.RETAIL.PRODUCTS PRIMARY KEY (product_id) COMMENT='Product/SKU master with category, brand, supplier, price',
  cal AS DEMO.RETAIL.CALENDAR PRIMARY KEY (date_day) COMMENT='Calendar with holidays and weather',
  inventory AS DEMO.RETAIL.V_INVENTORY_STATUS PRIMARY KEY (store_id, product_id) COMMENT='Current inventory position and stock status per store and SKU',
  replen AS DEMO.RETAIL.REPLENISHMENT_PLAN PRIMARY KEY (store_id, product_id) COMMENT='Forecast-driven replenishment recommendations',
  forecast AS DEMO.RETAIL.FORECAST_RESULTS PRIMARY KEY (region, category, forecast_date) COMMENT='90-day ML demand forecast by region and category (units)'
)
RELATIONSHIPS (
  sales_store AS sales(store_id) REFERENCES stores,
  sales_product AS sales(product_id) REFERENCES products,
  sales_cal AS sales(date_day) REFERENCES cal,
  inv_store AS inventory(store_id) REFERENCES stores,
  inv_product AS inventory(product_id) REFERENCES products,
  rep_store AS replen(store_id) REFERENCES stores,
  rep_product AS replen(product_id) REFERENCES products
)
FACTS (
  sales.units_sold AS units_sold, sales.revenue AS revenue, sales.cogs AS cogs, sales.gross_margin AS gross_margin, sales.discount_pct AS discount_pct,
  inventory.on_hand_units AS on_hand_units, inventory.on_order_units AS on_order_units, inventory.inventory_value AS inventory_value,
  inventory.revenue_at_risk AS revenue_at_risk, inventory.days_of_supply AS days_of_supply, inventory.suggested_order_qty AS suggested_order_qty,
  replen.recommended_order_qty AS recommended_order_qty, replen.forecast_30d_units AS forecast_30d_units, replen.days_until_stockout AS days_until_stockout,
  forecast.forecast_units AS forecast_units, forecast.lower_bound AS lower_bound, forecast.upper_bound AS upper_bound
)
DIMENSIONS (
  sales.sale_date AS date_day WITH SYNONYMS=('date','day','order date') COMMENT='Sales date',
  sales.sale_month AS DATE_TRUNC('month', date_day) COMMENT='Sales month',
  sales.sale_week AS DATE_TRUNC('week', date_day) COMMENT='Sales week',
  sales.on_promo AS on_promo COMMENT='Whether the item was on promotion that day',
  stores.store_name AS store_name WITH SYNONYMS=('store','location'), stores.city AS city, stores.state AS state,
  stores.region AS region WITH SYNONYMS=('territory','area') COMMENT='Northeast, Midwest, South, West',
  stores.store_format AS store_format COMMENT='Flagship, Superstore, Express',
  products.sku AS sku, products.product_name AS product_name WITH SYNONYMS=('item','product'),
  products.category AS category WITH SYNONYMS=('department'), products.subcategory AS subcategory, products.brand AS brand, products.supplier AS supplier WITH SYNONYMS=('vendor'),
  cal.holiday AS holiday COMMENT='Holiday/event name e.g. Black Friday', cal.is_weekend AS is_weekend,
  inventory.stock_status AS stock_status COMMENT='Out of Stock, Critical, Reorder, Healthy, Overstock',
  inventory.inv_region AS region, inventory.inv_category AS category,
  replen.priority AS priority COMMENT='Replenishment urgency: URGENT, SOON, OK',
  replen.projected_stockout_date AS projected_stockout_date,
  forecast.forecast_date AS forecast_date, forecast.forecast_region AS region, forecast.forecast_category AS category
)
METRICS (
  sales.total_revenue AS SUM(sales.revenue) WITH SYNONYMS=('sales','revenue','turnover') COMMENT='Net revenue after discounts',
  sales.total_units AS SUM(sales.units_sold) WITH SYNONYMS=('units','volume'),
  sales.total_gross_margin AS SUM(sales.gross_margin) WITH SYNONYMS=('profit','margin dollars'),
  sales.gross_margin_pct AS DIV0(SUM(sales.gross_margin), SUM(sales.revenue)) COMMENT='Gross margin as fraction of revenue',
  sales.avg_selling_price AS DIV0(SUM(sales.revenue), SUM(sales.units_sold)),
  inventory.total_on_hand AS SUM(inventory.on_hand_units),
  inventory.total_inventory_value AS SUM(inventory.inventory_value) COMMENT='Inventory at cost',
  inventory.total_revenue_at_risk AS SUM(inventory.revenue_at_risk) COMMENT='Revenue at risk from low/out-of-stock SKUs over lead time',
  inventory.stockout_count AS COUNT_IF(inventory.on_hand_units = 0) WITH SYNONYMS=('out of stocks','OOS'),
  inventory.avg_days_of_supply AS AVG(inventory.days_of_supply),
  replen.total_recommended_order_qty AS SUM(replen.recommended_order_qty),
  forecast.total_forecast_units AS SUM(forecast.forecast_units) WITH SYNONYMS=('predicted demand','forecast')
)
COMMENT='Snow Mart retail analytics: sales, inventory, forecast and replenishment';

-- Quick check
SELECT * FROM SEMANTIC_VIEW(DEMO.RETAIL.RETAIL_SV DIMENSIONS stores.region METRICS sales.total_revenue, sales.gross_margin_pct) ORDER BY 2 DESC;

CREATE OR REPLACE AGENT DEMO.RETAIL.RETAIL_AGENT
COMMENT='Snow Mart retail copilot: sales, inventory, forecast and replenishment'
PROFILE='{"display_name":"Snow Mart Retail Copilot","color":"blue"}'
FROM SPECIFICATION $$
models:
  orchestration: auto
instructions:
  response: "You are Snow Mart's retail operations copilot for merchants, store managers and supply-chain planners. Lead with the direct answer and key number, then 2-3 concise business insights and a recommended action. Format currency as $ with K/M suffixes. Use charts for trends and comparisons."
  orchestration: "Use the Retail Analytics tool for all questions about sales, revenue, margin, units, stores, regions, products, categories, inventory, stockouts, revenue at risk, demand forecasts and replenishment. Default time range for sales questions is the last 30 days unless specified. For 'what should I reorder' use replenishment priority URGENT first."
  sample_questions:
    - question: "Which regions grew revenue the most in the last 90 days vs the prior 90 days?"
    - question: "What are the top 10 SKUs by revenue at risk from stockouts?"
    - question: "Show forecast demand for Electronics next 30 days by region"
    - question: "Which URGENT replenishment items should I order from Supplier A?"
    - question: "How did Black Friday perform by category this year vs last year?"
tools:
  - tool_spec:
      type: cortex_analyst_text_to_sql
      name: retail_analytics
      description: "Snow Mart sales (daily by store and SKU), stores, products, calendar/holidays, current inventory and stock status, 90-day ML demand forecast by region and category, and forecast-driven replenishment plan."
  - tool_spec:
      type: data_to_chart
      name: data_to_chart
      description: "Generate visualizations from query results"
tool_resources:
  retail_analytics:
    semantic_view: DEMO.RETAIL.RETAIL_SV
    execution_environment:
      type: warehouse
      warehouse: ADAPTIVE_WH
$$;

-- Same call the app makes (POST /api/agent)
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('DEMO.RETAIL.RETAIL_AGENT',
  '{"messages":[{"role":"user","content":[{"type":"text","text":"What is total revenue by region in the last 30 days?"}]}]}') AS resp;
