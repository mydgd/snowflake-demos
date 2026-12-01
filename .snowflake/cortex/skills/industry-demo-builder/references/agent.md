# Semantic view + Cortex Agent ("CoWork")

Reference: `templates/sql/07_semantic_view_and_agent.sql`.

## Semantic view (DDL, no YAML needed)
- TABLES: fact, every dimension, state status view, action/plan table, forecast results — each with a PRIMARY KEY (the forecast: region, category, date).
- RELATIONSHIPS: fact → dims; state/plan → site and item. The forecast table can stand alone.
- FACTS: numeric columns. DIMENSIONS: add SYNONYMS (store/location, item/product, vendor) and COMMENTs listing the enum values (statuses, priorities, regions).
- When the same column name appears in several tables, give the dimension a unique name: `inventory.inv_region AS region`.
- METRICS: total value, volume, margin, margin %, average price, total state, value at risk, stock-out count (`COUNT_IF`), forecast total.
- Test: `SELECT * FROM SEMANTIC_VIEW(<sv> DIMENSIONS stores.region METRICS sales.total_revenue)`.

## Agent
```sql
CREATE OR REPLACE AGENT <DB>.<SCHEMA>.<X>_AGENT
PROFILE='{"display_name":"<Company> CoWork"}'
FROM SPECIFICATION $$
models: { orchestration: auto }
instructions:
  response: "<persona>. Lead with the direct answer and key number, then 2-3 insights and a recommended action. Currency $ with K/M."
  orchestration: "Use <tool> for all questions about … Default time range last 30 days."
  sample_questions: [ ...5 industry questions... ]
tools:
  - tool_spec: { type: cortex_analyst_text_to_sql, name: <x>_analytics, description: "..." }
  - tool_spec: { type: data_to_chart, name: data_to_chart, description: "Generate visualizations" }
tool_resources:
  <x>_analytics: { semantic_view: <DB>.<SCHEMA>.<X>_SV, execution_environment: { type: warehouse, warehouse: <WH> } }
$$;
```

## Calling it from the app (simplest and reliable)
```sql
SELECT SNOWFLAKE.CORTEX.DATA_AGENT_RUN('<DB>.<SCHEMA>.<X>_AGENT', ?) AS RESP   -- bind: JSON {messages:[{role, content:[{type:'text',text}]}]}
```
The response JSON has a `content[]` array with these item types:
- `text`: the answer, which can arrive in several chunks; join them.
- `tool_result`: walk it recursively for `sql` and `result_set` (`data` + `resultSetMetaData.rowType[].name`).
- `tool_use`, `table`, `suggested_queries`, `thinking`: ignored by the app.

Reference implementation: `templates/app/app/api/agent/route.ts`.
- **Language:** when the UI is TR, append `(Lütfen yanıtını Türkçe ver. Para birimi USD; tablo ve kolon adlarını değiştirme.)` to the last user turn.
- **History:** send the last 8 turns of the conversation.
