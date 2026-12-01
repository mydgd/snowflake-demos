# Demo guide (HTML, two tabs)

Every demo ships `<folder>/docs/<x>_demo_guide.html`: one self-contained file that opens offline and in the Snowflake
report viewer. Tab 1 is **Flow & Architecture**, tab 2 is **Demo Script**.

## How to build it
1. Load the `html-authoring` skill. The template already follows its rules: marker meta, metadata block with section ids, no inline handlers, no network calls, `light-dark()` colours, tables in `overflow-x` wrappers.
2. Write a content JSON (schema below). Use `templates/docs/retail_guide.json` as the worked example; it is the actual Snow Mart guide.
3. Render it:
   ```bash
   python3 <skill>/scripts/build_guide.py content.json "/workspace/<folder>/docs/<x>_demo_guide.html"
   ```
4. Check the JSON blocks parse and the script passes `node --check`. Confirm every object named in the guide exists (`SHOW …` / `INFORMATION_SCHEMA`).
5. Ask whether to publish it as a report (the `snowflake-publish-report` skill); publish only after the user confirms.

## Content JSON schema
```json
{
 "title": "...", "eyebrow": "...", "subtitle": "...",
 "accent": {"light": "#hex", "dark": "#hex"},
 "sources": ["<folder>/sql/01_....sql", "..."],
 "facts": [{"k": "App", "v": "Open …", "href": "https://<app-url>"}, {"k": "Schema", "v": "DB.SCHEMA"}],
 "layers": [{"name": "Sources", "items": [{"title": "...", "detail": "...", "objects": ["TABLE_A", "TABLE_B"]}]}],
 "flow": [{"page": "Command Center", "proves": "...", "feature": "Snowflake capability"}],
 "live": {"title": "How the live data works", "intro": "...", "bullets": ["..."]},
 "objects": [{"type": "Table", "name": "DB.SCHEMA.X", "purpose": "..."}],
 "script": {
   "duration": "...", "prep": ["..."],
   "steps": [{"time": "0:00", "title": "Hook", "click": "...", "say": "...", "proof": "..."}],
   "questions": [{"en": "...", "tr": "...", "note": "optional"}],
   "faq": [{"q": "...", "a": "..."}],
   "close": "..."
 },
 "footer": "..."
}
```

## Content rules
- **Architecture:** 4 layers, left to right: Sources → Live → AI & ML → Snowflake App. Use real object names.
- **Flow:** one card per app page, in demo order. Say what the page *proves* and which feature carries it.
- **Script:** about 10 steps over about 12 minutes. Each step needs a concrete click, a one-sentence "say" and a proof point.
  - Include a write-back step and a forecast/what-if step.
  - Include CoWork asked in English and then Turkish.
- **Questions:** 6 CoWork questions with Turkish translations. Mark write-action questions with a `note`.
- **FAQ:** cover real-time vs synthetic, accuracy, security/RBAC, where the app runs, and cost.
- **Accent:** use the app's accent colour (the light variant must stay readable on white).
