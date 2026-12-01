# Gotchas from the reference build

| Symptom | Cause | Fix |
|---|---|---|
| `argument 1 to function RANDOM needs to be constant` | `RANDOM(col)` | `UNIFORM(a,b,RANDOM())` |
| `syntax error … unexpected ','` | alias `over` (reserved) or `JOIN … USING(x), m` | rename the alias; `CROSS JOIN m` |
| `Column 'SP_…' is an OBJECT, which JSON results can't return` | SP returns OBJECT/VARIANT | `RETURNS STRING` |
| `/api/live` takes 4–5 s, polls stack up | awaiting the SP | fire-and-forget + `tickInFlight` guard |
| Notebook `ModuleNotFoundError: altair` | not installed | matplotlib |
| Next build error about useSearchParams | client page reads search params | wrap the view in `<Suspense>` inside `page.tsx` |
| TS error "duplicate property" | duplicate i18n keys after renames | keep dictionary keys unique |
| Deploy lands in `USER$.PUBLIC` | scaffold default / workspace sar deploy | set `database`/`schema` in app.yml; deploy with `snow app deploy` |
| "No SAR project is selected" / Preview disabled | app nested in a subfolder | CLI deploy from a $HOME copy (deploy.md) |
| Files vanish / app.yml becomes empty | user moved folders in the workspace while edits ran | `LIST 'snow://workspace/<ws>/versions/live/'` to see the real state; restore from what you know |
| Shell writes to `/workspace` fail silently | stage mount | use the write/edit tools; verify with LIST |
| `cmdk` / command palette leftovers | template default | delete `components/command-palette.tsx` and `components/ui/command.tsx` |
| Grocery zones all show the same fill % | fill derived per category | per-zone factor in the SP |
| Agent answers in English in TR mode | no language instruction | append the Turkish instruction to the last user turn |
