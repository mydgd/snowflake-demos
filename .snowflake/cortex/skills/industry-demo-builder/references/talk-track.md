# Demo talk track (≈10 min)

1. **Command Center (1 min)**: "This number is live. Every 5 seconds Snowflake generates transactions from
   20 <sites> and sensor readings from every <zone>. No pipeline to babysit, and it only runs while this screen is open."
   Point at the ticker, last-year comparison, event markers.
2. **Map → Digital Twin (2 min)**: click a shrinking site. "This is the <site> mirrored from sensors + <POS/telemetry>."
   Show a pulsing alert, click the zone → "Restock/act first" list. Scrub the 30-minute replay.
3. **Operations (2 min)**: "$X of revenue is at risk." Filter URGENT, tick rows, **Approve** → the rows are written to
   `<ACTION_TABLE>` in Snowflake.
4. **Forecast Lab (3 min)**: "Snowflake ML forecast with a WAPE of N%, trained in SQL from the notebook." Run the presets
   (event blitz → lost sales appear; supply shock → stock-out day moves earlier). "What-if in seconds, governed data."
5. **CoWork (2 min)**: open the popup on any page and ask two sample questions; switch to TR and ask in Turkish.
   Show the SQL and point out the semantic view as the governed layer.
6. **Close**: one platform, the same governed data for BI, ML, apps and agents, no data movement, and a Snowflake App deployed in minutes.
