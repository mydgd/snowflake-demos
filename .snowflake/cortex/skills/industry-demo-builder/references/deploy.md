# Deploy

## app.yml (version 2)
```yaml
version: 2
runtime: node
name: <X>_DEMO_APP
database: <DB>
schema: <SCHEMA>
query_warehouse: <WH>
label: '<Company> Control Tower'
description: '...'
icon: public/icon.svg
install:            # required once package.json changes (fonts) — the scaffolded lockfile no longer matches
  commands:
    - ['npm', 'install', '--include=dev']
build:
  commands:
    - ['npm', 'run', 'build']
    - ['cp', '-r', '.next/static', '.next/standalone/.next']
    - ['cp', '-r', 'public', '.next/standalone']
    - ['rm', '-rf', 'node_modules']
run:
  command: ['node', '.next/standalone/server.js']
```
The scaffold defaults `database` to `USER$` (the personal DB). Set it to the demo DB so the app can be shared.

## App at the workspace root
`sar_action` `open_preview` / `deploy` / `get_deployment_status`.

## App nested under `<folder>/` (the normal case for these demos)
Workspace Preview and `sar_action` do **not** detect nested projects ("No SAR project is selected", Preview button disabled). Deploy with the CLI from a local copy instead:
```bash
rm -rf ~/<x>-demo-app && cp -r "/workspace/<folder>/<x>-demo-app" ~/<x>-demo-app
cd ~/<x>-demo-app && timeout 1500 snow app deploy
```
It uploads, builds on Snowflake (~1 min) and applies `<DB>.<SCHEMA>.<X>_DEMO_APP`; endpoint provisioning takes ~2 min, then the URL is printed.
Verify with `CALL SYSTEM$GET_APPLICATION_SERVICE_LOGS('<DB>.<SCHEMA>.<X>_DEMO_APP')` (look for "Ready").
Never run npm against `/workspace`; the build happens on Snowflake.

## Sharing
`GRANT SERVICE ROLE <DB>.<SCHEMA>.<X>_DEMO_APP!ALL_ENDPOINTS_USAGE TO ROLE <role>` (see the snowflake-apps operate skill).
